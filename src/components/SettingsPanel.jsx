import { PAINTS, useSettings } from '../hooks/useSettings.js';
import { distanceText, formatDate, formatDuration, speedUnit } from '../lib/format.js';
import Dialog from './Dialog.jsx';

const Switch = ({ label, checked, onChange }) => (
  <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-14 w-full items-center justify-between gap-4 text-left text-lg">
    {label}
    <span className={`flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors ${checked ? 'bg-paint' : 'bg-edge'}`} aria-hidden="true">
      <span className={`h-6 w-6 rounded-full transition-transform ${checked ? 'translate-x-6 bg-ground' : 'bg-dim'}`} />
    </span>
  </button>
);

const Choice = ({ label, value, options, onChange }) => (
  <div className="flex min-h-14 flex-wrap items-center justify-between gap-2" role="radiogroup" aria-label={label}>
    <span className="text-lg">{label}</span>
    <span className="flex gap-2">
      {options.map(([id, text]) => <button key={id} type="button" role="radio" aria-checked={value === id} className="chip" onClick={() => onChange(id)}>{text}</button>)}
    </span>
  </div>
);

const SettingsPanel = ({ trips, onClearTrips, onChangeToken, onClose }) => {
  const { t, settings, update, fmt } = useSettings();
  return (
    <Dialog label={t('settings')} onClose={onClose}>
      <div className="scroll h-full">
        <div className="mx-auto max-w-2xl px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
          <div className="flex items-center justify-between">
            <h2 className="font-hud text-3xl font-extrabold italic">{t('settings')}</h2>
            <button type="button" className="btn-quiet" onClick={onClose}>{t('close')}</button>
          </div>

          <h3 className="section-title mt-6">{t('paint')}</h3>
          <div role="radiogroup" aria-label={t('paint')} className="flex gap-3 px-2">
            {Object.entries(PAINTS).map(([id, color]) => (
              <button key={id} type="button" role="radio" aria-checked={settings.paint === id} aria-label={t(`paint.${id}`)} title={t(`paint.${id}`)} onClick={() => update({ paint: id })} className={`h-12 flex-1 -skew-x-12 rounded-md transition-shadow ${settings.paint === id ? 'ring-4 ring-ink ring-offset-4 ring-offset-ground' : ''}`} style={{ background: color }} />
            ))}
          </div>

          <div className="mt-6 divide-y divide-edge border-y border-edge">
            <Switch label={t('voice')} checked={settings.voice} onChange={(voice) => update({ voice })} />
            <Switch label={t('alert')} checked={settings.alert} onChange={(alert) => update({ alert })} />
            <Choice label={t('tolerance')} value={settings.tolerance} options={[0, 5, 10].map((v) => [v, `${settings.units === 'imperial' ? Math.round(v / 1.609) : v} ${speedUnit(settings.units)}`])} onChange={(tolerance) => update({ tolerance })} />
            <Choice label={t('units')} value={settings.units} options={[['metric', t('metric')], ['imperial', t('imperial')]]} onChange={(units) => update({ units })} />
            <Choice label={t('language')} value={settings.lang} options={[['de', 'Deutsch'], ['en', 'English']]} onChange={(lang) => update({ lang })} />
          </div>

          <h3 className="section-title mt-8">{t('logbook')}</h3>
          {trips.length === 0 && <p className="text-dim">{t('logbookEmpty')}</p>}
          <ul>
            {trips.map((trip) => (
              <li key={trip.startedAt} className="flex items-baseline gap-4 border-b border-edge py-2.5">
                <span className="w-16 shrink-0 text-dim">{formatDate(trip.startedAt, settings.lang)}</span>
                <span className="min-w-0 flex-1 truncate font-semibold">{trip.destination}</span>
                <span className="shrink-0 font-hud text-lg font-semibold">{distanceText(trip.distance, fmt)}</span>
                <span className="w-20 shrink-0 text-right font-hud text-lg font-semibold">{formatDuration((trip.endedAt - trip.startedAt) / 1000)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-wrap gap-2">
            {trips.length > 0 && <button type="button" className="btn-quiet" onClick={onClearTrips}>{t('clearLogbook')}</button>}
            <button type="button" className="btn-quiet" onClick={onChangeToken}>{t('changeToken')}</button>
          </div>
          <p className="mt-6 text-dim">{t('privacy')}</p>
        </div>
      </div>
    </Dialog>
  );
};

export default SettingsPanel;
