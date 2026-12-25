import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bearingAlong, pointAlong } from '../../lib/geo.js';
import { NavEngine } from '../engine.js';
import { parseRoute } from '../route.js';
import { flush, FUEL, ORIGIN, rawRoutes, STATION, TOWER } from './helpers.js';

let now;
let engine;
let events;
let fetchRoutes;
const state = () => engine.getState();
const of = (type) => events.filter((e) => e.type === type);

const defaultFetch = async ({ origin, stops, alternatives }) =>
  rawRoutes([origin, ...stops.map((s) => s.center)], { alternatives }).map(parseRoute);

beforeEach(() => {
  now = 1_000_000;
  events = [];
  fetchRoutes = vi.fn(defaultFetch);
  engine = new NavEngine({ fetchRoutes, now: () => now });
  engine.onEvent((e) => events.push(e));
});

const fixAt = (lng, lat, extra = {}) => {
  now += 1000;
  engine.updatePosition({ lng, lat, speed: 12, heading: null, accuracy: 6, ...extra });
};
const driveAt = (route, along, extra = {}) => {
  const [lng, lat] = pointAlong(route.coords, route.cum, along);
  fixAt(lng, lat, { heading: bearingAlong(route.coords, route.cum, along), ...extra });
};
const begin = async (...stops) => {
  fixAt(...ORIGIN, { speed: 0 });
  engine.setDestination(stops.at(-1));
  await flush();
  for (const s of stops.slice(0, -1)) {
    engine.addStop(s);
    await flush();
  }
  engine.start();
  return state().routes[0];
};

describe('planning', () => {
  it('offers alternatives for a single destination', async () => {
    fixAt(...ORIGIN);
    engine.setDestination(TOWER);
    expect(state()).toMatchObject({ phase: 'planning', loading: true });
    await flush();
    expect(state().routes.length).toBe(2);
    engine.selectRoute(1);
    const { id } = state().routes[1];
    engine.start();
    expect(state().phase).toBe('driving');
    expect(state().routes.map((r) => r.id)).toEqual([id]);
  });

  it('puts new stops before the destination and lets them be reordered and removed', async () => {
    fixAt(...ORIGIN);
    engine.setDestination(TOWER);
    engine.addStop(FUEL);
    expect(state().stops).toEqual([FUEL, TOWER]);
    engine.moveStop(0, 1);
    expect(state().stops).toEqual([TOWER, FUEL]);
    engine.setDestination(STATION);
    expect(state().stops).toEqual([TOWER, STATION]);
    engine.removeStop(0);
    engine.removeStop(0);
    expect(state().phase).toBe('idle');
  });

  it('ignores a route that arrives after it was cancelled', async () => {
    let resolve;
    fetchRoutes.mockImplementation(() => new Promise((r) => { resolve = r; }));
    fixAt(...ORIGIN);
    engine.setDestination(TOWER);
    engine.cancel();
    resolve(rawRoutes([ORIGIN, TOWER.center]).map(parseRoute));
    await flush();
    expect(state()).toMatchObject({ phase: 'idle', routes: [], loading: false });
  });

  it('reports errors and can retry', async () => {
    fetchRoutes.mockRejectedValueOnce(Object.assign(new Error(), { code: 'noRoute' }));
    fixAt(...ORIGIN);
    engine.setDestination(TOWER);
    await flush();
    expect(state()).toMatchObject({ error: 'noRoute', loading: false });
    engine.retry();
    await flush();
    expect(state().error).toBeNull();
    expect(state().routes.length).toBeGreaterThan(0);
  });

  it('plans from the fallback origin but refuses to start a real drive without GPS', async () => {
    engine.setDestination(TOWER);
    await flush();
    expect(state().error).toBe('noPosition');
    engine.setFallbackOrigin(ORIGIN);
    engine.retry();
    await flush();
    engine.start();
    expect(state().phase).toBe('planning');
    expect(of('toast')[0].key).toBe('waitingForGps');
  });
});

