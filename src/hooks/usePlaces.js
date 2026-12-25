import { useCallback, useEffect, useMemo, useState } from 'react';
import { load, save } from '../lib/storage.js';

const EMPTY = { home: null, work: null, starred: [], recents: [] };
const MAX_RECENTS = 8;
const slim = ({ id, name, address, center }) => ({ id, name, address, center });

/** Saved and recently used places, stored on this device only. */
export const usePlaces = () => {
  const [places, setPlaces] = useState(() => ({ ...EMPTY, ...load('places', EMPTY) }));
  useEffect(() => save('places', places), [places]);

  const remember = useCallback((place) => setPlaces((p) => ({
    ...p, recents: [slim(place), ...p.recents.filter((r) => r.id !== place.id)].slice(0, MAX_RECENTS),
  })), []);

  /** @param slot 'home' | 'work' | 'starred' */
  const store = useCallback((slot, place) => setPlaces((p) => (
    slot === 'starred' ? { ...p, starred: [slim(place), ...p.starred.filter((s) => s.id !== place.id)] } : { ...p, [slot]: slim(place) }
  )), []);

  const forget = useCallback((id) => setPlaces((p) => ({
    ...p,
    home: p.home?.id === id ? null : p.home,
    work: p.work?.id === id ? null : p.work,
    starred: p.starred.filter((s) => s.id !== id),
  })), []);

  return useMemo(() => ({ ...places, remember, store, forget }), [places, remember, store, forget]);
};
