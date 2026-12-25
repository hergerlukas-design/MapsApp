/**
 * A deterministic, procedurally generated city around Berlin-Mitte.
 *
 * It provides one road graph that is used for BOTH the vector tiles and the
 * mocked Directions API, so a mocked route always runs on a visible street.
 */
import GeoJSONVT from 'geojson-vt';
import vtpbf from 'vt-pbf';

export const CENTER = [13.405, 52.52];
const N = 15; // nodes per half axis -> (2N+1)² crossings
const STEP = 170; // metres between crossings

const M_LAT = 111320;
const M_LNG = M_LAT * Math.cos((CENTER[1] * Math.PI) / 180);

export const toLngLat = (x, y) => [CENTER[0] + x / M_LNG, CENTER[1] + y / M_LAT];
export const toXY = ([lng, lat]) => [(lng - CENTER[0]) * M_LNG, (lat - CENTER[1]) * M_LAT];

const rand = (a, b = 0) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const key = (i, j) => `${i},${j}`;

const node = (i, j) => {
  const jitter = (n) => (n - 0.5) * 46;
  const bend = Math.sin(j / 4) * 60;
  return [i * STEP + jitter(rand(i, j)) + bend, j * STEP + jitter(rand(j + 50, i)) + Math.sin(i / 5) * 70];
};

const V_NAMES = ['Lindenallee', 'Kantstraße', 'Turmweg', 'Bergmannstraße', 'Oderstraße', 'Hafenring', 'Weserstraße'];
const H_NAMES = ['Karl-Marx-Allee', 'Goethestraße', 'Mühlendamm', 'Pappelallee', 'Torstraße', 'Seeweg', 'Invalidenstraße'];
const mod = (n, m) => ((n % m) + m) % m;

const classOf = (axisIndex) => {
  if (Math.abs(axisIndex) === 9) return 'motorway';
  if (mod(axisIndex, 3) === 0) return 'primary';
  return 'street';
};
export const SPEED = { motorway: 100, primary: 50, street: 30 };

const nodes = new Map();
const edges = new Map();
const roads = [];

for (let i = -N; i <= N; i += 1) for (let j = -N; j <= N; j += 1) nodes.set(key(i, j), node(i, j));

const isGone = (i, j, horizontal) => {
  const cls = classOf(horizontal ? j : i);
  return cls === 'street' && rand(i * 3 + 11, j * 7 + (horizontal ? 1 : 2)) < 0.16;
};

const addEdge = (a, b, cls, name) => {
  const [x1, y1] = nodes.get(a);
  const [x2, y2] = nodes.get(b);
  const len = Math.hypot(x2 - x1, y2 - y1);
  for (const [from, to] of [[a, b], [b, a]]) {
    if (!edges.has(from)) edges.set(from, []);
    edges.get(from).push({ to, cls, name, len, time: len / (SPEED[cls] / 3.6) });
  }
  roads.push({ cls, name, line: [nodes.get(a), nodes.get(b)] });
};

for (let i = -N; i <= N; i += 1) {
  for (let j = -N; j <= N; j += 1) {
    const hCls = classOf(j);
    const vCls = classOf(i);
    const hName = hCls === 'motorway' ? 'Stadtring' : H_NAMES[mod(j, H_NAMES.length)];
    const vName = vCls === 'motorway' ? 'Stadtring' : V_NAMES[mod(i, V_NAMES.length)];
    if (i < N && !isGone(i, j, true)) addEdge(key(i, j), key(i + 1, j), hCls, hName);
    if (j < N && !isGone(i, j, false)) addEdge(key(i, j), key(i, j + 1), vCls, vName);
  }
}

export const nearestNode = (lngLat) => {
  const [x, y] = toXY(lngLat);
  let best = null;
  let bestD = Infinity;
  for (const [k, [nx, ny]] of nodes) {
    const d = Math.hypot(nx - x, ny - y);
    if (d < bestD && edges.has(k)) { best = k; bestD = d; }
  }
  return best;
};

