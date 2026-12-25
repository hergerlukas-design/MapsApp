import { describe, expect, it } from 'vitest';
import * as geo from '../geo.js';
import { encodePolyline } from '../../../e2e/mock/directions.js';

describe('geo', () => {
  it('measures known distances', () => {
    // Berlin – Munich, roughly 504 km as the crow flies
    expect(geo.distance([13.405, 52.52], [11.582, 48.1351]) / 1000).toBeCloseTo(504, -1);
    expect(geo.distance([13, 52], [13, 52])).toBe(0);
  });

  it('computes bearings and signed turns across north', () => {
    expect(geo.bearing([0, 0], [1, 0])).toBeCloseTo(90);
    expect(geo.bearing([0, 0], [0, -1])).toBeCloseTo(180);
    expect(geo.angleDelta(350, 10)).toBe(20);
    expect(geo.angleDelta(10, 350)).toBe(-20);
    expect(geo.lerpAngle(350, 10, 0.5)).toBe(0);
  });

  it('decodes the reference polyline', () => {
    expect(geo.decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  });

  it('round-trips precision 6', () => {
    const line = [[13.405123, 52.520001], [13.4, 52.53], [-0.1, -33.9]];
    expect(geo.decodePolyline(encodePolyline(line, 6), 6)).toEqual(line);
  });

  it('projects onto a segment and clamps to its ends', () => {
    const mid = geo.projectOnSegment([13.005, 52.001], [13, 52], [13.01, 52]);
    expect(mid.t).toBeCloseTo(0.5, 2);
    expect(mid.lateral).toBeCloseTo(111.2, 0);
    expect(geo.projectOnSegment([12.9, 52], [13, 52], [13.01, 52]).t).toBe(0);
  });

  it('walks along a line', () => {
    const line = [[13, 52], [13.01, 52], [13.01, 52.01]];
    const cum = geo.cumulative(line);
    expect(geo.pointAlong(line, cum, -5)).toEqual(line[0]);
    expect(geo.pointAlong(line, cum, cum[2] + 5)).toEqual(line[2]);
    expect(geo.pointAlong(line, cum, cum[1] / 2)[0]).toBeCloseTo(13.005, 6);
    expect(geo.bearingAlong(line, cum, cum[1] + 100)).toBeCloseTo(0, 1);
    expect(geo.segmentAt(cum, cum[1])).toBe(1);
    expect(geo.segmentAt(cum, 1e9)).toBe(1);
  });
});
