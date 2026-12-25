/** All Mapbox web service calls. The only place that knows their URLs and response shapes. */
import { distance } from '../lib/geo.js';
import { parseRoute } from '../nav/route.js';

const API = 'https://api.mapbox.com';

/** `code` maps to an `error.<code>` translation. */
export class MapboxError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = 'MapboxError';
    this.code = code;
  }
}

const request = async (path, params, { token, signal, timeout = 10_000 }) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') query.set(k, v);
  });
  query.set('access_token', token);

  // One controller for both reasons to stop: the caller lost interest, or it took too long.
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, timeout);
  let response;
  let body;
  try {
    response = await fetch(`${API}${path}?${query}`, { signal: controller.signal });
    body = await response.json().catch((error) => {
      if (controller.signal.aborted) throw error;
      return null;
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (controller.signal.aborted) throw new MapboxError('timeout');
    throw new MapboxError(navigator.onLine === false ? 'offline' : 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
  if (response.status === 401 || response.status === 403) throw new MapboxError('token');
  if (response.status === 429) throw new MapboxError('rateLimit');
  if (body?.code === 'NoRoute' || body?.code === 'NoSegment') throw new MapboxError('noRoute');
  if (!response.ok || !body) throw new MapboxError('server', `HTTP ${response.status}`);
  return body;
};

// ---------- Directions ----------

export const fetchRoutes = async (token, { origin, heading, stops, alternatives, avoid, lang, units, signal }) => {
  const coords = [origin, ...stops.map((s) => s.center)];
  const path = `/directions/v5/mapbox/driving-traffic/${coords.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';')}`;
  const params = {
    geometries: 'polyline6',
    overview: 'full',
    steps: true,
    alternatives: Boolean(alternatives),
    annotations: 'distance,duration,congestion,maxspeed',
    banner_instructions: true,
    voice_instructions: true,
    voice_units: units,
    roundabout_exits: true,
    language: lang,
    exclude: avoid.join(','),
  };
  // Tell Mapbox which way we're heading so a reroute doesn't start with a U-turn.
  const bearings = Number.isFinite(heading) ? `${Math.round(heading) % 360},45${';'.repeat(stops.length)}` : null;

  let body;
  try {
    body = await request(path, { ...params, bearings }, { token, signal });
  } catch (error) {
    if (!bearings || error.code !== 'noRoute') throw error;
    body = await request(path, params, { token, signal });
  }
  const routes = (body.routes ?? []).map(parseRoute).filter(Boolean);
  if (!routes.length) throw new MapboxError('noRoute');
  return routes;
};

// ---------- Search ----------

const toPlace = (feature, near) => {
  const p = feature.properties ?? {};
  const c = p.coordinates;
  const center = Number.isFinite(c?.longitude) ? [c.longitude, c.latitude] : feature.geometry?.coordinates;
  if (!center) return null;
  // Entrances and car parks: drive to where a car can actually go.
  const routable = c?.routable_points?.[0];
  const address = p.full_address || p.place_formatted || '';
  return {
    id: p.mapbox_id ?? center.join(','),
    name: p.name_preferred || p.name || address,
    address,
    center: routable ? [routable.longitude, routable.latitude] : center,
    distance: near ? distance(near, center) : null,
  };
};
const toPlaces = (body, near) => (body.features ?? []).map((f) => toPlace(f, near)).filter(Boolean);
const at = (near) => (near ? near.map((v) => v.toFixed(5)).join(',') : undefined);

const COORDS = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

/** Accepts "lat, lng" the way every other maps app prints it. */
export const parseCoordinates = (text) => {
  const m = text.match(COORDS);
  if (!m) return null;
  const [lat, lng] = [Number(m[1]), Number(m[2])];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || !/[.]/.test(text)) return null;
  return [lng, lat];
};

const coordinatePlace = (center, near) => {
  const label = `${center[1].toFixed(5)}, ${center[0].toFixed(5)}`;
  return { id: label, name: label, address: '', center, distance: near ? distance(near, center) : null };
};

/**
 * Free text search. Uses the Search Box API because the Geocoding API stopped returning
 * points of interest in November 2024; plain geocoding remains as a fallback for addresses.
 */
export const searchPlaces = async (token, query, { near, lang, signal }) => {
  const coords = parseCoordinates(query);
  if (coords) return [coordinatePlace(coords, near)];
  const params = { q: query.slice(0, 256), proximity: at(near), language: lang, limit: 8 };
  const options = { token, signal, timeout: 8_000 };
  try {
    return toPlaces(await request('/search/searchbox/v1/forward', params, options), near);
  } catch (error) {
    if (signal?.aborted || !['server', 'rateLimit', 'token'].includes(error.code)) throw error;
    return toPlaces(await request('/search/geocode/v6/forward', { ...params, autocomplete: true }, options), near);
  }
};

/** Canonical Search Box category ids, in order of preference. */
export const CATEGORIES = {
  fuel: ['gas_station'],
  charging: ['charging_station'],
  parking: ['parking_lot', 'parking'],
  food: ['restaurant'],
  coffee: ['cafe', 'coffee'],
};

const encodePolyline5 = (coords) => {
  let out = '';
  let prev = [0, 0];
  const encode = (delta) => {
    let v = delta < 0 ? ~(delta << 1) : delta << 1;
    let s = '';
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  coords.forEach(([lng, lat]) => {
    const cur = [Math.round(lat * 1e5), Math.round(lng * 1e5)];
    out += encode(cur[0] - prev[0]) + encode(cur[1] - prev[1]);
    prev = cur;
  });
  return out;
};

/** Finds places of a category nearby or, when a line is given, along the route ahead. */
export const searchCategory = async (token, category, { near, line = null, lang, signal }) => {
  const options = { token, signal, timeout: 8_000 };
  const params = { language: lang, limit: 10, proximity: at(near) };
  if (line?.length > 1) {
    // Thin the line out: the corridor only has to be roughly right, but the URL has to stay short.
    const every = Math.max(1, Math.ceil(line.length / 80));
    const thin = line.filter((_, i) => i % every === 0 || i === line.length - 1);
    Object.assign(params, { sar_type: 'isochrone', route: encodePolyline5(thin), route_geometry: 'polyline', time_deviation: 8 });
  }
  let lastError = null;
  for (const id of CATEGORIES[category]) {
    try {
      const places = toPlaces(await request(`/search/searchbox/v1/category/${id}`, params, options), near);
      if (places.length) return places.sort((a, b) => a.distance - b.distance);
    } catch (error) {
      if (signal?.aborted || error.code !== 'server') throw error;
      lastError = error;
    }
  }
  if (lastError) throw lastError;
  return [];
};

/** Names a point the user picked on the map. Never fails: coordinates are a fine label. */
export const describePoint = async (token, center, { near, lang, signal }) => {
  const fallback = coordinatePlace(center, near);
  try {
    const body = await request(
      '/search/geocode/v6/reverse',
      { longitude: center[0].toFixed(6), latitude: center[1].toFixed(6), language: lang },
      { token, signal, timeout: 5_000 },
    );
    const p = body.features?.[0]?.properties;
    return p ? { ...fallback, name: p.name || fallback.name, address: p.place_formatted || p.full_address || '' } : fallback;
  } catch {
    return fallback;
  }
};
