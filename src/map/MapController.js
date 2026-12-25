/**
 * Owns the Mapbox map. React tells it WHAT to show; this class decides how to draw it.
 *
 * GPS delivers about one fix per second. Between fixes the car is animated along the route
 * geometry, and the camera follows as one smoothed state, so a view change, a turn and a
 * zoom adjustment can overlap without fighting each other.
 */
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { angleDelta, bearingAlong, bounds, clamp, distance, lerp, lerpAngle, lerpPoint, pointAlong } from '../lib/geo.js';
import { congestionRuns } from '../nav/route.js';

const STYLE = 'mapbox://styles/mapbox/navigation-night-v1';
const TRAFFIC = [null, '#ffd91f', '#ff4a2e', '#b3001b'];
const EMPTY = { type: 'FeatureCollection', features: [] };
const LONG_PRESS_MS = 550;

const PITCH = { cockpit: 58, chase: 64 };

/** Zoomed in for turns, further out at speed. */
const followZoom = (view, speed, toManeuver) => {
  const base = view === 'cockpit' ? 16.4 : 17.1;
  const cruise = base - clamp((speed * 3.6 - 40) / 90, 0, 1) * 1.9;
  if (toManeuver === null) return cruise;
  return lerp(base + 0.2, cruise, clamp((toManeuver - 80) / 300, 0, 1));
};

const line = (coords) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } });

const carElement = () => {
  const el = document.createElement('div');
  el.className = 'car';
  el.innerHTML = '<svg viewBox="0 0 48 48" width="54" height="54" aria-hidden="true"><path d="M24 4 41 42 24 33 7 42z"/><path class="car-shade" d="M24 4v29L7 42z"/></svg>';
  return el;
};

const stopElement = (label, kind) => {
  const el = document.createElement('div');
  el.className = `pin pin-${kind}`;
  el.textContent = label;
  return el;
};

export class MapController {
  #map;
  #car;
  #callbacks;
  #paint;
  #ready = false;
  #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  #view = 'cockpit';
  #following = true;
  #anchor = null;

  #routes = [];
  #selected = 0;
  #driving = false;
  #stops = [];
  #markers = [];

  // Car animation: where it is drawn now, and where the latest fix wants it to be
  #shown = null;
  #tween = null;
  #camera = null;
  #speed = 0;
  #toManeuver = null;
  #frame = 0;
  #lastFrame = 0;
  #trimmed = -1;

