/**
 * The navigation engine: a small state machine with no knowledge of React, the DOM or the map.
 *
 *   idle ──setDestination──▶ planning ──start──▶ driving ──▶ arrived ──▶ idle
 *
 * Feed it position fixes and a one-second `tick()`. Read `getState()`, listen with
 * `subscribe()` for state changes and with `onEvent()` for one-off events (voice, toasts, ...).
 */
import { angleDelta, bearing, distance } from '../lib/geo.js';
import { locate, progressAt, dueVoices } from './progress.js';
import { Simulator } from './simulator.js';

export const MAX_STOPS = 24; // Mapbox allows 25 coordinates per request, one is the origin.

const OFF_ROUTE_FIXES = 3;
const REFRESH_MS = 120_000;
const SIGNAL_GAP_MS = 3_000;
const SIGNAL_LOST_MS = 10_000;
const DEAD_RECKONING_MS = 90_000;
const REROUTE_DISTANCE = 40;
const STOP_RADIUS = 50;
const ARRIVAL_RADIUS = 30;

const initial = {
  phase: 'idle',
  stops: [],
  routes: [],
  selected: 0,
  loading: false,
  error: null,
  fix: null,
  gps: 'pending', // pending | active | weak | lost | denied | unavailable
  progress: null,
  offRoute: false,
  snapped: false, // is the car on the route line, so it may be drawn there?
  estimated: false,
  overspeed: false,
  simulating: false,
  trip: null,
};

const newTrip = (at) => ({ startedAt: at, endedAt: null, distance: 0, movingTime: 0, topSpeed: 0, limitTime: 0, cleanTime: 0 });

const maneuverKey = (route, stepIndex, text) => {
  const at = route.steps[stepIndex + 1]?.maneuver.location ?? [0, 0];
  return `${text}|${at[0].toFixed(4)},${at[1].toFixed(4)}`;
};

export class NavEngine {
  #state = initial;
  #listeners = new Set();
  #eventListeners = new Set();
  #fetchRoutes;
  #now;
  #options = { avoid: [], lang: 'de', units: 'metric', tolerance: 5 };
  #request = null;
  #fallback = null;
  #lastReal = null;

  // Per-drive bookkeeping that the UI never needs to see
  #along = null;
  #leg = 0;
  #offCount = 0;
  #spoken = new Set();
  #lastFixAt = 0;
  #lastTickAt = 0;
  #lastRouteAt = 0;
  #lastOrigin = null;
  #retryAt = 0;
  #failures = 0;
  #simulator = null;
  #needsRoute = false; // the stops or position no longer match the current route

  constructor({ fetchRoutes, now = Date.now }) {
    this.#fetchRoutes = fetchRoutes;
    this.#now = now;
  }

  getState = () => this.#state;

