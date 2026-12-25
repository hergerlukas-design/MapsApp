/** Builds Mapbox Directions v5 shaped responses from the mock road graph. */
import { SPEED, nearestNode, nodeXY, shortestPath, toLngLat } from './city.js';

const bearing = ([x1, y1], [x2, y2]) => ((Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI + 360) % 360;
const delta = (a, b) => ((b - a + 540) % 360) - 180;

export const encodePolyline = (coords, precision = 6) => {
  const f = 10 ** precision;
  let out = '';
  let pLat = 0;
  let pLng = 0;
  const enc = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    let s = '';
    while (n >= 0x20) { s += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>>= 5; }
    return s + String.fromCharCode(n + 63);
  };
  for (const [lng, lat] of coords) {
    const a = Math.round(lat * f);
    const b = Math.round(lng * f);
    out += enc(a - pLat) + enc(b - pLng);
    pLat = a;
    pLng = b;
  }
  return out;
};

const modifierOf = (d) => {
  const a = Math.abs(d);
  if (a < 20) return 'straight';
  const side = d > 0 ? 'right' : 'left';
  if (a < 50) return `slight ${side}`;
  if (a > 130) return `sharp ${side}`;
  return side;
};
const DE = {
  straight: 'Geradeaus weiter', left: 'Links abbiegen', right: 'Rechts abbiegen',
  'slight left': 'Leicht links halten', 'slight right': 'Leicht rechts halten',
  'sharp left': 'Scharf links abbiegen', 'sharp right': 'Scharf rechts abbiegen',
};
const EN = {
  straight: 'Continue straight', left: 'Turn left', right: 'Turn right',
  'slight left': 'Keep left', 'slight right': 'Keep right',
  'sharp left': 'Sharp left', 'sharp right': 'Sharp right',
};

/** Splits a street into ~40 m segments so annotations have realistic density. */
const densify = (edge) => {
  const [a, b] = [nodeXY(edge.from), nodeXY(edge.to)];
  const n = Math.max(1, Math.round(edge.len / 42));
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
};

const buildLeg = (path, { lang, arriveText }) => {
  const T = lang === 'en' ? EN : DE;
  const onto = lang === 'en' ? 'onto' : 'auf';
  const groups = [];
  path.forEach((edge, i) => {
    const prev = path[i - 1];
    const turn = prev ? delta(bearing(nodeXY(prev.from), nodeXY(prev.to)), bearing(nodeXY(edge.from), nodeXY(edge.to))) : 0;
    if (!prev || prev.name !== edge.name || Math.abs(turn) > 45) groups.push({ edges: [], turn });
    groups.at(-1).edges.push(edge);
  });

  const annotation = { distance: [], duration: [], maxspeed: [], congestion: [] };
  const steps = groups.map((g, gi) => {
    const xy = [];
    for (const [ei, e] of g.edges.entries()) {
      const pts = densify(e);
      xy.push(...(xy.length ? pts.slice(1) : pts));
      const segs = pts.length - 1;
      const jam = (gi * 3 + ei) % 7;
      for (let s = 0; s < segs; s += 1) {
        const level = jam === 3 ? 'heavy' : jam === 4 ? 'moderate' : 'low';
        annotation.distance.push(e.len / segs);
        annotation.duration.push((e.time / segs) * (jam === 3 ? 2.2 : 1.25));
        annotation.maxspeed.push(e.cls === 'motorway' && ei > 3 ? { none: true } : { speed: SPEED[e.cls], unit: 'km/h' });
        annotation.congestion.push(level);
      }
    }
    const distance = g.edges.reduce((s, e) => s + e.len, 0);
    const mod = gi === 0 ? undefined : modifierOf(g.turn);
    return {
      xy, distance, duration: g.edges.reduce((s, e) => s + e.time * 1.25, 0), name: g.edges[0].name, mode: 'driving', driving_side: 'right',
      maneuver: {
        type: gi === 0 ? 'depart' : 'turn', modifier: mod, location: toLngLat(...xy[0]),
        bearing_before: 0, bearing_after: Math.round(bearing(xy[0], xy[1])),
        instruction: gi === 0 ? `${g.edges[0].name}` : `${T[mod]} ${onto} ${g.edges[0].name}`,
      },
    };
  });
  const end = steps.at(-1).xy.at(-1);
  steps.push({
    xy: [end, end], distance: 0, duration: 0, name: steps.at(-1).name, mode: 'driving', driving_side: 'right',
    maneuver: { type: 'arrive', modifier: 'right', location: toLngLat(...end), bearing_before: 0, bearing_after: 0, instruction: arriveText },
  });

  steps.forEach((s, i) => {
    const next = steps[i + 1];
    s.voiceInstructions = [];
    s.bannerInstructions = [];
    if (!next) return;
    const { type, modifier, instruction } = next.maneuver;
    const primary = { text: type === 'arrive' ? arriveText : next.name, type, modifier, components: [{ type: 'text', text: next.name }] };
    s.bannerInstructions.push({ distanceAlongGeometry: s.distance, primary, secondary: null, sub: null });
    if (type === 'turn' && s.distance > 260) {
      const left = modifier.includes('left');
      s.bannerInstructions.push({
        distanceAlongGeometry: 240, primary, secondary: null,
        sub: {
          text: '',
          components: [
            { type: 'lane', text: '', directions: ['left'], active: left, ...(left && { active_direction: 'left' }) },
            { type: 'lane', text: '', directions: ['straight'], active: false },
            { type: 'lane', text: '', directions: ['straight', 'right'], active: !left, ...(!left && { active_direction: 'right' }) },
          ],
        },
      });
    }
    if (i === 0) s.voiceInstructions.push({ distanceAlongGeometry: s.distance, announcement: `${lang === 'en' ? 'Head along' : 'Dem Straßenverlauf folgen:'} ${s.name}` });
    if (s.distance > 260) s.voiceInstructions.push({ distanceAlongGeometry: 230, announcement: lang === 'en' ? `In 230 meters, ${instruction}` : `In 230 Metern ${instruction}` });
    s.voiceInstructions.push({ distanceAlongGeometry: Math.min(60, s.distance * 0.5), announcement: instruction });
  });
  return { steps, annotation, summary: [...new Set(path.filter((e) => e.cls !== 'street').map((e) => e.name))].slice(0, 2).join(', ') || path[0].name };
};