  constructor(container, { token, center, paint, callbacks }) {
    this.#callbacks = callbacks;
    this.#paint = paint;
    mapboxgl.accessToken = token;
    this.#map = new mapboxgl.Map({
      container,
      style: STYLE,
      center,
      zoom: 15.5,
      pitch: PITCH.cockpit,
      antialias: true,
      attributionControl: false,
      logoPosition: 'bottom-right',
      // Rotating by hand makes no sense while the map follows the car
      dragRotate: false,
      touchPitch: false,
    });
    this.#map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right');
    this.#setInteractive(false);
    this.#bind();
  }

  #bind() {
    const map = this.#map;
    map.on('style.load', () => {
      this.#ready = true;
      this.#addLayers();
      this.#drawRoutes();
    });
    map.on('error', ({ error }) => {
      // Only the style tells whether the token works. A single refused tile must not end a drive.
      if (!this.#ready && (error?.status === 401 || error?.status === 403)) this.#callbacks.onError?.('token');
    });
    map.on('dragstart', () => this.#detach());
    map.on('zoomstart', (e) => { if (e.originalEvent) this.#detach(); });
    map.on('click', 'route-alt', (e) => {
      const id = e.features?.[0]?.properties.index;
      if (id !== undefined) this.#callbacks.onSelectRoute?.(id);
    });
    map.on('contextmenu', (e) => this.#pick(e.lngLat));

    // iOS has no contextmenu event, so detect a long press by hand
    let timer = 0;
    const clear = () => clearTimeout(timer);
    map.on('touchstart', (e) => {
      clear();
      if (e.points.length === 1) timer = setTimeout(() => this.#pick(e.lngLat), LONG_PRESS_MS);
    });
    ['touchend', 'touchcancel', 'touchmove', 'dragstart', 'zoomstart'].forEach((type) => map.on(type, clear));
  }

  #lastPick = 0;
  #pick(lngLat) {
    // Android fires contextmenu for a long press as well
    if (this.#view !== 'map' || performance.now() - this.#lastPick < 1000) return;
    this.#lastPick = performance.now();
    this.#callbacks.onPick?.([lngLat.lng, lngLat.lat]);
  }

  #setInteractive(on) {
    ['dragPan', 'scrollZoom', 'touchZoomRotate', 'doubleClickZoom', 'keyboard'].forEach((h) => this.#map[h][on ? 'enable' : 'disable']());
    if (on) this.#map.touchZoomRotate.disableRotation();
    this.#map.getCanvas().tabIndex = on ? 0 : -1;
  }

  // ---------- Layers ----------

  #addLayers() {
    const map = this.#map;
    const { layers } = map.getStyle();
    const labels = layers.find((l) => l.type === 'symbol')?.id;
    const extruded = layers.find((l) => l.type === 'fill-extrusion')?.id;

    if (!extruded && map.getSource('composite')) {
      map.addLayer({
        id: 'city', type: 'fill-extrusion', source: 'composite', 'source-layer': 'building', minzoom: 14.5,
        filter: ['==', ['get', 'extrude'], 'true'],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['get', 'height'], 0, '#18222e', 60, '#263a4c', 140, '#35546b'],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.2, ['get', 'height']],
          'fill-extrusion-base': ['get', 'min_height'],
          'fill-extrusion-opacity': 0.72,
        },
      }, labels);
    }
    map.setFog({ range: [1.5, 9], color: '#0a1622', 'high-color': '#071018', 'space-color': '#04070b', 'horizon-blend': 0.12, 'star-intensity': 0 });

    const round = { 'line-join': 'round', 'line-cap': 'round' };
    const width = (a, b, c) => ['interpolate', ['exponential', 1.5], ['zoom'], 10, a, 15, b, 18, c];
    const before = extruded ?? (map.getLayer('city') ? 'city' : labels);
    map.addSource('route-alt', { type: 'geojson', data: EMPTY });
    map.addSource('route', { type: 'geojson', data: EMPTY, lineMetrics: true });
    map.addLayer({ id: 'route-alt', type: 'line', source: 'route-alt', layout: round, paint: { 'line-color': '#7d93a6', 'line-width': width(4, 7, 16), 'line-opacity': 0.75 } }, before);
    map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: round, paint: { 'line-width': width(12, 24, 62), 'line-blur': width(8, 16, 40), 'line-opacity': 0.55 } }, before);
    map.addLayer({ id: 'route-case', type: 'line', source: 'route', layout: round, paint: { 'line-width': width(6, 11, 30) } }, before);
    map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-width': width(4, 7, 20) } }, before);
    // Shows the route faintly through buildings that would otherwise hide it
    if (before && before !== labels) {
      map.addLayer({ id: 'route-ghost', type: 'line', source: 'route', layout: round, paint: { 'line-width': width(2, 4, 10), 'line-opacity': 0.4 } }, labels);
    }
  }

  #drawRoutes() {
    if (!this.#ready) return;
    const map = this.#map;
    const route = this.#routes[this.#selected];
    map.getSource('route-alt').setData({
      type: 'FeatureCollection',
      features: this.#routes.flatMap((r, i) => (i === this.#selected ? [] : [{ ...line(r.coords), properties: { index: i } }])),
    });
    map.getSource('route').setData(route ? line(route.coords) : EMPTY);
    this.#trimmed = -1;
    this.#colorRoute();
    this.#trimRoute();
  }

  #colorRoute() {
    const route = this.#routes[this.#selected];
    if (!this.#ready || !route) return;
    const gradient = (color) => {
      const [first, ...rest] = congestionRuns(route);
      const stops = rest.flatMap((r) => [clamp(r.from, 1e-6, 1), color(r.level)]);
      // `step` needs at least one stop
      return ['step', ['line-progress'], color(first.level), ...(stops.length ? stops : [1, color(first.level)])];
    };
    const main = gradient((level) => TRAFFIC[level] ?? this.#paint);
    this.#map.setPaintProperty('route', 'line-gradient', main);
    this.#map.setPaintProperty('route-glow', 'line-gradient', main);
    this.#map.setPaintProperty('route-case', 'line-gradient', ['step', ['line-progress'], '#04141a', 1, '#04141a']);
    if (this.#map.getLayer('route-ghost')) this.#map.setPaintProperty('route-ghost', 'line-gradient', main);
  }

  /** Hides the part of the route that has already been driven. */
  #trimRoute() {
    const route = this.#routes[this.#selected];
    if (!this.#ready || !route) return;
    const done = this.#driving && this.#shown?.routeId === route.id ? clamp(this.#shown.along / route.length, 0, 1) : 0;
    if (Math.abs(done - this.#trimmed) * route.length < 0.5) return;
    this.#trimmed = done;
    ['route', 'route-glow', 'route-case', 'route-ghost'].forEach((id) => {
      if (this.#map.getLayer(id)) this.#map.setPaintProperty(id, 'line-trim-offset', [0, done]);
    });
  }

  // ---------- Input from the app ----------

  setPaint(color) {
    this.#paint = color;
    this.#colorRoute();
  }

  setRoutes(routes, selected, driving) {
    if (routes === this.#routes && selected === this.#selected && driving === this.#driving) return;
    const changed = routes !== this.#routes && routes.length > 0;
    this.#routes = routes;
    this.#selected = selected;
    this.#driving = driving;
    this.#drawRoutes();
    if (changed && !driving) this.#setFollowing(true);
    if (changed) this.fitRoutes();
  }

  setStops(stops) {
    if (stops === this.#stops) return;
    this.#stops = stops;
    this.#markers.forEach((m) => m.remove());
    this.#markers = stops.map((s, i) => {
      const last = i === stops.length - 1;
      return new mapboxgl.Marker({ element: stopElement(last ? '' : String(i + 1), last ? 'finish' : 'stop'), anchor: 'center' }).setLngLat(s.center).addTo(this.#map);
    });
  }

  /** @param anchor {{x, y, width, height}} centre of the area the car should be shown in, in px */
  setAnchor(anchor) {
    this.#anchor = anchor;
    this.#wake();
  }

  setView(view) {
    if (view === this.#view) return;
    const wasMap = this.#view === 'map';
    this.#view = view;
    this.#setInteractive(view === 'map');
    if (view === 'map') {
      this.#showOverview();
      return;
    }
    this.#setFollowing(true);
    if (wasMap) {
      this.#map.stop();
      this.#camera = this.#readCamera();
    }
    this.#wake();
  }

  recenter() {
    this.#setFollowing(true);
    if (this.#view === 'map') this.#showOverview({ close: true });
    else this.#wake();
  }

  #detach() {
    if (this.#view === 'map') this.#setFollowing(false);
  }

  #setFollowing(on) {
    if (this.#following === on) return;
    this.#following = on;
    this.#callbacks.onFollowing?.(on);
  }

  /** North-up view of the whole route, or of the surroundings when there is none. */
  #showOverview({ close = false } = {}) {
    const route = this.#routes[this.#selected];
    const duration = this.#reducedMotion.matches ? 0 : 1100;
    const padding = this.#callbacks.getOverviewPadding?.() ?? 60;
    if (route && !close) {
      const ahead = this.#driving && this.#shown?.routeId === route.id ? route.coords.filter((_, i) => route.cum[i] >= this.#shown.along) : route.coords;
      const all = [...ahead, ...(this.#driving ? [] : this.#routes.flatMap((r) => r.coords))];
      if (this.#shown && this.#driving) all.push([this.#shown.lng, this.#shown.lat]);
      const [w, s, e, n] = bounds(all);
      this.#map.fitBounds([[w, s], [e, n]], { padding, pitch: 0, bearing: 0, duration, maxZoom: 16 });
      return;
    }
    const center = this.#shown ? [this.#shown.lng, this.#shown.lat] : this.#map.getCenter();
    this.#map.easeTo({ center, zoom: close ? 15 : 13.5, pitch: 0, bearing: 0, padding, duration });
  }

  /** Re-frames the routes, e.g. after planning finished or the panel changed its height. */
  fitRoutes() {
    if (this.#view === 'map' && this.#following) this.#showOverview();
  }

  /** @param fix {{lng, lat, heading, speed}}  @param progress engine progress or null */
  setFix(fix, progress, onRoute) {
    if (!fix) {
      this.#car?.remove();
      this.#car = null;
      this.#shown = null;
      this.#tween = null;
      return;
    }
    const now = performance.now();
    const route = onRoute ? this.#routes[this.#selected] : null;
    const target = route
      ? { lng: progress.point[0], lat: progress.point[1], bearing: progress.bearing, along: progress.along, routeId: route.id }
      : { lng: fix.lng, lat: fix.lat, bearing: fix.heading ?? this.#shown?.bearing ?? 0, along: 0, routeId: null };
    this.#speed = fix.speed;
    this.#toManeuver = route ? progress.toManeuver : null;

    if (!this.#car) {
      this.#car = new mapboxgl.Marker({ element: carElement(), rotationAlignment: 'map', pitchAlignment: 'map' })
        .setLngLat([target.lng, target.lat]).addTo(this.#map);
    }
    const from = this.#shown;
    const jump = !from || distance([from.lng, from.lat], [target.lng, target.lat]) > 400;
    if (jump) {
      this.#shown = target;
      this.#tween = null;
      if (this.#camera) Object.assign(this.#camera, { center: null, car: null });
      if (this.#view === 'map' && this.#following && !this.#routes.length) this.#showOverview();
    } else {
      const gap = this.#tween ? now - this.#tween.start : 1000;
      this.#tween = { from, to: target, start: now, duration: clamp(gap, 250, 1600), route };
      if (this.#view === 'map' && this.#following && !this.#routes.length && !this.#map.isMoving()) {
        this.#map.easeTo({ center: [target.lng, target.lat], duration: 900, easing: (t) => t });
      }
    }
    this.#wake();
  }

  // ---------- Animation ----------

  #wake() {
    if (!this.#frame) {
      this.#lastFrame = performance.now();
      this.#frame = requestAnimationFrame(this.#tick);
    }
  }

  #tick = (now) => {
    this.#frame = 0;
    const dt = Math.min(0.1, Math.max(0, now - this.#lastFrame) / 1000);
    this.#lastFrame = now;
    const moving = this.#moveCar(now);
    const settling = this.#view !== 'map' && this.#moveCamera(dt);
    if (this.#shown) {
      this.#callbacks.onFrame?.({ position: [this.#shown.lng, this.#shown.lat], bearing: this.#view === 'map' ? 0 : (this.#camera?.bearing ?? 0) });
    }
    if (moving || settling) this.#frame = requestAnimationFrame(this.#tick);
  };

  #moveCar(now) {
    const { from, to, start, duration, route } = this.#tween ?? {};
    let running = false;
    if (to) {
      const t = clamp((now - start) / duration, 0, 1);
      running = t < 1;
      if (!running) {
        this.#shown = to;
        this.#tween = null;
      } else if (route && from.routeId === route.id) {
        // Follow the road around the corner instead of cutting across the block
        const along = lerp(from.along, to.along, t);
        const [lng, lat] = pointAlong(route.coords, route.cum, along);
        this.#shown = { lng, lat, along, routeId: route.id, bearing: bearingAlong(route.coords, route.cum, along) };
      } else {
        const [lng, lat] = lerpPoint([from.lng, from.lat], [to.lng, to.lat], t);
        this.#shown = { ...to, lng, lat, bearing: lerpAngle(from.bearing, to.bearing, t) };
      }
    }
    if (this.#shown && this.#car) {
      this.#car.setLngLat([this.#shown.lng, this.#shown.lat]).setRotation(this.#shown.bearing);
      this.#trimRoute();
    }
    return running;
  }

  #readCamera() {
    const c = this.#map.getCenter();
    return { center: [c.lng, c.lat], zoom: this.#map.getZoom(), pitch: this.#map.getPitch(), bearing: this.#map.getBearing(), padding: { top: 0, left: 0, right: 0, bottom: 0, ...this.#map.getPadding() } };
  }

  /** Mapbox centres inside the padding box, so padding puts the car at any point on screen. */
  #targetPadding() {
    const zero = { top: 0, bottom: 0, left: 0, right: 0 };
    if (!this.#anchor) return zero;
    const { x, y } = this.#anchor;
    const { clientWidth: w, clientHeight: h } = this.#map.getContainer();
    return { top: Math.max(0, 2 * y - h), bottom: Math.max(0, h - 2 * y), left: Math.max(0, 2 * x - w), right: Math.max(0, w - 2 * x) };
  }

  #moveCamera(dt) {
    this.#camera ??= this.#readCamera();
    const cam = this.#camera;
    const target = {
      center: this.#shown ? [this.#shown.lng, this.#shown.lat] : cam.center,
      bearing: this.#shown?.bearing ?? cam.bearing,
      zoom: followZoom(this.#view, this.#speed, this.#toManeuver),
      pitch: PITCH[this.#view],
      padding: this.#targetPadding(),
    };
    const instant = this.#reducedMotion.matches;
    const ease = (tau) => (instant ? 1 : 1 - Math.exp(-dt / tau));

    // The centre must not lag behind the car at speed: ease the remaining OFFSET towards zero.
    if (!cam.center) cam.center = target.center;
    if (!cam.car) cam.car = target.center;
    const shift = [target.center[0] - cam.car[0], target.center[1] - cam.car[1]];
    cam.car = target.center;
    cam.center = lerpPoint([cam.center[0] + shift[0], cam.center[1] + shift[1]], target.center, ease(0.35));
    cam.bearing = lerpAngle(cam.bearing, target.bearing, ease(0.45));
    cam.zoom = lerp(cam.zoom, target.zoom, ease(0.8));
    cam.pitch = lerp(cam.pitch, target.pitch, ease(0.5));
    cam.padding = Object.fromEntries(Object.entries(target.padding).map(([k, v]) => [k, lerp(cam.padding[k], v, ease(0.35))]));

    this.#map.jumpTo({ center: cam.center, bearing: cam.bearing, zoom: cam.zoom, pitch: cam.pitch, padding: cam.padding });
    return (
      Math.abs(cam.zoom - target.zoom) > 0.005 || Math.abs(cam.pitch - target.pitch) > 0.1 ||
      Math.abs(angleDelta(cam.bearing, target.bearing)) > 0.2 || distance(cam.center, target.center) > 0.3 ||
      Object.keys(cam.padding).some((k) => Math.abs(cam.padding[k] - target.padding[k]) > 0.5)
    );
  }

  resize() {
    this.#map.resize();
    this.#wake();
  }

  destroy() {
    cancelAnimationFrame(this.#frame);
    this.#frame = 1; // blocks #wake()
    this.#map.remove();
  }
}

export const isMapSupported = () => mapboxgl.supported();
