/**
 * Turns a raw Mapbox Directions route into the flat model used while driving.
 * Everything is addressed by "along": metres from the start of the route.
 */
import { cumulative, decodePolyline, segmentAt } from '../lib/geo.js';

const KMH_PER_MPH = 1.609344;

/** km/h, Infinity when unrestricted, null when unknown. */
const parseLimit = (entry) => {
  if (!entry || entry.unknown) return null;
  if (entry.none) return Infinity;
  if (!Number.isFinite(entry.speed)) return null;
  return entry.unit === 'mph' ? entry.speed * KMH_PER_MPH : entry.speed;
};

const geometryOf = (g) => (typeof g === 'string' ? decodePolyline(g, 6) : (g?.coordinates ?? []));
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

let counter = 0;

export const parseRoute = (raw) => {
  // The line is rebuilt from the step geometries instead of `raw.geometry`, so that every
  // manoeuvre sits exactly on a vertex. Summing `step.distance` would drift on long routes.
  const coords = [];
  const stepIndex = [];
  const legIndex = [];
  raw.legs.forEach((leg) => {
    const start = Math.max(0, coords.length - 1);
    leg.steps.forEach((step) => {
      const from = Math.max(0, coords.length - 1);
      for (const p of geometryOf(step.geometry)) if (!coords.length || !same(coords.at(-1), p)) coords.push(p);
      stepIndex.push([from, Math.max(from, coords.length - 1)]);
    });
    legIndex.push([start, Math.max(start, coords.length - 1)]);
  });
  if (coords.length < 2) return null;

  const cum = cumulative(coords);
  const segments = coords.length - 1;
  const limits = new Array(segments).fill(null);
  const congestion = new Array(segments).fill('unknown');
  const time = new Array(coords.length).fill(0);

  const legs = raw.legs.map((leg, l) => {
    const [i0, i1] = legIndex[l];
    const start = cum[i0];
    const length = cum[i1] - start;
    const { annotation = {} } = leg;
    const count = annotation.distance?.length ?? 0;

    // Annotations normally map 1:1 on segments. If they don't, fall back to matching by distance.
    let pick = (s) => s - i0;
    if (count && count !== i1 - i0) {
      const acc = [0];
      annotation.distance.forEach((d) => acc.push(acc.at(-1) + d));
      const scale = length > 0 ? acc.at(-1) / length : 1;
      pick = (s) => segmentAt(acc, ((cum[s] + cum[s + 1]) / 2 - start) * scale);
    }

    const weights = [];
    for (let s = i0; s < i1; s += 1) {
      const len = cum[s + 1] - cum[s];
      let speed = length / Math.max(1, leg.duration);
      if (count) {
        const k = pick(s);
        limits[s] = parseLimit(annotation.maxspeed?.[k]);
        congestion[s] = annotation.congestion?.[k] ?? 'unknown';
        const d = annotation.distance[k];
        const t = annotation.duration?.[k];
        if (d > 0 && t > 0) speed = d / t;
      }
      weights.push(len / Math.max(0.5, speed));
    }
    const sum = weights.reduce((a, b) => a + b, 0);
    const scale = sum > 0 ? leg.duration / sum : 0;
    for (let s = i0; s < i1; s += 1) time[s + 1] = time[s] + weights[s - i0] * scale;
    return { start, end: cum[i1], duration: leg.duration, summary: leg.summary ?? '' };
  });

  let n = 0;
  const steps = raw.legs.flatMap((leg, l) =>
    leg.steps.map((step) => {
      const [i0, i1] = stepIndex[n];
      n += 1;
      const start = cum[i0];
      const end = cum[i1];
      return {
        leg: l,
        start,
        end,
        name: step.name ?? '',
        ref: step.ref ?? '',
        maneuver: step.maneuver ?? {},
        drivingSide: step.driving_side ?? 'right',
        // `distanceAlongGeometry` counts back from the manoeuvre at the END of the step.
        banners: (step.bannerInstructions ?? [])
          .map((b) => ({ at: Math.max(start, end - b.distanceAlongGeometry), primary: b.primary, secondary: b.secondary, sub: b.sub }))
          .sort((a, b) => a.at - b.at),
        voices: (step.voiceInstructions ?? [])
          .map((v) => ({ at: Math.max(start, end - v.distanceAlongGeometry), text: v.announcement }))
          .sort((a, b) => a.at - b.at),
      };
    }),
  );

  counter += 1;
  return {
    id: `route-${counter}`,
    coords,
    cum,
    time,
    limits,
    congestion,
    legs,
    steps,
    length: cum.at(-1),
    duration: raw.duration,
    typicalDuration: raw.duration_typical ?? null,
    summary: [...new Set(legs.flatMap((l) => l.summary.split(', ')))].filter(Boolean).join(', '),
    voiceLocale: raw.voiceLocale ?? null,
  };
};

const LEVELS = { moderate: 1, heavy: 2, severe: 3 };

/** Merges segments into [{from, to, level}] runs with level 0–3; from/to are 0–1 along the route. */
export const congestionRuns = (route, maxRuns = 400) => {
  const runs = [];
  route.congestion.forEach((c, i) => {
    const level = LEVELS[c] ?? 0;
    const to = route.cum[i + 1] / route.length;
    if (runs.length && runs.at(-1).level === level) runs.at(-1).to = to;
    else runs.push({ from: route.cum[i] / route.length, to, level });
  });
  if (runs.length <= maxRuns) return runs;
  // Very long routes: resample to a fixed number of bins, keeping the worst level of each.
  const bins = Array.from({ length: maxRuns }, (_, i) => ({ from: i / maxRuns, to: (i + 1) / maxRuns, level: 0 }));
  runs.forEach((r) => {
    for (let b = Math.floor(r.from * maxRuns); b < Math.min(maxRuns, Math.ceil(r.to * maxRuns)); b += 1) bins[b].level = Math.max(bins[b].level, r.level);
  });
  return bins.reduce((out, b) => {
    if (out.length && out.at(-1).level === b.level) out.at(-1).to = b.to;
    else out.push({ ...b });
    return out;
  }, []);
};
