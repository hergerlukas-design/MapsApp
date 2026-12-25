/**
 * Dial geometry. Like a real speedometer the scale is stretched where it matters:
 * city speeds get as much of the dial as the whole stretch from 130 to 240 km/h.
 */
import { clamp } from './geo.js';

export const START = 225; // degrees clockwise from 12 o'clock
export const SWEEP = 270;

const SCALE = [[0, 0], [60, 0.4], [130, 0.76], [240, 1]];

/** Position on the dial (0–1) for a speed in km/h. */
export const dialPosition = (kmh) => {
  const v = clamp(kmh, 0, 240);
  const i = SCALE.findIndex(([limit], k) => k > 0 && v <= limit);
  const [[v0, p0], [v1, p1]] = [SCALE[i - 1], SCALE[i]];
  return p0 + ((v - v0) / (v1 - v0)) * (p1 - p0);
};

export const polar = (position, radius, center = 200) => {
  const rad = ((START + position * SWEEP) * Math.PI) / 180;
  return [center + Math.sin(rad) * radius, center - Math.cos(rad) * radius];
};

export const arc = (from, to, radius) => {
  const [x1, y1] = polar(from, radius);
  const [x2, y2] = polar(to, radius);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${radius} ${radius} 0 ${(to - from) * SWEEP > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

/** Labels at the speeds that road signs use. */
export const ticksFor = (units) => {
  const factor = units === 'imperial' ? 1.609344 : 1;
  const labels = units === 'imperial' ? [0, 20, 30, 40, 60, 80, 110, 140] : [0, 30, 50, 80, 100, 130, 180, 240];
  const minor = Array.from({ length: units === 'imperial' ? 15 : 25 }, (_, i) => i * 10).filter((v) => !labels.includes(v));
  return [...labels.map((v) => ({ v, major: true })), ...minor.map((v) => ({ v, major: false }))]
    .map(({ v, major }) => ({ label: v, major, position: dialPosition(v * factor) }));
};