export const directions = (coords, params) => {
  const lang = params.get('language')?.slice(0, 2) ?? 'en';
  const avoid = (params.get('exclude') ?? '').split(',').filter(Boolean);
  const geometries = params.get('geometries') ?? 'polyline';
  const stops = coords.map(nearestNode);

  const make = (penalty) => {
    const paths = [];
    for (let i = 1; i < stops.length; i += 1) {
      const p = shortestPath(stops[i - 1], stops[i], { avoid, penalty });
      if (!p) return null;
      paths.push(p);
    }
    const legs = paths.map((p, i) => buildLeg(p, {
      lang,
      arriveText: i === paths.length - 1
        ? (lang === 'en' ? 'You have arrived at your destination' : 'Sie haben Ihr Ziel erreicht')
        : (lang === 'en' ? 'You have arrived at your stop' : 'Sie haben Ihren Zwischenstopp erreicht'),
    }));
    const xy = [];
    legs.forEach((l) => l.steps.forEach((s) => {
      const pts = s.maneuver.type === 'arrive' ? [] : s.xy;
      xy.push(...(xy.length ? pts.slice(1) : pts));
    }));
    const encode = (pts) => {
      const ll = pts.map((p) => toLngLat(...p));
      if (geometries === 'geojson') return { type: 'LineString', coordinates: ll };
      return encodePolyline(ll, geometries === 'polyline6' ? 6 : 5);
    };
    const out = legs.map((l) => ({
      summary: l.summary,
      distance: l.steps.reduce((s, x) => s + x.distance, 0),
      duration: l.annotation.duration.reduce((s, x) => s + x, 0),
      annotation: l.annotation,
      steps: l.steps.map(({ xy: pts, ...s }) => ({ ...s, geometry: encode(pts) })),
    }));
    const duration = out.reduce((s, l) => s + l.duration, 0);
    return {
      geometry: encode(xy), legs: out, duration, duration_typical: duration * 0.88,
      distance: out.reduce((s, l) => s + l.distance, 0), weight_name: 'auto', weight: duration, voiceLocale: lang,
      used: new Set(paths.flat().map((e) => [e.from, e.to].sort().join('|'))),
    };
  };

  const main = make(() => 1);
  if (!main) return { code: 'NoRoute', message: 'No route found', routes: [] };
  const routes = [main];
  if (params.get('alternatives') === 'true') {
    const alt = make((k) => (main.used.has(k) ? 1.6 : 1));
    if (alt && Math.abs(alt.distance - main.distance) > 1) routes.push(alt);
  }
  routes.forEach((r) => delete r.used);
  return { code: 'Ok', uuid: 'mock', routes, waypoints: coords.map((c) => ({ name: '', location: c })) };
};
