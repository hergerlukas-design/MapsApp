/** Geometry helpers. Coordinates are always [lng, lat]; distances are metres. */
const RAD = Math.PI / 180;
const EARTH = 6371008.8;

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export const distance = ([lng1, lat1], [lng2, lat2]) => {
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(a)));
};

/** Initial bearing from a to b, 0–360° clockwise from north. */
export const bearing = ([lng1, lat1], [lng2, lat2]) => {
  const dLng = (lng2 - lng1) * RAD;
  const y = Math.sin(dLng) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(dLng);
  return normalizeAngle(Math.atan2(y, x) / RAD);
};

export const normalizeAngle = (deg) => ((deg % 360) + 360) % 360;

/** Signed shortest rotation from a to b, in (-180, 180]. */
export const angleDelta = (a, b) => {
  const d = normalizeAngle(b - a);
  return d > 180 ? d - 360 : d;
};

export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpPoint = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
export const lerpAngle = (a, b, t) => normalizeAngle(a + angleDelta(a, b) * t);

/** Decodes an encoded polyline into [lng, lat] pairs. */
export const decodePolyline = (str, precision = 6) => {
  const factor = 10 ** precision;
  const coords = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = str.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < str.length) {
    lat += next();
    lng += next();
    coords.push([lng / factor, lat / factor]);
  }
  return coords;
};

/** Cumulative distance at every vertex of a line. */
export const cumulative = (coords) => {
  const out = new Array(coords.length).fill(0);
  for (let i = 1; i < coords.length; i += 1) out[i] = out[i - 1] + distance(coords[i - 1], coords[i]);
  return out;
};

/** Index of the last entry in a sorted array that is <= value (never the final index). */
export const segmentAt = (cum, value) => {
  let lo = 0;
  let hi = cum.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= value) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
};

export const pointAlong = (coords, cum, along) => {
  const d = clamp(along, 0, cum[cum.length - 1]);
  const i = segmentAt(cum, d);
  const len = cum[i + 1] - cum[i];
  return lerpPoint(coords[i], coords[i + 1], len > 0 ? (d - cum[i]) / len : 0);
};

/** Travel direction at a position, measured over a short window so tiny segments don't jitter. */
export const bearingAlong = (coords, cum, along, window = 12) => {
  const total = cum[cum.length - 1];
  const from = clamp(along - window / 3, 0, Math.max(0, total - window));
  return bearing(pointAlong(coords, cum, from), pointAlong(coords, cum, from + window));
};

/** Projects p on segment a–b in a local flat frame. */
export const projectOnSegment = (p, a, b) => {
  const kx = Math.cos(p[1] * RAD) * RAD * EARTH;
  const ky = RAD * EARTH;
  const ax = (a[0] - p[0]) * kx;
  const ay = (a[1] - p[1]) * ky;
  const dx = (b[0] - a[0]) * kx;
  const dy = (b[1] - a[1]) * ky;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(-(ax * dx + ay * dy) / len2, 0, 1) : 0;
  return { t, lateral: Math.hypot(ax + dx * t, ay + dy * t) };
};

export const bounds = (coords) =>
  coords.reduce(
    ([w, s, e, n], [lng, lat]) => [Math.min(w, lng), Math.min(s, lat), Math.max(e, lng), Math.max(n, lat)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
