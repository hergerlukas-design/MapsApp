import { useSettings } from '../hooks/useSettings.js';
import { distanceText, formatDuration, speedUnit, toDisplaySpeed } from '../lib/format.js';
import Dialog from './Dialog.jsx';

/** The race result, except that points are awarded for keeping to the speed limit. */
const FinishScreen = ({ trip, onClose }) => {
  const { t, settings, fmt } = useSettings();
  const speed = (kmh) => `${Math.round(toDisplaySpeed(kmh, settings.units))} ${speedUnit(settings.units)}`;
  const clean = trip.limitTime > 5 ? Math.round((trip.cleanTime / trip.limitTime) * 100) : null;
  const stats = [
    [t('finishTime'), formatDuration((trip.endedAt - trip.startedAt) / 1000)],
    [t('finishDistance'), distanceText(trip.distance, fmt)],
    [t('finishAverage'), speed(trip.movingTime ? (trip.distance / trip.movingTime) * 3.6 : 0)],
    [t('finishTop'), speed(trip.topSpeed)],
  ];
  return (
    <Dialog label={t('destination')} onClose={onClose}>
      <div className="scroll flex h-full flex-col">
        <div className="checkers finish-line shrink-0" aria-hidden="true" />
        <div className="m-auto w-full max-w-2xl px-6 py-6">
          <h2 className="font-hud text-6xl font-extrabold italic leading-[0.9] text-paint sm:text-8xl low:text-6xl" lang="en">Destination reached</h2>
          <p className="mt-3 truncate text-xl font-semibold">{trip.destination}</p>

          <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4 low:mt-4 low:grid-cols-4">
            {stats.map(([label, value]) => (
              <div key={label}>
                <dt className="text-dim">{label}</dt>
                <dd className="figures mt-1 text-4xl low:text-3xl">{value}</dd>
              </div>
            ))}
          </dl>

          {clean !== null && (
            <div className="mt-8 low:mt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-lg">{clean === 100 ? t('cleanPerfect') : t('cleanRun')}</span>
                <span className="figures text-4xl text-paint">{clean} %</span>
              </div>
              <div className="mt-2 h-2.5 -skew-x-12 bg-raised" aria-hidden="true"><div className="h-full bg-paint" style={{ width: `${clean}%` }} /></div>
            </div>
          )}
          <button type="button" className="btn-go mt-10 w-full low:mt-5" onClick={onClose}>{t('done')}</button>
        </div>
        <div className="checkers finish-line shrink-0" aria-hidden="true" />
      </div>
    </Dialog>
  );
};

export default FinishScreen;
