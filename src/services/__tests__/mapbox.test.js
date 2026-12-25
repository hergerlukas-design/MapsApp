import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRoutes, parseCoordinates, searchCategory, searchPlaces, describePoint } from '../mapbox.js';
import { ORIGIN, rawRoutes, TOWER } from '../../nav/__tests__/helpers.js';

const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const mockFetch = (...replies) => {
  const fn = vi.fn();
  replies.forEach((r) => fn.mockImplementationOnce(async () => r));
  vi.stubGlobal('fetch', fn);
  return fn;
};
const urlOf = (fn, i = 0) => new URL(fn.mock.calls[i][0]);
const base = { origin: ORIGIN, stops: [TOWER], avoid: [], lang: 'de', units: 'metric' };
const poi = { type: 'Feature', geometry: { type: 'Point', coordinates: [13.4, 52.5] }, properties: { name: 'X', mapbox_id: 'x' } };

afterEach(() => vi.unstubAllGlobals());

describe('fetchRoutes', () => {
  it('asks for guidance data, exclusions and a start bearing', async () => {
    const fn = mockFetch(reply({ code: 'Ok', routes: rawRoutes([ORIGIN, TOWER.center]) }));
    const routes = await fetchRoutes('pk.t', { ...base, heading: 359.7, avoid: ['toll', 'ferry'] });
    expect(routes[0].length).toBeGreaterThan(100);
    const q = urlOf(fn).searchParams;
    expect(q.get('bearings')).toBe('0,45;');
    expect(q.get('exclude')).toBe('toll,ferry');
    expect(q.get('annotations')).toContain('maxspeed');
    expect(urlOf(fn).pathname).toMatch(/driving-traffic\/13\.405000,52\.520000;/);
  });

  it('retries without bearing when no road matches it', async () => {
    const fn = mockFetch(reply({ code: 'NoSegment' }, 422), reply({ code: 'Ok', routes: rawRoutes([ORIGIN, TOWER.center]) }));
    await fetchRoutes('pk.t', { ...base, heading: 90 });
    expect(urlOf(fn, 1).searchParams.has('bearings')).toBe(false);
  });

  it.each([[401, {}, 'token'], [429, {}, 'rateLimit'], [500, {}, 'server'], [200, { code: 'NoRoute', routes: [] }, 'noRoute']])(
    'maps HTTP %d to a readable code', async (status, body, code) => {
      mockFetch(reply(body, status));
      await expect(fetchRoutes('pk.t', base)).rejects.toMatchObject({ code });
    },
  );

  it('reports a timeout separately from being cancelled', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', (_, { signal }) => new Promise((__, no) => { signal.addEventListener('abort', () => no(new DOMException('', 'AbortError'))); }));
    const slow = expect(fetchRoutes('pk.t', base)).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(10_001);
    await slow;
    vi.useRealTimers();
    const c = new AbortController();
    const cancelled = expect(fetchRoutes('pk.t', { ...base, signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
    c.abort();
    await cancelled;
  });
});

describe('search', () => {
  it('recognises pasted coordinates without a request', async () => {
    const fn = mockFetch();
    expect(parseCoordinates('52.52, 13.405')).toEqual([13.405, 52.52]);
    expect(parseCoordinates('10115 12')).toBeNull();
    expect(parseCoordinates('95.1, 13.4')).toBeNull();
    const [p] = await searchPlaces('pk.t', '52.52 13.405', { lang: 'de' });
    expect(p.center).toEqual([13.405, 52.52]);
    expect(fn).not.toHaveBeenCalled();
  });

  it('falls back to address geocoding when Search Box fails', async () => {
    const fn = mockFetch(reply({}, 500), reply({ features: [poi] }));
    const places = await searchPlaces('pk.t', 'Kantstr', { near: ORIGIN, lang: 'de' });
    expect(urlOf(fn, 1).pathname).toBe('/search/geocode/v6/forward');
    expect(places[0]).toMatchObject({ name: 'X', center: [13.4, 52.5] });
  });

  it('prefers the drivable entrance of a place', async () => {
    mockFetch(reply({ features: [{ ...poi, properties: { ...poi.properties, coordinates: { longitude: 13.4, latitude: 52.5, routable_points: [{ longitude: 13.41, latitude: 52.51 }] } } }] }));
    const [p] = await searchPlaces('pk.t', 'X', { lang: 'de' });
    expect(p.center).toEqual([13.41, 52.51]);
  });

  it('tries the next category id and searches along the route', async () => {
    const fn = mockFetch(reply({ features: [] }), reply({ features: [poi] }));
    const line = Array.from({ length: 500 }, (_, i) => [13 + i / 1000, 52]);
    expect(await searchCategory('pk.t', 'parking', { near: ORIGIN, line, lang: 'de' })).toHaveLength(1);
    expect(urlOf(fn, 1).pathname).toMatch(/category\/parking$/);
    expect(urlOf(fn).searchParams.get('sar_type')).toBe('isochrone');
    expect(urlOf(fn).searchParams.get('route').length).toBeLessThan(700);
  });

  it('labels a map point with its coordinates when reverse geocoding fails', async () => {
    mockFetch(reply({}, 500));
    expect((await describePoint('pk.t', [13.4, 52.5], { lang: 'de' })).name).toBe('52.50000, 13.40000');
  });
});
