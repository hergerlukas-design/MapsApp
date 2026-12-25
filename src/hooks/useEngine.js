import { useEffect, useState, useSyncExternalStore } from 'react';
import { load, save } from '../lib/storage.js';
import { NavEngine } from '../nav/engine.js';
import { fetchRoutes } from '../services/mapbox.js';

const BERLIN = [13.405, 52.52];
const RESUME_WINDOW = 4 * 3600_000;

/** An unfinished trip from a previous visit, e.g. after the phone killed the tab. */
export const loadInterruptedTrip = () => {
  const trip = load('activeTrip', null);
  return trip?.stops?.length && Date.now() - trip.at < RESUME_WINDOW ? trip : null;
};

/** Creates the engine once, feeds it GPS and time, and returns it with its current state. */
export const useEngine = (token, settings) => {
  const [engine] = useState(() => {
    const e = new NavEngine({ fetchRoutes: (query) => fetchRoutes(token, query) });
    e.setFallbackOrigin(load('lastPosition', BERLIN));
    return e;
  });
  const state = useSyncExternalStore(engine.subscribe, engine.getState);

  const { avoid, lang, units, tolerance } = settings;
  useEffect(() => engine.setOptions({ avoid, lang, units, tolerance }), [engine, avoid, lang, units, tolerance]);

  // One watcher for the lifetime of the app. Restarting it costs the phone its GPS lock.
  useEffect(() => {
    if (!navigator.geolocation) {
      engine.setGpsError('unavailable');
      return undefined;
    }
    const id = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => engine.updatePosition({
        lng: coords.longitude,
        lat: coords.latitude,
        speed: coords.speed,
        heading: coords.heading,
        accuracy: coords.accuracy,
        // Some browsers report timestamps on another clock
        time: Math.abs(Date.now() - timestamp) < 60_000 ? timestamp : Date.now(),
      }),
      (error) => engine.setGpsError({ 1: 'denied', 2: 'unavailable', 3: 'timeout' }[error.code] ?? 'unavailable'),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [engine]);

  useEffect(() => {
    const id = setInterval(() => engine.tick(), 1000);
    return () => clearInterval(id);
  }, [engine]);

  // Remember where we are and where we're going, so a reload doesn't lose the trip.
  useEffect(() => {
    const persist = () => {
      const { phase, simulating, stops, fix } = engine.getState();
      if (simulating) return;
      if (fix) {
        save('lastPosition', [fix.lng, fix.lat]);
        engine.setFallbackOrigin([fix.lng, fix.lat]);
      }
      if (phase === 'driving') save('activeTrip', { stops, at: Date.now() });
    };
    const id = setInterval(persist, 10_000);
    window.addEventListener('pagehide', persist);
    return () => {
      clearInterval(id);
      window.removeEventListener('pagehide', persist);
    };
  }, [engine]);

  const { phase, stops, simulating } = state;
  useEffect(() => {
    if (phase === 'driving' && !simulating) save('activeTrip', { stops, at: Date.now() });
    if (phase === 'arrived') save('activeTrip', null);
  }, [phase, stops, simulating]);

  return [engine, state];
};
