/** Installs the synthetic Mapbox backend and a scriptable GPS on a Playwright page. */
import { POIS, style, tile } from './city.js';
import { directions } from './directions.js';

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });

const boxFeature = (p) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: p.center },
  properties: {
    name: p.name, mapbox_id: `mock.${p.name}`, feature_type: 'poi', full_address: p.address, place_formatted: '10178 Berlin, Deutschland',
    coordinates: { longitude: p.center[0], latitude: p.center[1] }, poi_category_ids: [p.category],
  },
});

export const installMapbox = async (page) => {
  const log = { directions: [], search: [], fail: {} };

  await page.route(/https:\/\/(events|api)\.mapbox\.com\//, async (route) => {
    const url = new URL(route.request().url());
    const { pathname, searchParams, hostname } = url;
    if (hostname.startsWith('events')) return route.fulfill({ status: 204 });

    if (pathname.startsWith('/styles/v1/')) return json(route, style);
    if (pathname.endsWith('mapbox-streets-v8.json')) {
      return json(route, {
        tilejson: '2.2.0', attribution: '© Mapbox © OpenStreetMap', minzoom: 0, maxzoom: 16, scheme: 'xyz',
        tiles: ['https://api.mapbox.com/v4/mapbox.mapbox-streets-v8/{z}/{x}/{y}.vector.pbf'],
        vector_layers: ['road', 'building', 'water', 'landuse'].map((id) => ({ id, fields: {} })),
      });
    }
    const t = pathname.match(/\/(\d+)\/(\d+)\/(\d+)\.vector\.pbf$/);
    if (t) {
      return route.fulfill({
        status: 200, contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*' }, body: tile(+t[1], +t[2], +t[3]),
      });
    }

    if (pathname.startsWith('/directions/v5/')) {
      const coords = decodeURIComponent(pathname.split('/').pop()).split(';').map((c) => c.split(',').map(Number));
      log.directions.push({ coords, profile: pathname.split('/')[4], params: Object.fromEntries(searchParams) });
      if (log.fail.directions) return json(route, { code: log.fail.directions.code, message: 'mock' }, log.fail.directions.status);
      if (log.delayDirections) await new Promise((r) => { setTimeout(r, log.delayDirections); });
      const body = directions(coords, searchParams);
      return json(route, body, body.code === 'Ok' ? 200 : 200);
    }

    if (pathname.includes('/search/') || pathname.includes('/geocoding/')) {
      log.search.push(url.toString());
      if (log.fail.search) return json(route, { message: 'mock' }, log.fail.search);
    }
    const find = (q) => POIS.filter((p) => `${p.name} ${p.address}`.toLowerCase().includes(q.toLowerCase()));
    if (pathname.endsWith('/searchbox/v1/forward')) return json(route, { type: 'FeatureCollection', features: find(searchParams.get('q')).map(boxFeature) });
    const cat = pathname.match(/\/searchbox\/v1\/category\/(.+)$/);
    if (cat) return json(route, { type: 'FeatureCollection', features: POIS.filter((p) => p.category === cat[1]).map(boxFeature) });
    if (pathname.endsWith('/geocode/v6/reverse')) {
      return json(route, { features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { name: 'Goethestraße 7', full_address: 'Goethestraße 7, 10178 Berlin', mapbox_id: 'rev' } }] });
    }
    // Geocoding v5, as used by the original version of the app
    const v5 = pathname.match(/\/geocoding\/v5\/mapbox\.places\/(.+)\.json$/);
    if (v5) {
      return json(route, { features: find(decodeURIComponent(v5[1])).map((p) => ({ id: p.name, text: p.name, place_name: `${p.name}, ${p.address}`, center: p.center })) });
    }
    return json(route, {});
  });
  return log;
};

/** Replaces navigator.geolocation. Drive it from tests with `window.__gps.emit({...})`. */
export const installGps = (page, initial = { lng: 13.405, lat: 52.52 }) =>
  page.addInitScript((start) => {
    const watchers = new Map();
    let id = 0;
    let last = null;
    const make = (p) => ({
      coords: {
        longitude: p.lng, latitude: p.lat, accuracy: p.accuracy ?? 6, speed: p.speed ?? null, heading: p.heading ?? null,
        altitude: null, altitudeAccuracy: null,
      },
      timestamp: Date.now(),
    });
    window.__gps = {
      starts: 0,
      emit(p) { last = make(p); watchers.forEach((w) => w.ok(last)); },
      fail(code) { watchers.forEach((w) => w.err?.({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })); },
    };
    const fake = {
      watchPosition(ok, err) {
        id += 1;
        watchers.set(id, { ok, err });
        window.__gps.starts += 1;
        setTimeout(() => { if (start && watchers.has(id)) ok(last ?? make(start)); }, 30);
        return id;
      },
      clearWatch(w) { watchers.delete(w); },
      getCurrentPosition(ok) { setTimeout(() => ok(last ?? make(start)), 10); },
    };
    Object.defineProperty(navigator, 'geolocation', { value: fake, configurable: true });
  }, initial);

export const TOKEN = `pk.${Buffer.from(JSON.stringify({ u: 'mock', a: 'mock' })).toString('base64url')}.mock`;