/** Dijkstra; `penalty(edgeKey)` lets callers force an alternative. */
export const shortestPath = (from, to, { penalty = () => 1, avoid = [] } = {}) => {
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const open = new Set([from]);
  while (open.size) {
    let cur = null;
    for (const k of open) if (cur === null || dist.get(k) < dist.get(cur)) cur = k;
    if (cur === to) break;
    open.delete(cur);
    for (const e of edges.get(cur) ?? []) {
      if (avoid.includes(e.cls)) continue;
      const alt = dist.get(cur) + e.time * penalty([cur, e.to].sort().join('|')) + 3;
      if (alt < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, alt);
        prev.set(e.to, { from: cur, edge: e });
        open.add(e.to);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path = [];
  for (let k = to; k !== from; k = prev.get(k).from) path.unshift({ from: prev.get(k).from, to: k, ...prev.get(k).edge });
  return path;
};

export const nodeXY = (k) => nodes.get(k);

// ---------- Vector tiles (Mapbox Streets v8 layer names) ----------
const feature = (type, coordinates, properties) => ({
  type: 'Feature', properties, geometry: { type, coordinates },
});
const collection = (features) => ({ type: 'FeatureCollection', features });

const riverLine = [];
for (let t = -24; t <= 24; t += 1) riverLine.push([t * 130, -520 + Math.sin(t / 3.2) * 260 + t * 22]);
const riverPoly = [
  ...riverLine.map(([x, y]) => toLngLat(x, y + 55)),
  ...riverLine.slice().reverse().map(([x, y]) => toLngLat(x, y - 55)),
];
riverPoly.push(riverPoly[0]);
const inRiver = (x, y) => riverLine.some(([rx, ry]) => Math.abs(rx - x) < 110 && Math.abs(ry - y) < 110);

const buildings = [];
const parks = [];
for (let i = -N; i < N; i += 1) {
  for (let j = -N; j < N; j += 1) {
    const [a, b, c, d] = [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)];
    const at = (u, v) => {
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      return lerp(lerp(a, b, u), lerp(d, c, u), v);
    };
    if (rand(i + 90, j + 4) < 0.08) {
      parks.push(feature('Polygon', [[at(0.1, 0.1), at(0.9, 0.1), at(0.9, 0.9), at(0.1, 0.9), at(0.1, 0.1)].map((p) => toLngLat(...p))], { class: 'park' }));
      continue;
    }
    const core = Math.max(0, 1 - Math.hypot(i, j) / 13);
    const cells = 3;
    for (let u = 0; u < cells; u += 1) {
      for (let v = 0; v < cells; v += 1) {
        const r = rand(i * 9 + u, j * 9 + v);
        if (r < 0.12 || (u === 1 && v === 1)) continue;
        const pad = 0.12;
        const s = (1 - 2 * pad) / cells;
        const [u0, v0] = [pad + u * s + 0.012, pad + v * s + 0.012];
        const [u1, v1] = [u0 + s - 0.024, v0 + s - 0.024];
        const mid = at((u0 + u1) / 2, (v0 + v1) / 2);
        if (inRiver(...mid)) continue;
        const height = 9 + r * 16 + (r > 0.86 ? core * 90 : core * 12);
        buildings.push(feature('Polygon', [[at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), at(u0, v0)].map((p) => toLngLat(...p))], { height, min_height: 0, extrude: 'true', type: 'building' }));
      }
    }
  }
}

const vtOptions = { maxZoom: 16, indexMaxZoom: 12, tolerance: 1, buffer: 128, extent: 4096 };
const indexes = {
  road: new GeoJSONVT(collection(roads.map((r) => feature('LineString', r.line.map((p) => toLngLat(...p)), { class: r.cls, name: r.name }))), vtOptions),
  building: new GeoJSONVT(collection(buildings), vtOptions),
  water: new GeoJSONVT(collection([feature('Polygon', [riverPoly], {})]), vtOptions),
  landuse: new GeoJSONVT(collection(parks), vtOptions),
};

export const tile = (z, x, y) => {
  const layers = {};
  for (const [name, index] of Object.entries(indexes)) {
    const t = index.getTile(z, x, y);
    if (t) layers[name] = t;
  }
  return Buffer.from(vtpbf.fromGeojsonVt(layers, { version: 2 }));
};

export const style = {
  version: 8,
  name: 'Mock Navigation Night',
  sources: { composite: { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' } },
  layers: [
    { id: 'land', type: 'background', paint: { 'background-color': '#10151c' } },
    { id: 'landuse', type: 'fill', source: 'composite', 'source-layer': 'landuse', paint: { 'fill-color': '#13241f' } },
    { id: 'water', type: 'fill', source: 'composite', 'source-layer': 'water', paint: { 'fill-color': '#0b2233' } },
    ...['street', 'primary', 'motorway'].map((cls, i) => ({
      id: `road-${cls}`, type: 'line', source: 'composite', 'source-layer': 'road',
      filter: ['==', ['get', 'class'], cls],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['#2a3441', '#3a4757', '#4d5c70'][i],
        'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, 0.6 + i * 0.6, 14, 2 + i * 1.5, 18, 22 + i * 12],
      },
    })),
  ],
};

export const POIS = [
  ['Fernsehturm', 'Panoramastraße 1A, 10178 Berlin', 'attraction', 4, 5],
  ['Hauptbahnhof', 'Europaplatz 1, 10557 Berlin', 'railway_station', -7, 8],
  ['Aral Tankstelle', 'Karl-Marx-Allee 12, 10178 Berlin', 'gas_station', 3, 1],
  ['Shell Tankstelle', 'Oderstraße 40, 10247 Berlin', 'gas_station', -3, 6],
  ['EnBW Ladepark', 'Seeweg 3, 10115 Berlin', 'charging_station', 2, 3],
  ['Parkhaus Mitte', 'Mühlendamm 8, 10178 Berlin', 'parking_lot', 1, 2],
  ['Café Morgenrot', 'Pappelallee 85, 10437 Berlin', 'cafe', 2, -2],
  ['Werkstatt Nord', 'Hafenring 21, 13353 Berlin', 'auto_repair', 7, 11],
].map(([name, address, category, i, j]) => ({ name, address, category, center: toLngLat(...node(i, j)) }));
