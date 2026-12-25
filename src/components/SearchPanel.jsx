import { Briefcase, Car, Coffee, Delete, Fuel, Home, MapPin, History, Star, Utensils, X, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSettings } from '../hooks/useSettings.js';
import { distanceText } from '../lib/format.js';
import { distance } from '../lib/geo.js';
import { searchCategory, searchPlaces } from '../services/mapbox.js';
import Dialog from './Dialog.jsx';

const CATEGORY_ICONS = { fuel: Fuel, charging: Zap, parking: Car, food: Utensils, coffee: Coffee };
const DEBOUNCE_MS = 280;

const PlaceRow = ({ place, near, icon: Icon = MapPin, title, canAddStop, onGo, onStop, saved, onStore, onForget }) => {
  const { t, fmt } = useSettings();
  const [saving, setSaving] = useState(false);
  const away = near ? distance(near, place.center) : null;
  return (
    <li className="border-b border-edge">
      <div className="flex items-stretch gap-1">
        <button type="button" onClick={() => onGo(place)} className="flex min-w-0 flex-1 items-center gap-4 rounded-md px-2 py-3 text-left hover:bg-raised">
          <Icon size={24} className="shrink-0 text-paint" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-lg font-semibold">{title ?? place.name}</span>
            <span className="block truncate text-dim">{title && place.name !== place.address ? `${place.name}${place.address ? `, ${place.address}` : ''}` : place.address}</span>
          </span>
          {away !== null && <span className="shrink-0 font-hud text-lg font-semibold text-dim">{distanceText(away, fmt)}</span>}
        </button>
        {canAddStop && (
          <button type="button" onClick={() => onStop(place)} className="my-2 shrink-0 rounded-md border border-stop px-3 font-semibold text-stop transition-colors hover:bg-stop hover:text-ground">{t('asStop')}</button>
        )}
        <button
          type="button"
          onClick={() => (saved ? onForget(place.id) : setSaving((s) => !s))}
          aria-label={saved ? `${place.name}: ${t('removeSaved')}` : t('savePlace', { name: place.name })}
          aria-expanded={saved ? undefined : saving}
          className="grid w-12 shrink-0 place-items-center rounded-md text-dim hover:text-stop"
        >
          <Star size={22} className={saved ? 'fill-stop text-stop' : ''} aria-hidden="true" />
        </button>
      </div>
      {saving && (
        <div className="flex flex-wrap items-center gap-2 px-2 pb-3">
          <span className="text-dim">{t('saveAs')}</span>
          {[['home', Home, 'home'], ['work', Briefcase, 'work'], ['starred', Star, 'favorite']].map(([slot, SlotIcon, label]) => (
            <button key={slot} type="button" className="chip" onClick={() => { onStore(slot, place); setSaving(false); }}>
              <SlotIcon size={18} aria-hidden="true" />{t(label)}
            </button>
          ))}
        </div>
      )}
    </li>
  );
};

const SearchPanel = ({ token, near, places, routeAhead, hasDestination, intent, onGo, onStop, onStored, onClose }) => {
  const { t, settings } = useSettings();
  const { lang } = settings;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(null);
  const [found, setFound] = useState({ status: 'idle', items: [] });
  const input = useRef(null);
  // The panel searches around where it was opened. A moving car must not re-run the request every second.
  const [origin] = useState(near);
  const [line] = useState(routeAhead);

  const text = query.trim();
  const active = category !== null || text.length > 2;

  useEffect(() => {
    if (!active) return undefined;
    const request = new AbortController();
    const run = async () => {
      setFound((f) => ({ ...f, status: 'loading' }));
      try {
        const options = { near: origin, lang, signal: request.signal };
        const items = category ? await searchCategory(token, category, { ...options, line }) : await searchPlaces(token, text, options);
        if (!request.signal.aborted) setFound({ status: 'done', items });
      } catch (error) {
        if (!request.signal.aborted) setFound({ status: error.code ?? 'network', items: [] });
      }
    };
    const timer = setTimeout(run, category ? 0 : DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [active, text, category, token, lang, origin, line]);

  const savedIds = new Set([places.home, places.work, ...places.starred].filter(Boolean).map((p) => p.id));
  const row = (place, extra = {}) => (
    <PlaceRow
      key={place.id}
      place={place}
      near={origin}
      canAddStop={hasDestination}
      saved={savedIds.has(place.id)}
      onGo={onGo}
      onStop={onStop}
      onStore={(slot, p) => { places.store(slot, p); onStored(slot, p); }}
      onForget={places.forget}
      {...extra}
    />
  );
  const starred = places.starred.filter((p) => p.id !== places.home?.id && p.id !== places.work?.id);
  const recents = places.recents.filter((p) => !savedIds.has(p.id));
  const failed = !['idle', 'loading', 'done'].includes(found.status);

  return (
    <Dialog label={t('search')} onClose={onClose}>
      <div className="mx-auto flex h-full max-w-2xl flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <input
              ref={input}
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              autoFocus
              value={query}
              onChange={(e) => { setQuery(e.target.value); setCategory(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && found.status === 'done' && found.items.length && active) onGo(found.items[0]); }}
              placeholder={t('searchPlaceholder')}
              aria-label={t('search')}
              className="field pr-12 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" aria-label={t('clear')} onClick={() => { setQuery(''); input.current.focus(); }} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-dim hover:text-ink">
                <Delete size={22} aria-hidden="true" />
              </button>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label={t('close')} className="btn-quiet px-3.5"><X size={24} aria-hidden="true" /></button>
        </div>

        {intent && <p className="mt-3 text-dim">{t('choosePlaceFor', { name: t(intent) })}</p>}

        <div className="no-bar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 py-1" role="group" aria-label={line ? t('alongRoute') : t('nearby')}>
          {Object.entries(CATEGORY_ICONS).map(([id, Icon]) => (
            <button key={id} type="button" className="chip" aria-pressed={category === id} onClick={() => { setQuery(''); setCategory(category === id ? null : id); }}>
              <Icon size={18} aria-hidden="true" />{t(`category.${id}`)}
            </button>
          ))}
        </div>

        <div className="scroll mt-3 min-h-0 flex-1 pb-6">
          {active ? (
            <>
              <h2 className="section-title" aria-live="polite">
                {found.status === 'loading' || found.status === 'idle' ? t('searching') : category ? t(line ? 'alongRoute' : 'nearby') : t('results')}
              </h2>
              {failed && <p role="alert" className="text-alert">{t(`error.${found.status}`)}</p>}
              {found.status === 'done' && !found.items.length && <p className="text-dim">{t('noResults')}</p>}
              <ul>{found.items.map((p) => row(p))}</ul>
            </>
          ) : (
            <>
              {(places.home || places.work || starred.length > 0) && (
                <>
                  <h2 className="section-title">{t('saved')}</h2>
                  <ul className="mb-6">
                    {places.home && row(places.home, { icon: Home, title: t('home') })}
                    {places.work && row(places.work, { icon: Briefcase, title: t('work') })}
                    {starred.map((p) => row(p, { icon: Star }))}
                  </ul>
                </>
              )}
              {recents.length > 0 && (
                <>
                  <h2 className="section-title">{t('recent')}</h2>
                  <ul>{recents.map((p) => row(p, { icon: History }))}</ul>
                </>
              )}
              {!savedIds.size && !recents.length && !intent && <p className="mt-6 text-lg text-dim">{t('emptySearch')}</p>}
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
};

export default SearchPanel;
