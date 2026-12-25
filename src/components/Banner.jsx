import { useSettings } from '../hooks/useSettings.js';
import { formatDistance } from '../lib/format.js';
import ManeuverIcon, { LaneIcon } from './ManeuverIcon.jsx';

/** The next manoeuvre: how far, which way, onto which road, in which lane. */
const Banner = ({ progress, offRoute }) => {
  const { t, fmt } = useSettings();
  if (offRoute) {
    return <div className="banner px-5 py-5 font-hud text-2xl font-bold italic" role="status">{t('rerouting')}</div>;
  }
  const { banner, maneuver, toManeuver, then, drivingSide } = progress;
  if (!maneuver) return null;
  const primary = banner?.primary;
  const { value, unit } = formatDistance(toManeuver, fmt);
  const lanes = banner?.sub?.components?.filter((c) => c.type === 'lane') ?? [];
  const exit = maneuver.exit ?? null;
  const text = primary?.text || progress.maneuverStreet || maneuver.instruction;

  return (
    <div className="banner">
      <div className="flex items-center gap-4 px-4 py-3">
        <ManeuverIcon
          type={primary?.type ?? maneuver.type}
          modifier={primary?.modifier ?? maneuver.modifier}
          degrees={primary?.degrees}
          exit={exit}
          drivingSide={drivingSide}
          className="h-16 w-16 shrink-0 text-paint low:h-14 low:w-14"
        />
        <div className="min-w-0 flex-1">
          <div className="figures text-5xl low:text-4xl">
            {value} <span className="text-3xl text-dim">{unit}</span>
          </div>
          <div className="mt-1 line-clamp-2 text-xl font-semibold leading-tight">{text}</div>
          {banner?.secondary?.text && <div className="truncate text-dim">{banner.secondary.text}</div>}
        </div>
      </div>
      {lanes.length > 0 && (
        <div className="flex justify-center gap-1 border-t border-edge px-3 py-1.5" aria-hidden="true">
          {lanes.map((lane, i) => (
            <LaneIcon key={i} directions={lane.directions ?? []} active={lane.active} activeDirection={lane.active_direction ?? primary?.modifier} />
          ))}
        </div>
      )}
      {then && !lanes.length && (
        <div className="flex items-center gap-2 border-t border-edge px-5 py-1.5 text-dim">
          {t('then')}
          <ManeuverIcon type={then.type} modifier={then.modifier} drivingSide={drivingSide} className="h-7 w-7 text-ink" />
        </div>
      )}
    </div>
  );
};

export default Banner;
