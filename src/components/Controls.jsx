import { ChevronUp, Gauge as GaugeIcon, Locate, Map as MapIcon, Navigation, Search, Volume2, VolumeX, X } from 'lucide-react';
import { useNow } from '../hooks/useBrowser.js';
import { useSettings } from '../hooks/useSettings.js';
import { formatClock, formatDistance, formatDuration } from '../lib/format.js';

const VIEWS = [['cockpit', GaugeIcon], ['chase', Navigation], ['map', MapIcon]];

export const ViewSwitch = ({ view, onChange, following, onRecenter }) => {
  const { t } = useSettings();
  return (
    <div className="flex items-center gap-2">
      <div role="radiogroup" aria-label={t('views')} className="flex rounded-full border border-edge bg-panel/90 p-1">
        {VIEWS.map(([id, Icon]) => (
          <button key={id} type="button" role="radio" aria-checked={view === id} aria-label={t(`view.${id}`)} title={t(`view.${id}`)} onClick={() => onChange(id)} className={`grid h-11 w-11 place-items-center rounded-full transition-colors ${view === id ? 'bg-paint text-ground' : 'text-ink hover:text-paint'}`}>
            <Icon size={22} aria-hidden="true" />
          </button>
        ))}
      </div>
      {view === 'map' && !following && (
        <button type="button" className="btn-icon" aria-label={t('recenter')} title={t('recenter')} onClick={onRecenter}><Locate size={22} aria-hidden="true" /></button>
      )}
    </div>
  );
};

/** Arrival time, time left, distance left. Tapping it opens everything else about the drive. */
export const TripStrip = ({ progress, onOpen }) => {
  const { t, fmt } = useSettings();
  const now = useNow(5000);
  const { value, unit } = formatDistance(progress.remaining, fmt);
  return (
    <button type="button" onClick={onOpen} aria-haspopup="dialog" className="flex w-full items-center justify-between gap-3 rounded-xl bg-panel/95 px-4 py-2.5 text-left transition-colors hover:bg-raised">
      <span className="flex items-baseline gap-2">
        <span className="figures text-4xl text-paint">{formatClock(now + progress.remainingTime * 1000, fmt.lang)}</span>
        <span className="text-dim">{t('arrival')}</span>
      </span>
      <span className="figures text-2xl">{formatDuration(progress.remainingTime)}</span>
      <span className="figures text-2xl">{value} <span className="text-lg text-dim">{unit}</span></span>
      <ChevronUp size={22} className="shrink-0 text-dim" aria-hidden="true" />
    </button>
  );
};

export const DriveButtons = ({ onSearch, onCancel }) => {
  const { t, settings, update } = useSettings();
  return (
    <div className="flex gap-2">
      <button type="button" className="btn-icon" aria-label={t('searchAlong')} title={t('searchAlong')} onClick={onSearch}><Search size={22} aria-hidden="true" /></button>
      <button type="button" className="btn-icon" aria-label={t(settings.voice ? 'mute' : 'unmute')} title={t(settings.voice ? 'mute' : 'unmute')} onClick={() => update({ voice: !settings.voice })}>
        {settings.voice ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} className="text-dim" aria-hidden="true" />}
      </button>
      <button type="button" className="btn-icon !border-alert !text-alert hover:!bg-alert hover:!text-white" aria-label={t('endRoute')} title={t('endRoute')} onClick={onCancel}><X size={24} aria-hidden="true" /></button>
    </div>
  );
};

export const Clock = ({ className = '' }) => {
  const { settings } = useSettings();
  const now = useNow(1000);
  return <time className={`figures ${className}`}>{formatClock(now, settings.lang)}</time>;
};