describe('driving', () => {
  it('drives to the destination without needing a single reroute', async () => {
    const route = await begin(TOWER);
    for (let d = 0; d < route.length; d += 12) driveAt(route, d);
    expect(state().phase).toBe('arrived');
    expect(fetchRoutes).toHaveBeenCalledTimes(1);
    const { trip } = of('arrived')[0];
    expect(trip.distance / route.length).toBeGreaterThan(0.9);
    expect(trip.distance / route.length).toBeLessThan(1.1);
    expect(trip.topSpeed).toBeCloseTo(43.2);
    engine.cancel();
    expect(state()).toMatchObject({ phase: 'idle', stops: [], routes: [] });
  });

  it('speaks each prompt once, in order', async () => {
    const route = await begin(TOWER);
    for (let d = 0; d < route.length - 30; d += 5) driveAt(route, d);
    const spoken = of('voice').map((v) => v.text);
    expect(spoken).toEqual(route.steps.flatMap((s) => s.voices.map((v) => v.text)));
  });

  it('passes intermediate stops and carries on to the destination', async () => {
    const route = await begin(FUEL, TOWER);
    for (let d = 0; d <= route.legs[0].end + 40; d += 10) driveAt(route, d);
    expect(of('stopReached').map((e) => e.stop)).toEqual([FUEL]);
    expect(state()).toMatchObject({ phase: 'driving', stops: [TOWER] });
    for (let d = route.legs[0].end + 50; d < route.length; d += 10) driveAt(route, d);
    expect(state().phase).toBe('arrived');
    expect(fetchRoutes).toHaveBeenCalledTimes(2); // both from planning
  });

  it('reroutes after leaving the route, but not on a single outlier', async () => {
    const route = await begin(STATION);
    driveAt(route, 50);
    fixAt(ORIGIN[0] + 0.004, ORIGIN[1] - 0.006);
    driveAt(route, 70);
    expect(state().offRoute).toBe(false);
    now += 10_000;
    for (let i = 0; i < 3; i += 1) fixAt(ORIGIN[0] + 0.004 + i * 0.0002, ORIGIN[1] - 0.006, { heading: 90 });
    expect(state().offRoute).toBe(true);
    await flush();
    expect(state().offRoute).toBe(false);
    expect(state().routes[0].id).not.toBe(route.id);
    expect(fetchRoutes.mock.lastCall[0]).toMatchObject({ heading: 90, stops: [STATION] });
  });

  it('does not keep asking for routes while parked away from the road', async () => {
    await begin(STATION);
    // Within reach of the origin that was already used for planning, but off the line
    engine.cancel();
    const lot = [ORIGIN[0] + 0.0013, ORIGIN[1] - 0.0009];
    fixAt(...lot, { speed: 0 });
    engine.setDestination(STATION);
    await flush();
    engine.start();
    const before = fetchRoutes.mock.calls.length;
    for (let i = 0; i < 60; i += 1) fixAt(...lot, { speed: 0 });
    expect(fetchRoutes).toHaveBeenCalledTimes(before);
    expect(state()).toMatchObject({ offRoute: false, snapped: false, phase: 'driving' });
    for (let i = 0; i < 6; i += 1) fixAt(lot[0] + i * 0.0002, lot[1] - i * 0.0002);
    expect(fetchRoutes).toHaveBeenCalledTimes(before + 1);
  });

  it('detects driving the route in the wrong direction', async () => {
    const route = await begin(STATION);
    now += 10_000;
    for (const d of [200, 190, 180, 170]) driveAt(route, d, { heading: (bearingAlong(route.coords, route.cum, d) + 180) % 360 });
    expect(fetchRoutes).toHaveBeenCalledTimes(2);
  });

  it('backs off when rerouting fails and recovers on its own', async () => {
    await begin(STATION);
    now += 10_000;
    fetchRoutes.mockRejectedValue(Object.assign(new Error(), { code: 'offline' }));
    for (let i = 0; i < 9; i += 1) {
      fixAt(ORIGIN[0] + 0.004, ORIGIN[1] - 0.006);
      await flush();
    }
    expect(fetchRoutes).toHaveBeenCalledTimes(2);
    expect(of('toast').at(-1).key).toBe('error.offline');
    fetchRoutes.mockImplementation(defaultFetch);
    now += 60_000;
    engine.tick();
    await flush();
    expect(state().offRoute).toBe(false);
  });

  it('inserts a stop while driving as the next target', async () => {
    const route = await begin(STATION);
    driveAt(route, 30);
    engine.addStop(FUEL);
    await flush();
    expect(state()).toMatchObject({ phase: 'driving', stops: [FUEL, STATION] });
    expect(state().routes[0].legs).toHaveLength(2);
  });

  it('flags speeding once per episode and scores the drive', async () => {
    const route = await begin(STATION);
    const limit = route.limits[0];
    driveAt(route, 20, { speed: limit / 3.6 });
    expect(state().overspeed).toBe(false);
    driveAt(route, 40, { speed: (limit + 4) / 3.6 });
    expect(state().overspeed).toBe(false);
    driveAt(route, 60, { speed: (limit + 20) / 3.6 });
    driveAt(route, 80, { speed: (limit + 20) / 3.6 });
    expect(state().overspeed).toBe(true);
    expect(of('overspeed')).toHaveLength(1);
    expect(state().trip.cleanTime / state().trip.limitTime).toBeCloseTo(0.5);
  });

  it('bridges a tunnel by dead reckoning but never arrives on a guess', async () => {
    const route = await begin(TOWER);
    driveAt(route, 100, { speed: 14 });
    const before = state().progress.along;
    for (let i = 0; i < 5; i += 1) { now += 1000; engine.tick(); }
    expect(state().estimated).toBe(true);
    expect(state().progress.along).toBeGreaterThan(before + 20);
    for (let i = 0; i < 300; i += 1) { now += 1000; engine.tick(); }
    expect(state().phase).toBe('driving');
    expect(state().gps).toBe('lost');
    driveAt(route, 300);
    expect(state()).toMatchObject({ gps: 'active', estimated: false });
  });

  it('keeps the course while standing still and derives missing values', () => {
    fixAt(13.405, 52.52, { speed: 10, heading: 90 });
    fixAt(13.405, 52.52, { speed: 0, heading: null });
    expect(state().fix).toMatchObject({ speed: 0, heading: 90 });
    fixAt(13.405, 52.5202, { speed: null, heading: null });
    expect(state().fix.speed).toBeCloseTo(22.2, 0);
    expect(state().fix.heading).toBeCloseTo(0);
  });

  it('refreshes traffic quietly on long calm stretches', async () => {
    const slow = (factor) => async ({ origin, stops }) => {
      const raw = rawRoutes([origin, stops[0].center]);
      raw.forEach((r) => { r.duration *= factor; r.legs.forEach((l) => { l.duration *= factor; }); });
      return raw.map(parseRoute);
    };
    fetchRoutes.mockImplementation(slow(10));
    const route = await begin(STATION);
    const calm = route.steps.find((s) => s.end - s.start > 450);
    driveAt(route, calm.start + 5);
    expect(state().progress.toManeuver).toBeGreaterThan(400);

    engine.tick();
    expect(fetchRoutes).toHaveBeenCalledTimes(1);
    events.length = 0;
    now += 121_000;
    driveAt(route, calm.start + 6);
    fetchRoutes.mockImplementation(slow(5));
    engine.tick();
    await flush();
    expect(fetchRoutes).toHaveBeenCalledTimes(2);
    expect(state().routes[0].id).not.toBe(route.id);
    expect(events.map((e) => e.key ?? e.type)).toEqual(['fasterRoute']);
  });

  it('simulates a complete drive and then returns to the real position', async () => {
    fixAt(...ORIGIN, { speed: 0 });
    engine.setDestination(TOWER);
    await flush();
    engine.start({ simulate: true });
    engine.updatePosition({ lng: 1, lat: 1, speed: 0, accuracy: 5 });
    expect(state().fix.lng).toBeCloseTo(ORIGIN[0], 2);
    for (let i = 0; i < 900 && state().phase === 'driving'; i += 1) { now += 1000; engine.tick(); }
    expect(state().phase).toBe('arrived');
    expect(fetchRoutes).toHaveBeenCalledTimes(1);
    engine.cancel();
    expect(state().fix).toMatchObject({ lng: 1, lat: 1 });
  });
});
