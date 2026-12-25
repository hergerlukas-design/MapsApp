import { useSettings } from '../hooks/useSettings.js';
import { speedUnit, toDisplaySpeed } from '../lib/format.js';

export const LimitSign = ({ limit, over }) => {
  const { t, settings } = useSettings();
  if (limit === null || limit === undefined) return null;
  const open = limit === Infinity;
  const value = open ? '' : Math.round(toDisplaySpeed(limit, settings.units));
  return (
    <div className="sign shrink-0" role="img" aria-label={open ? t('unlimited') : t('limit', { n: value })} data-open={open} data-over={over} data-us={settings.units === 'imperial' && !open}>
      {value}
    </div>
  );
};

/** @param speed m/s, or null when it is unknown */
export const SpeedDigits = ({ speed, over, className = '' }) => {
  const { t, settings } = useSettings();
  const value = speed === null ? '–' : Math.round(toDisplaySpeed(speed * 3.6, settings.units));
  return (
    <div className={`flex items-baseline gap-2 ${className}`} role="img" aria-label={`${t('kmh')}: ${value} ${speedUnit(settings.units)}`}>
      <span className={`figures ${over ? 'text-alert' : 'text-ink'}`} style={{ fontSize: '1em' }}>{value}</span>
      <span className="font-hud text-[0.28em] font-semibold text-dim">{speedUnit(settings.units)}</span>
    </div>
  );
};
