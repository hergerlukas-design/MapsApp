import { FlipVertical2, Plus, Settings, Share2, X } from 'lucide-react';
import { useSettings } from '../hooks/useSettings.js';
import { distanceText, formatClock } from '../lib/format.js';
import Dialog from './Dialog.jsx';

/** Details and extras for the running drive. */
const DriveMenu = ({ state, engine, onClose, onAddStop, onSettings, onWindshield, onToast }) => {
  const { t, fmt } = useSettings();
  const { stops, trip, progress } = state;
  const target = stops.at(-1);

  const share = async () => {
    const time = formatClock(Date.now() + progress.remainingTime * 1000, fmt.lang);
    const text = t('etaText', { time, name: target.name });
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        onToast(t('copied'));
      }
    } catch {
      // The person closed the share sheet
    }
  };

  const actions = [
    [Plus, t('addStop'), onAddStop],
    [Share2, t('shareEta'), share],
    [FlipVertical2, t('windshield'), onWindshield],
    [Settings, t('settings'), onSettings],
  ];

  return (
    <Dialog label={t('driveMenu')} onClose={onClose}>
      <div className="scroll mx-auto flex h-full max-w-2xl flex-col px-4 py-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between">
          <h2 className="font-hud text-3xl font-extrabold italic">{t('driveMenu')}</h2>
          <button type="button" className="btn-quiet" onClick={onClose}>{t('close')}</button>
        </div>
        <p className="mt-1 text-dim">{t('finishDistance')}: {distanceText(trip.distance, fmt)}</p>

        <ol className="mt-5">
          {stops.map((s, i) => (
            <li key={`${s.id}-${i}`} className="flex items-center gap-3 border-b border-edge py-3">
              <span className={`pin shrink-0 ${i === stops.length - 1 ? 'pin-finish' : 'pin-stop'}`} aria-hidden="true">{i === stops.length - 1 ? '' : i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-lg font-semibold">{s.name}</span>
                <span className="block truncate text-dim">{s.address}</span>
              </span>
              {i < stops.length - 1 && <button type="button" className="grid h-11 w-11 place-items-center text-dim hover:text-alert" aria-label={t('removeStop', { name: s.name })} onClick={() => engine.removeStop(i)}><X size={20} aria-hidden="true" /></button>}
            </li>
          ))}
        </ol>

        <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {actions.map(([Icon, label, run]) => (
            <button key={label} type="button" className="btn-quiet min-h-14 justify-start text-lg" onClick={run}><Icon size={22} className="text-paint" aria-hidden="true" />{label}</button>
          ))}
        </div>
      </div>
    </Dialog>
  );
};

export default DriveMenu;
