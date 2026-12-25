/** Drives a virtual car along a route at believable speeds, for demos and testing without GPS. */
import { bearingAlong, pointAlong, segmentAt } from '../lib/geo.js';

const ACCEL = 2.4; // m/s²
const BRAKE = 2.6;
const kmh = (v) => v / 3.6;

const cornerSpeed = ({ type, modifier = '' }) => {
  if (type === 'arrive') return 0;
  if (modifier === 'uturn') return kmh(8);
  if (modifier.startsWith('sharp')) return kmh(14);
  if (modifier === 'left' || modifier === 'right') return kmh(24);
  if (modifier.startsWith('slight')) return kmh(45);
  return Infinity;
};

export class Simulator {
  constructor(route, along = 0) {
    this.route = route;
    this.along = along;
    this.speed = 0;
  }

  /** Advances by dt seconds and returns a position fix (without timestamp). */
  step(dt) {
    const { route } = this;
    for (let left = dt; left > 0; left -= 0.1) {
      const h = Math.min(0.1, left);
      const limit = route.limits[segmentAt(route.cum, this.along)];
      let target = kmh(limit === null ? 50 : Math.min(limit, 130)) * 0.98;
      for (const step of route.steps) {
        const gap = step.end - this.along;
        if (gap < 0) continue;
        if (gap > 400) break;
        const next = route.steps[route.steps.indexOf(step) + 1];
        if (next) target = Math.min(target, Math.sqrt(cornerSpeed(next.maneuver) ** 2 + 2 * BRAKE * gap));
      }
      this.speed = this.speed < target ? Math.min(target, this.speed + ACCEL * h) : Math.max(target, this.speed - BRAKE * 1.5 * h);
      this.along = Math.min(route.length, this.along + Math.max(this.speed, 1.2) * h);
    }
    const [lng, lat] = pointAlong(route.coords, route.cum, this.along);
    return { lng, lat, speed: this.speed, heading: bearingAlong(route.coords, route.cum, this.along), accuracy: 4 };
  }
}
