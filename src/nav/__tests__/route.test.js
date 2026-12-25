import { describe, expect, it } from 'vitest';
import { bearingAlong, pointAlong, segmentAt } from '../../lib/geo.js';
import { locate, progressAt } from '../progress.js';
import { congestionRuns, parseRoute } from '../route.js';
import { Simulator } from '../simulator.js';
import { FUEL, ORIGIN, rawRoutes, route, STATION, TOWER } from './helpers.js';

describe('parseRoute', () => {
  const r = route(FUEL, STATION);

  it('covers the whole route with contiguous steps and legs', () => {
    expect(r.legs).toHaveLength(2);
    expect(r.legs[0].end).toBe(r.legs[1].start);
    expect(r.legs[1].end).toBeCloseTo(r.length);
    r.steps.slice(1).forEach((s, i) => expect(s.start).toBe(r.steps[i].end));
  });

  it('places manoeuvres on the line and keeps the total time', () => {
    r.steps.forEach((s) => {
      const [lng, lat] = pointAlong(r.coords, r.cum, s.start);
      expect(lng).toBeCloseTo(s.maneuver.location[0], 5);
      expect(lat).toBeCloseTo(s.maneuver.location[1], 5);
    });
    expect(r.time.at(-1)).toBeCloseTo(r.duration, 3);
    expect(r.time.every((t, i) => !i || t >= r.time[i - 1])).toBe(true);
  });

  it('understands every speed limit form', () => {
    const [raw] = rawRoutes([ORIGIN, TOWER.center]);
    const { maxspeed } = raw.legs[0].annotation;
    maxspeed[0] = { none: true };
    maxspeed[1] = { unknown: true };
    maxspeed[2] = { speed: 30, unit: 'mph' };
    const { limits } = parseRoute(raw);
    expect(limits[0]).toBe(Infinity);
    expect(limits[1]).toBeNull();
    expect(limits[2]).toBeCloseTo(48.28, 2);
  });

  it('survives annotations that do not match the geometry, or are missing', () => {
    const [raw] = rawRoutes([ORIGIN, TOWER.center]);
    const a = raw.legs[0].annotation;
    a.distance[1] += a.distance[0];
    ['distance', 'duration', 'maxspeed', 'congestion'].forEach((k) => a[k].shift());
    const shifted = parseRoute(raw);
    expect(shifted.time.at(-1)).toBeCloseTo(raw.duration, 3);
    expect(shifted.limits.every((l) => l > 0)).toBe(true);
    delete raw.legs[0].annotation;
    const bare = parseRoute(raw);
    expect(bare.time.at(-1)).toBeCloseTo(raw.duration, 3);
    expect(progressAt(bare, 50).limit).toBeNull();
  });

  it('merges congestion into gapless runs and caps their number', () => {
    const runs = congestionRuns(r);
    expect(runs[0].from).toBe(0);
    expect(runs.at(-1).to).toBeCloseTo(1);
    runs.slice(1).forEach((run, i) => expect(run.from).toBe(runs[i].to));
    expect(congestionRuns(r, 5).length).toBeLessThanOrEqual(5);
  });
});

describe('locate', () => {
  it('snaps with a GPS offset and reports the distance to the line', () => {
    const r = route(TOWER);
    const [lng, lat] = pointAlong(r.coords, r.cum, 400);
    const m = locate(r, [lng, lat + 8 / 111320], { last: 390, speed: 10, heading: bearingAlong(r.coords, r.cum, 400) });
    expect(Math.abs(m.along - 400)).toBeLessThan(9);
    expect(m.lateral).toBeLessThan(9);
  });

  it('uses heading and continuity where the route doubles back on the same street', () => {
    // 0 → 1 km east and straight back again
    const out = Array.from({ length: 11 }, (_, i) => [13 + i * 0.001, 52]);
    const coords = [...out, ...out.slice(0, -1).reverse()];
    const cum = [0];
    for (let i = 1; i < coords.length; i += 1) cum.push(cum[i - 1] + 68.5);
    const r = { coords, cum };
    const p = [13.003, 52];
    expect(locate(r, p, { last: 200, heading: 90, speed: 10 }).along).toBeCloseTo(3 * 68.5, 0);
    expect(locate(r, p, { last: 17 * 68.5 - 20, heading: 270, speed: 10 }).along).toBeCloseTo(17 * 68.5, 0);
    expect(locate(r, p, { heading: 270, speed: 10 }).along).toBeCloseTo(17 * 68.5, 0);
  });
});

describe('progressAt', () => {
  it('counts down to the next manoeuvre and the destination', () => {
    const r = route(TOWER);
    const a = progressAt(r, 10);
    const b = progressAt(r, 60);
    expect(a.toManeuver - b.toManeuver).toBeCloseTo(50);
    expect(b.remainingTime).toBeLessThan(a.remainingTime);
    expect(a.maneuver.type).toBe('turn');
    const end = progressAt(r, r.length + 100);
    expect(end.remaining).toBe(0);
    expect(end.maneuver.type).toBe('arrive');
  });
});

describe('Simulator', () => {
  it('arrives, brakes for corners and respects limits', () => {
    const r = route(STATION);
    const sim = new Simulator(r);
    const turn = r.steps[1].start;
    let atTurn = null;
    let t = 0;
    while (sim.along < r.length && t < 1200) {
      const before = sim.along;
      const fix = sim.step(1);
      t += 1;
      const limits = r.limits.slice(segmentAt(r.cum, before - 60), segmentAt(r.cum, sim.along) + 1);
      expect(fix.speed * 3.6).toBeLessThanOrEqual(Math.min(130, Math.max(...limits)));
      if (atTurn === null && sim.along >= turn) atTurn = fix.speed * 3.6;
    }
    expect(sim.along).toBe(r.length);
    expect(atTurn).toBeLessThan(35);
  });
});
