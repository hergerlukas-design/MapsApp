import { useMemo } from 'react';
import { useSettings } from '../hooks/useSettings.js';
import { arc, dialPosition, polar, SWEEP, ticksFor } from '../lib/gauge.js';
import { LimitSign, SpeedDigits } from './Speed.jsx';

const R = 188;
const LENGTH = (SWEEP / 360) * 2 * Math.PI * R;
/** Radius of the round map window as a fraction of the gauge's width. */
export const MAP_RADIUS = 0.37;

const Dial = ({ units }) => {
  const ticks = useMemo(() => ticksFor(units), [units]);
  return ticks.map(({ label, major, position }) => {
    const [x1, y1] = polar(position, major ? 176 : 178);
    const [x2, y2] = polar(position, 182);
    const [tx, ty] = polar(position, 166);
    return (
      <g key={label}>
        {!major && <path d={`M${x1} ${y1}L${x2} ${y2}`} stroke="#506579" strokeWidth="1.5" />}
        {major && <text x={tx} y={ty + 5} textAnchor="middle" fontSize="15" className="fill-dim font-hud font-semibold">{label}</text>}
      </g>
    );
  });
};

/**
 * The signature instrument: a speedometer wrapped around the minimap. The edge of the map
 * shows where north and the next target are, like the objective marker in a racing game.
 */
const Gauge = ({ speed, limit, over, open, ringRef, northRef, targetRef, hasTarget }) => {
  const { settings } = useSettings();
  const position = dialPosition((speed ?? 0) * 3.6);
  const limited = limit !== null && limit !== undefined && limit !== Infinity;
  const limitAt = limited ? dialPosition(limit) : 1;
  const [lx1, ly1] = polar(limitAt, 179);
  const [lx2, ly2] = polar(limitAt, 197);

  return (
    <div className="dial" data-open={open} ref={ringRef} aria-hidden={open}>
      <svg viewBox="0 0 400 400" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
        <circle cx="200" cy="200" r={MAP_RADIUS * 400} fill="none" stroke="rgb(var(--paint))" strokeWidth="3" />
        <path d={arc(0, 1, R)} fill="none" stroke="#1a2633" strokeWidth="9" />
        {limited && <path d={arc(limitAt, 1, R)} fill="none" stroke="#ff4757" strokeOpacity=".32" strokeWidth="9" />}
        <path
          d={arc(0, 1, R)}
          className="gauge-value"
          fill="none"
          stroke={over ? '#ff4757' : 'rgb(var(--paint))'}
          strokeWidth="9"
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - position)}
          style={{ filter: `drop-shadow(0 0 7px ${over ? 'rgb(255 71 87 / .7)' : 'rgb(var(--paint) / .6)'})` }}
        />
        {limited && <path d={`M${lx1} ${ly1}L${lx2} ${ly2}`} stroke="#ff4757" strokeWidth="4" />}
        <Dial units={settings.units} />
      </svg>

      <div className="blip" ref={northRef} aria-hidden="true">
        <span className="grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ground font-hud text-base font-semibold leading-none text-ink ring-2 ring-paint">N</span>
      </div>
      <div className="blip" ref={targetRef} style={{ visibility: hasTarget ? undefined : 'hidden' }} aria-hidden="true">
        <svg viewBox="0 0 24 24" className="h-7 w-7 -translate-x-1/2 -translate-y-1/2"><path d="M12 1 23 12 12 23 1 12z" fill="#ffc83d" stroke="#05080c" strokeWidth="3" /></svg>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-center" style={{ height: '27%' }}>
        <SpeedDigits speed={speed} over={over} className="gauge-digits" />
      </div>
      <div className="absolute bottom-0 right-0"><LimitSign limit={limit} over={over} /></div>
    </div>
  );
};

export default Gauge;
