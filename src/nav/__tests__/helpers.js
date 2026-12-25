import { directions } from '../../../e2e/mock/directions.js';
import { CENTER, POIS } from '../../../e2e/mock/city.js';
import { parseRoute } from '../route.js';

export const ORIGIN = CENTER;
export const place = (name) => {
  const p = POIS.find((x) => x.name === name);
  return { id: name, name, address: p.address, center: p.center };
};
export const TOWER = place('Fernsehturm');
export const STATION = place('Hauptbahnhof');
export const FUEL = place('Aral Tankstelle');

export const rawRoutes = (coords, params = {}) =>
  directions(coords, new URLSearchParams({ geometries: 'polyline6', language: 'de', ...params })).routes;

export const route = (...stops) => parseRoute(rawRoutes([ORIGIN, ...stops.map((s) => s.center)])[0]);

export const flush = () => new Promise((r) => { setTimeout(r, 0); });
