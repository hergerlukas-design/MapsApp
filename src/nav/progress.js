/** Map matching and "what's next" lookups on a parsed route. */
import { angleDelta, bearing, bearingAlong, clamp, pointAlong, projectOnSegment, segmentAt } from '../lib/geo.js';

const WRONG_WAY_PENALTY = 45;

const scan = (route, pos, from, to, { heading, expected }) => {
  let best = null;
  for (let i = from; i <= to; i += 1) {
    const { t, lateral } = projectOnSegment(pos, route.coords[i], route.coords[i + 1]);
    const along = route.cum[i] + (route.cum[i + 1] - route.cum[i]) * t;
    let cost = lateral;
    if (heading !== null) {
      const off = Math.abs(angleDelta(heading, bearing(route.coords[i], route.coords[i + 1])));
      if (off > 100) cost += WRONG_WAY_PENALTY;
    }
    // Prefer continuity where the route crosses or doubles back on itself.
    if (expected !== null) cost += Math.min(25, Math.abs(along - expected) * 0.03);
    if (!best || cost < best.cost) best = { along, lateral, cost };
  }
  return best;
};

/**
 * Snaps a position to the route. Looks near the last known progress first and only searches
 * the whole route when that fails, so a crossing street never teleports the driver ahead.
 */
export const locate = (route, pos, { last = null, heading = null, speed = 0 } = {}) => {
  const final = route.coords.length - 2;
  if (last === null) return scan(route, pos, 0, final, { heading, expected: null });
  const near = scan(
    route, pos,
    segmentAt(route.cum, Math.max(0, last - 60)),
    segmentAt(route.cum, last + Math.max(250, speed * 10)),
    { heading, expected: last + speed },
  );
  if (near.lateral <= 40) return near;
  const far = scan(route, pos, 0, final, { heading, expected: null });
  return far.cost < 25 ? far : near;
};

const lastReached = (list, along) => {
  let hit = null;
  for (const item of list) if (item.at <= along + 0.5) hit = item;
  return hit;
};

/** Everything the HUD needs to know at a given position on the route. */
export const progressAt = (route, along) => {
  const at = clamp(along, 0, route.length);
  const seg = segmentAt(route.cum, at);
  const segLen = route.cum[seg + 1] - route.cum[seg];
  const elapsed = route.time[seg] + (route.time[seg + 1] - route.time[seg]) * (segLen > 0 ? (at - route.cum[seg]) / segLen : 0);

  let index = route.steps.findIndex((s) => at < s.end);
  if (index === -1) index = Math.max(0, route.steps.length - 2);
  const step = route.steps[index];
  const next = route.steps[index + 1] ?? null;
  const after = route.steps[index + 2] ?? null;

  return {
    along: at,
    point: pointAlong(route.coords, route.cum, at),
    bearing: bearingAlong(route.coords, route.cum, at),
    stepIndex: index,
    leg: step.leg,
    street: step.name || step.ref,
    maneuver: next?.maneuver ?? null,
    maneuverStreet: next ? next.name || next.ref : '',
    drivingSide: next?.drivingSide ?? 'right',
    banner: lastReached(step.banners, at) ?? step.banners[0] ?? null,
    toManeuver: Math.max(0, step.end - at),
    // Only worth announcing when the following manoeuvre comes right after this one.
    then: next && after && next.end - next.start < 180 ? after.maneuver : null,
    remaining: route.length - at,
    remainingTime: Math.max(0, route.time.at(-1) - elapsed),
    limit: route.limits[seg],
  };
};

/** Voice prompts that became due between two positions. */
export const dueVoices = (route, stepIndex, along) => route.steps[stepIndex].voices.filter((v) => v.at <= along);
