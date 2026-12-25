const ANGLES = {
  straight: 0, 'slight right': 42, right: 90, 'sharp right': 138, 'slight left': -42, left: -90, 'sharp left': -138,
};

const Arrow = ({ angle, faint }) => {
  const rad = (angle * Math.PI) / 180;
  // Start off-centre so that the finished arrow, not its stem, sits in the middle
  const x = 24 - Math.sin(rad) * 11;
  const pivot = Math.abs(angle) > 100 ? 14 : angle === 0 ? 24 : Math.abs(angle) < 60 ? 28 : 20;
  const len = Math.abs(angle) > 60 ? 16 : 11;
  const tip = [x + Math.sin(rad) * len, pivot - Math.cos(rad) * len];
  const along = [Math.sin(rad), -Math.cos(rad)];
  const across = [-along[1], along[0]];
  const p = (a, b) => `${tip[0] + along[0] * a + across[0] * b} ${tip[1] + along[1] * a + across[1] * b}`;
  return (
    <g opacity={faint ? 0.35 : 1}>
      <path d={`M${x} 45V${pivot}L${tip[0]} ${tip[1]}`} fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinejoin="round" />
      <path d={`M${p(9.5, 0)}L${p(-1.5, 9.5)}L${p(-1.5, -9.5)}Z`} fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </g>
  );
};

const UTurn = ({ right }) => (
  <g transform={right ? 'matrix(-1 0 0 1 48 0)' : undefined}>
    <path d="M34 44V19a10 10 0 0 0-20 0v11" fill="none" stroke="currentColor" strokeWidth="6.5" />
    <path d="M14 41 4.5 29h19z" fill="currentColor" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
  </g>
);

const Roundabout = ({ degrees, exit, leftHand }) => {
  // 180 means straight on; the exit is measured in driving direction from where we enter
  const angle = ((leftHand ? degrees : -degrees) + 180) % 360;
  const rad = (angle * Math.PI) / 180;
  const at = (r) => [24 + Math.sin(rad) * r, 23 - Math.cos(rad) * r];
  const [tip, base] = [at(21), at(11)];
  const side = [Math.cos(rad), Math.sin(rad)];
  const head = at(14);
  return (
    <>
      <circle cx="24" cy="23" r="10" fill="none" stroke="currentColor" strokeWidth="5" opacity=".4" />
      <path d="M24 46V33" stroke="currentColor" strokeWidth="6" />
      <path d={`M${base}L${head}`} stroke="currentColor" strokeWidth="6" />
      <path d={`M${tip}L${head[0] + side[0] * 8} ${head[1] + side[1] * 8}L${head[0] - side[0] * 8} ${head[1] - side[1] * 8}Z`} fill="currentColor" />
      {exit ? <text x="24" y="28" textAnchor="middle" fontSize="14" fontWeight="800" fill="currentColor">{exit}</text> : null}
    </>
  );
};

const Finish = () => (
  <>
    <path d="M11 45V5" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    <path d="M14 7h28v22H14z" fill="none" stroke="currentColor" strokeWidth="2.5" />
    {[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => ((r + c) % 2 ? null : <path key={`${r}${c}`} d={`M${14 + c * 7} ${7 + r * 7.33}h7v7.33h-7z`} fill="currentColor" />)))}
  </>
);

const ROUND = ['roundabout', 'rotary', 'roundabout turn', 'exit roundabout', 'exit rotary'];

/** Draws the arrow for a Mapbox manoeuvre. Decorative: the instruction text carries the meaning. */
const ManeuverIcon = ({ type, modifier = 'straight', degrees, exit, drivingSide = 'right', className = '' }) => {
  let shape;
  if (type === 'arrive') shape = <Finish />;
  else if (ROUND.includes(type)) shape = <Roundabout degrees={degrees ?? 180 - (ANGLES[modifier] ?? 0) * (drivingSide === 'left' ? -1 : 1)} exit={exit} leftHand={drivingSide === 'left'} />;
  else if (modifier === 'uturn') shape = <UTurn right={drivingSide === 'left'} />;
  else {
    const angle = ANGLES[modifier] ?? 0;
    const fork = type === 'fork' || type === 'off ramp';
    shape = (
      <>
        {fork && angle !== 0 && <Arrow angle={type === 'fork' ? -angle : 0} faint />}
        <Arrow angle={angle} />
      </>
    );
  }
  return <svg viewBox="0 0 48 48" className={className} aria-hidden="true">{shape}</svg>;
};

/** One lane with all directions it allows; the recommended one is lit. */
export const LaneIcon = ({ directions, active, activeDirection }) => (
  <svg viewBox="4 4 40 42" className={`h-9 w-9 ${active ? 'text-paint' : 'text-dim/60'}`} aria-hidden="true">
    {directions.filter((d) => !active || d !== activeDirection).map((d) => (
      d === 'uturn' ? <UTurn key={d} /> : <Arrow key={d} angle={ANGLES[d] ?? 0} faint={active && directions.length > 1} />
    ))}
    {active && directions.includes(activeDirection) && (activeDirection === 'uturn' ? <UTurn /> : <Arrow angle={ANGLES[activeDirection] ?? 0} />)}
  </svg>
);

export default ManeuverIcon;
