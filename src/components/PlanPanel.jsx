import { ChevronUp, Plus, X } from 'lucide-react';
import { useSettings } from '../hooks/useSettings.js';
import { distanceText, formatDuration } from '../lib/format.js';

const AVOID = ['toll', 'motorway', 'ferry'];

const Stops = ({ stops, engine }) => {
  const { t } = useSettings();
  return (
    <ol className="space-y-1">
      {stops.map((stop, i) => {
        const last = i === stops.length - 1;
        return (
          <li key={`${stop.id}-${i}`} className="flex items-center gap-2">
            <span className={`pin shrink-0 ${last ? 'pin-finish' : 'pin-stop'}`} aria-label={last ? t('destination') : `${t('stop')} ${i + 1}`} role="img">{last ? '' : i + 1}</span>
            <span className="min-w-0 flex-1 pl-1">
              <span className="block truncate text-lg font-semibold leading-snug">{stop.name}</span>
              {stops.length < 3 && stop.address && <span className="block truncate text-sm text-dim">{stop.address}</span>}
            </span>
            {stops.length > 1 && (
              <>
                {i > 0 && <button type="button" className="grid h-11 w-11 place-items-center text-dim hover:text-ink" aria-label={t('moveUp', { name: stop.name })} title={t('moveUp', { name: stop.name })} onClick={() => engine.moveStop(i, i - 1)}><ChevronUp size={24} aria-hidden="true" /></button>}
                <button type="button" className="grid h-11 w-11 place-items-center text-dim hover:text-alert" aria-label={t('removeStop', { name: stop.name })} onClick={() => engine.removeStop(i)}><X size={20} aria-hidden="true" /></button>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
};

const RouteOption = ({ route, checked, onSelect }) => {
  const { t, fmt } = useSettings();
  const delay = route.typicalDuration ? Math.round((route.duration - route.typicalDuration) / 60) : 0;
  return (
    <button type="button" role="radio" aria-checked={checked} onClick={onSelect} className={`min-w-0 flex-1 rounded-md border-2 px-3 py-2 text-left transition-colors ${checked ? 'border-paint bg-paint/10' : 'border-edge hover:border-dim'}`}>
      <span className={`figures block text-3xl ${checked ? 'text-paint' : ''}`}>{formatDuration(route.duration)}</span>
      <span className="mt-1 line-clamp-2 text-sm">
        {distanceText(route.length, fmt)}{route.summary && ` ${t('via', { name: route.summary })}`}
      </span>
      {route.typicalDuration && <span className={`block text-sm ${delay > 0 ? 'text-stop' : 'text-dim'}`}>{delay > 0 ? t('delay', { min: delay }) : t('noDelay')}</span>}
    </button>
  );
};

/** Everything to decide before setting off: stops, route choice, exclusions. */
const PlanPanel = ({ state, engine, onAddStop, onStart }) => {
  const { t, settings, update } = useSettings();
  const { stops, routes, selected, loading, error, fix } = state;
  const toggle = (id) => update({ avoid: settings.avoid.includes(id) ? settings.avoid.filter((x) => x !== id) : [...settings.avoid, id] });

  return (
    <section aria-label={t('route')} className="scroll max-h-[62vh] rounded-xl bg-panel/95 p-4 side:max-h-full">
      {/* A single destination shares its row with the close button; a list of stops needs the full width */}
      <div className={stops.length > 1 ? '' : 'flex items-start gap-2'}>
        <div className={stops.length > 1 ? 'mb-2 flex items-center justify-between' : 'order-last'}>
          {stops.length > 1 && <h2 className="font-hud text-2xl font-extrabold italic">{t('route')}</h2>}
          <button type="button" className="btn-icon -mr-1 -mt-1" aria-label={t('close')} onClick={() => engine.cancel()}><X size={24} aria-hidden="true" /></button>
        </div>
        <div className="min-w-0 flex-1"><Stops stops={stops} engine={engine} /></div>
      </div>

      <div className="mt-3 min-h-[5.6rem]">
        {loading && <p role="status" className="py-6 text-center font-hud text-2xl font-bold italic text-dim">{t('calculating')}</p>}
        {error && (
          <div role="alert" className="flex items-center gap-3 py-3">
            <p className="flex-1 text-alert">{t(`error.${error}`)}</p>
            <button type="button" className="btn-quiet shrink-0" onClick={() => engine.retry()}>{t('retry')}</button>
          </div>
        )}
        {!loading && routes.length > 0 && (
          <div role="radiogroup" aria-label={t('route')} className="flex gap-2">
            {routes.map((r, i) => <RouteOption key={r.id} route={r} checked={i === selected} onSelect={() => engine.selectRoute(i)} />)}
          </div>
        )}
      </div>

      <div className="no-bar -mx-4 mt-3 flex items-center gap-2 overflow-x-auto px-4 py-1" role="group" aria-label={t('avoid')}>
        <span className="text-dim">{t('avoid')}</span>
        {AVOID.map((id) => (
          <button key={id} type="button" className="chip" aria-pressed={settings.avoid.includes(id)} onClick={() => toggle(id)}>{t(`avoid.${id}`)}</button>
        ))}
      </div>

      {!fix && <p className="mt-3 text-stop">{t('noGpsYet')}</p>}
      <div className="sticky -bottom-4 -mx-4 -mb-4 mt-1 flex items-center gap-2 bg-panel p-4 pt-3">
        <button type="button" className="btn-quiet px-3" onClick={onAddStop}><Plus size={20} aria-hidden="true" />{t('stop')}</button>
        <button type="button" className="btn-quiet px-3" disabled={!routes.length || loading} onClick={() => onStart(true)}>{t('simulate')}</button>
        <button type="button" className="btn-go ml-2 flex-1" disabled={!routes.length || loading || !fix} onClick={() => onStart(false)}>{t('start')}</button>
      </div>
    </section>
  );
};

export default PlanPanel;