  subscribe = (fn) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };

  onEvent = (fn) => {
    this.#eventListeners.add(fn);
    return () => this.#eventListeners.delete(fn);
  };

  #set(patch) {
    this.#state = { ...this.#state, ...patch };
    this.#listeners.forEach((fn) => fn());
  }

  #emit(type, data = {}) {
    this.#eventListeners.forEach((fn) => fn({ type, ...data }));
  }

  get #route() {
    return this.#state.routes[this.#state.selected] ?? null;
  }

  // ---------- Planning ----------

  setOptions(options) {
    const before = this.#options;
    this.#options = { ...before, ...options };
    const changed = ['avoid', 'lang', 'units'].some((k) => String(before[k]) !== String(this.#options[k]));
    if (!changed || !this.#state.stops.length) return;
    if (this.#state.phase === 'planning') this.#load('plan');
    if (this.#state.phase === 'driving' && !this.#state.simulating) this.#load('refresh');
  }

  /** Where to plan from while there is no GPS fix yet. */
  setFallbackOrigin(center) {
    this.#fallback = center;
  }

  setDestination(place) {
    if (this.#state.phase === 'arrived') this.cancel();
    this.#changeStops([...this.#state.stops.slice(0, -1), place]);
  }

  /** Plans a complete list of stops at once, e.g. an interrupted trip or a shared link. */
  plan(stops) {
    if (this.#state.phase !== 'idle') this.cancel();
    this.#changeStops(stops.slice(0, MAX_STOPS));
  }

  /** While planning a stop goes right before the destination; while driving it is the next one. */
  addStop(place) {
    const { stops, phase } = this.#state;
    if (stops.length >= MAX_STOPS) {
      this.#emit('toast', { key: 'tooManyStops', kind: 'error' });
      return;
    }
    if (phase === 'driving') this.#changeStops([place, ...stops]);
    else this.#changeStops([...stops.slice(0, -1), place, ...stops.slice(-1)]);
  }

  removeStop(index) {
    const stops = this.#state.stops.filter((_, i) => i !== index);
    if (stops.length) this.#changeStops(stops);
    else this.cancel();
  }

  moveStop(from, to) {
    const stops = [...this.#state.stops];
    if (to < 0 || to >= stops.length) return;
    stops.splice(to, 0, ...stops.splice(from, 1));
    this.#changeStops(stops);
  }

  #changeStops(stops) {
    if (this.#state.phase === 'driving') {
      // The simulated car keeps its old line until the new route arrives.
      this.#set({ stops });
      this.#reroute();
      return;
    }
    this.#set({ phase: 'planning', stops, trip: null });
    this.#load('plan');
  }

  retry() {
    if (this.#state.phase === 'planning') this.#load('plan');
  }

  selectRoute(index) {
    if (this.#state.phase === 'planning' && this.#state.routes[index]) this.#set({ selected: index });
  }

  #reroute() {
    this.#needsRoute = true;
    this.#load('reroute');
  }

  async #load(reason) {
    this.#request?.abort();
    const request = new AbortController();
    this.#request = request;
    this.#lastRouteAt = this.#now();

    const { fix, stops, phase } = this.#state;
    const origin = fix ? [fix.lng, fix.lat] : this.#fallback;
    if (!origin) {
      this.#set({ loading: false, routes: [], error: 'noPosition' });
      return;
    }
    this.#lastOrigin = origin;
    this.#set({ loading: true, error: null, ...(reason === 'plan' && { routes: [], selected: 0 }) });

    let routes;
    try {
      routes = await this.#fetchRoutes({
        origin,
        heading: phase === 'driving' && fix?.speed > 3 ? fix.heading : null,
        stops,
        alternatives: reason === 'plan' && stops.length === 1,
        ...this.#options,
        signal: request.signal,
      });
    } catch (error) {
      if (request.signal.aborted) return;
      this.#failures += 1;
      this.#retryAt = this.#now() + Math.min(60_000, 5_000 * 2 ** this.#failures);
      const code = error.code ?? 'network';
      this.#set({ loading: false, error: reason === 'plan' ? code : null });
      if (reason === 'reroute') this.#emit('toast', { key: `error.${code}`, kind: 'error' });
      return;
    }
    if (request.signal.aborted) return;

    this.#failures = 0;
    this.#needsRoute = false;
    this.#retryAt = this.#now() + 6_000;
    if (reason === 'plan') {
      this.#set({ loading: false, routes, selected: 0 });
      return;
    }

    const previous = this.#state.progress;
    const [route] = routes;
    this.#beginRoute();
    if (reason === 'refresh') {
      // The opening "drive along X" prompt is noise when the driver is already on their way.
      dueVoices(route, 0, 1).forEach((v) => this.#spoken.add(maneuverKey(route, 0, v.text)));
      const saved = previous ? previous.remainingTime - route.duration : 0;
      if (saved > 90) this.#emit('toast', { key: 'fasterRoute', params: { min: Math.round(saved / 60) }, kind: 'info' });
    }
    if (this.#simulator) this.#simulator = new Simulator(route);
    this.#set({ loading: false, routes: [route], selected: 0, offRoute: false });
    const { fix: latest } = this.#state;
    if (latest) this.#drive(latest, { dt: 0 });
  }

  #beginRoute() {
    this.#along = null;
    this.#leg = 0;
    this.#offCount = 0;
    this.#needsRoute = false;
  }

  // ---------- Driving ----------

  start({ simulate = false } = {}) {
    const route = this.#route;
    if (this.#state.phase !== 'planning' || !route) return;
    if (!simulate && !this.#state.fix) {
      this.#emit('toast', { key: 'waitingForGps', kind: 'info' });
      return;
    }
    this.#beginRoute();
    this.#spoken.clear();
    this.#retryAt = 0;
    this.#failures = 0;
    this.#simulator = simulate ? new Simulator(route) : null;
    const now = this.#now();
    this.#lastFixAt = now;
    this.#lastTickAt = now;
    this.#lastRouteAt = now;
    this.#set({ phase: 'driving', routes: [route], selected: 0, simulating: simulate, error: null, trip: newTrip(now) });
    if (simulate) this.#accept({ ...this.#simulator.step(0), time: now });
    else this.#drive(this.#state.fix, { dt: 0 });
  }

  cancel() {
    this.#request?.abort();
    const wasSimulating = this.#state.simulating;
    this.#simulator = null;
    this.#along = null;
    const { fix, gps } = this.#state;
    this.#set({ ...initial, fix: wasSimulating ? null : fix, gps });
    this.#needsRoute = false;
    if (wasSimulating && this.#lastReal) this.updatePosition(this.#lastReal);
  }

  #arrive() {
    this.#request?.abort();
    this.#simulator = null;
    const trip = { ...this.#state.trip, endedAt: this.#now(), destination: this.#state.stops.at(-1)?.name ?? '' };
    const { simulating } = this.#state;
    this.#set({ phase: 'arrived', loading: false, trip, overspeed: false, estimated: false });
    this.#emit('arrived', { trip, simulating });
  }

  /** Position input from the real GPS. */
  updatePosition(raw) {
    this.#lastReal = raw;
    if (this.#state.simulating) return;
    const now = raw.time ?? this.#now();
    const prev = this.#state.fix;
    const pos = [raw.lng, raw.lat];
    const accuracy = raw.accuracy ?? 10;
    const weak = accuracy > 100;
    // In a tunnel phones report cell-tower positions. Dead reckoning is better than those.
    if (weak && this.#state.phase === 'driving') {
      this.#set({ gps: 'weak' });
      return;
    }

    const moved = prev ? distance([prev.lng, prev.lat], pos) : 0;
    const dt = prev ? (now - prev.time) / 1000 : 0;
    let { speed } = raw;
    if (speed === null || speed === undefined || speed < 0) speed = dt > 0.3 && dt < 10 && moved > accuracy / 2 ? moved / dt : 0;
    if (speed < 0.8) speed = 0;

    // Without movement the compass course is meaningless, so keep the last one.
    let heading = prev?.heading ?? null;
    if (speed > 1 && Number.isFinite(raw.heading) && raw.heading >= 0) heading = raw.heading;
    else if (speed > 1 && moved > 8) heading = bearing([prev.lng, prev.lat], pos);

    this.#accept({ lng: raw.lng, lat: raw.lat, speed, heading, accuracy, time: now }, weak ? 'weak' : 'active');
  }

  #accept(fix, gps = this.#state.gps) {
    const prev = this.#state.fix;
    const dt = prev ? Math.min(5, Math.max(0, (fix.time - prev.time) / 1000)) : 0;
    this.#lastFixAt = this.#now();
    this.#set({ fix, gps });
    if (this.#state.phase === 'driving') this.#drive(fix, { dt, from: prev });
  }

  setGpsError(kind) {
    if (this.#state.simulating) return;
    if (kind === 'timeout') {
      if (this.#state.gps === 'active' && this.#now() - this.#lastFixAt > SIGNAL_LOST_MS) this.#set({ gps: 'lost' });
      return;
    }
    this.#set({ gps: kind });
  }

  #drive(fix, { dt, from = null, estimated = false }) {
    const route = this.#route;
    const pos = [fix.lng, fix.lat];
    const moving = fix.speed > 2;
    const heading = moving ? fix.heading : null;

    const match = locate(route, pos, { last: this.#along, heading, speed: fix.speed });
    const wrongWay = heading !== null && fix.speed > 3 && Math.abs(angleDelta(heading, progressAt(route, match.along).bearing)) > 120;
    const outside = match.lateral > Math.max(35, fix.accuracy * 1.3);
    this.#offCount = outside || wrongWay ? this.#offCount + 1 : 0;

    if (!outside) {
      const back = this.#along === null ? 0 : this.#along - match.along;
      // Small steps backwards are GPS noise.
      this.#along = back > 0 && back < 30 ? this.#along : match.along;
    }

    const progress = progressAt(route, this.#along ?? match.along);
    this.#passStops(route, progress, pos);

    const kmh = fix.speed * 3.6;
    const known = progress.limit !== null && !this.#state.offRoute;
    const overspeed = known && kmh > progress.limit + this.#options.tolerance;
    if (overspeed && !this.#state.overspeed) this.#emit('overspeed');

    const trip = { ...this.#state.trip };
    if (moving && dt > 0) {
      trip.distance += from && !estimated ? distance([from.lng, from.lat], pos) : fix.speed * dt;
      trip.movingTime += dt;
      trip.topSpeed = Math.max(trip.topSpeed, kmh);
      if (known) {
        trip.limitTime += dt;
        if (!overspeed) trip.cleanTime += dt;
      }
    }

    if (this.#offCount >= OFF_ROUTE_FIXES) {
      // On a large car park every route starts at the road, out of reach. Asking again only
      // makes sense once the car has actually moved, or if the last request failed.
      const moved = !this.#lastOrigin || distance(this.#lastOrigin, pos) > REROUTE_DISTANCE;
      if (moved || this.#failures > 0) this.#needsRoute = true;
    }
    const offRoute = this.#offCount >= OFF_ROUTE_FIXES && (this.#needsRoute || this.#state.loading);
    this.#set({ progress, offRoute, snapped: !outside, estimated, overspeed, trip });

    if (this.#hasArrived(progress, fix, pos)) {
      this.#arrive();
      return;
    }
    if (offRoute) {
      this.#rerouteIfDue();
      return;
    }
    if (this.#offCount === 0) this.#speak(route, progress);
  }

  #rerouteIfDue() {
    if (this.#needsRoute && !this.#state.loading && this.#now() >= this.#retryAt) this.#reroute();
  }

  #passStops(route, progress, pos) {
    const { stops } = this.#state;
    if (stops.length < 2) return;
    let passed = Math.max(0, progress.leg - this.#leg);
    const legEnd = route.legs[this.#leg]?.end ?? Infinity;
    if (!passed && legEnd - progress.along < 200 && distance(pos, stops[0].center) < STOP_RADIUS) passed = 1;
    passed = Math.min(passed, stops.length - 1);
    if (!passed) return;
    this.#leg += passed;
    this.#set({ stops: stops.slice(passed) });
    this.#emit('stopReached', { stop: stops[passed - 1] });
  }

  #hasArrived(progress, fix, pos) {
    const { stops } = this.#state;
    if (stops.length !== 1) return false;
    const direct = distance(pos, stops[0].center);
    return (
      progress.remaining < 20 ||
      (progress.remaining < 60 && fix.speed < 1) ||
      (direct < ARRIVAL_RADIUS && progress.remaining < 250)
    );
  }

  #speak(route, progress) {
    const due = dueVoices(route, progress.stepIndex, progress.along)
      .map((v) => ({ ...v, key: maneuverKey(route, progress.stepIndex, v.text) }));
    const fresh = due.filter((v) => !this.#spoken.has(v.key));
    due.forEach((v) => this.#spoken.add(v.key));
    // If several became due at once (e.g. after a signal gap) only the latest still matters.
    if (fresh.length && fresh.at(-1) === due.at(-1)) this.#emit('voice', { text: fresh.at(-1).text, lang: route.voiceLocale ?? this.#options.lang });
  }

  /** Call about once per second. Drives the simulator, bridges signal gaps and refreshes traffic. */
  tick() {
    const now = this.#now();
    const dt = Math.min(5, (now - this.#lastTickAt) / 1000);
    this.#lastTickAt = now;
    if (this.#state.phase === 'driving') this.#rerouteIfDue();
    const { phase, fix, progress, gps, offRoute, loading } = this.#state;

    if (this.#simulator) {
      this.#accept({ ...this.#simulator.step(dt), time: now });
      return;
    }

    const silence = now - this.#lastFixAt;
    const wasMoving = fix && fix.speed > 4;
    if (wasMoving && silence > SIGNAL_LOST_MS && (gps === 'active' || gps === 'weak')) this.#set({ gps: 'lost' });
    if (phase !== 'driving' || !fix) return;
    if (this.#state.estimated && silence >= DEAD_RECKONING_MS) this.#set({ estimated: false });

    if (wasMoving && silence > SIGNAL_GAP_MS && silence < DEAD_RECKONING_MS && progress && !offRoute) {
      const route = this.#route;
      // Never declare a stop or the destination as reached on a guess.
      const legEnd = route.legs[Math.min(this.#leg, route.legs.length - 1)].end;
      const along = Math.min(progress.along + fix.speed * dt, Math.max(progress.along, legEnd - 220));
      const guess = progressAt(route, along);
      const [lng, lat] = guess.point;
      const next = { ...fix, lng, lat, heading: guess.bearing, time: now };
      this.#set({ fix: next });
      this.#drive(next, { dt, estimated: true });
      return;
    }

    const calm = progress && progress.toManeuver > 400 && progress.remainingTime > 180;
    if (calm && !offRoute && !loading && now - this.#lastRouteAt > REFRESH_MS && now >= this.#retryAt) this.#load('refresh');
  }
}
