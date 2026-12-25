import { useEffect, useState } from 'react';
import { useSettings } from '../hooks/useSettings.js';
import { distanceText } from '../lib/format.js';
import Dialog from './Dialog.jsx';
import ManeuverIcon from './ManeuverIcon.jsx';
import { LimitSign, SpeedDigits } from './Speed.jsx';

/** Mirrored, pure black display that reads correctly as a reflection in the windscreen. */
const Windshield = ({ state, speed, onClose }) => {
  const { t, fmt } = useSettings();
  const { progress, overspeed, offRoute } = state;
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setHint(false), 6000);
    return () => clearTimeout(id);
  }, []);
  const maneuver = progress?.maneuver;
  return (
    <Dialog label={t('windshield')} onClose={onClose} className="!bg-black">
      <button type="button" onClick={onClose} aria-label={t('close')} className="relative flex h-full w-full flex-col items-center justify-center gap-8 bg-black outline-offset-[-4px] landscape:flex-row landscape:gap-16">
        <span className="flex flex-col items-center justify-center gap-8 landscape:flex-row landscape:gap-16" style={{ transform: 'scaleX(-1)' }}>
          {maneuver && !offRoute && (
            <span className="flex flex-col items-center text-paint">
              <ManeuverIcon type={maneuver.type} modifier={maneuver.modifier} exit={maneuver.exit} drivingSide={progress.drivingSide} className="h-44 w-44" />
              <span className="figures text-6xl">{distanceText(progress.toManeuver, fmt)}</span>
            </span>
          )}
          <span className="flex items-center gap-6">
            <SpeedDigits speed={speed} over={overspeed} className="text-[9rem]" />
            {progress && <LimitSign limit={progress.limit} over={overspeed} />}
          </span>
        </span>
        {hint && <span className="absolute inset-x-6 bottom-8 text-center text-lg text-dim">{t('windshieldHint')}</span>}
      </button>
    </Dialog>
  );
};

export default Windshield;
