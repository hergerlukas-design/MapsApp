import { AlertTriangle, Briefcase, History, Home, Info, Search, Settings } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWakeLock } from '../hooks/useBrowser.js';
import { loadInterruptedTrip, useEngine } from '../hooks/useEngine.js';
import { usePlaces } from '../hooks/usePlaces.js';
import { PAINTS, useSettings } from '../hooks/useSettings.js';
import { useToasts } from '../hooks/useToasts.js';
import { playTone, speak, stopSpeaking, unlockAudio } from '../lib/audio.js';
import { bearing, distance } from '../lib/geo.js';
import { load, save } from '../lib/storage.js';
import { describePoint, parseCoordinates } from '../services/mapbox.js';
import Banner from './Banner.jsx';
import { Clock, DriveButtons, TripStrip, ViewSwitch } from './Controls.jsx';
import DriveMenu from './DriveMenu.jsx';
import FinishScreen from './FinishScreen.jsx';
import Gauge, { MAP_RADIUS } from './Gauge.jsx';
import MapStage from './MapStage.jsx';
import PlanPanel from './PlanPanel.jsx';
import SearchPanel from './SearchPanel.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import { LimitSign, SpeedDigits } from './Speed.jsx';
import Windshield from './Windshield.jsx';

const MAX_TRIPS = 30;

/** `?to=52.52,13.405&name=Fernsehturm` opens the app with a planned route. */
const destinationFromUrl = () => {
  const params = new URLSearchParams(window.location.search);
  const center = parseCoordinates(params.get('to') ?? '');
  if (!center) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return { id: `link:${center}`, name: params.get('name')?.slice(0, 80) || params.get('to'), address: '', center };
};

const Cockpit = ({ token, onTokenRejected, onChangeToken }) => {
  const { settings, update, t } = useSettings();
  const [engine, state] = useEngine(token, settings);
  const places = usePlaces();
  const [toasts, toast] = useToasts();
  const [panel, setPanel] = useState(null); // search | settings | menu | windshield
  const [intent, setIntent] = useState(null); // which shortcut the search should fill
  const [trips, setTrips] = useState(() => load('trips', []));
  const [interrupted, setInterrupted] = useState(loadInterruptedTrip);
  const [mapProblem, setMapProblem] = useState(null);
  const [following, setFollowing] = useState(true);

  const map = useRef(null);
  const root = useRef(null);
  const focus = useRef(null);
  const ring = useRef(null);
  const north = useRef(null);
  const target = useRef(null);

  const { phase, fix, progress, stops, gps, overspeed, simulating, estimated, offRoute } = state;
  // Choosing between routes needs an overview, whatever view was used before
  const view = phase === 'planning' ? 'map' : settings.view;
  const driving = phase === 'driving';
  const limit = driving && !offRoute ? progress?.limit : null;

  // An old reading is worse than none
  const speed = fix && (gps !== 'lost' || estimated) ? fix.speed : null;

  useWakeLock(driving);

  // ---------- Engine events ----------
  const { voice, alert } = settings;
  useEffect(() => engine.onEvent((event) => {
    if (event.type === 'voice' && voice) speak(event.text, event.lang);
    if (event.type === 'overspeed' && alert) playTone('overspeed');
    if (event.type === 'toast') toast(t(event.key, event.params), event.kind);
    if (event.type === 'stopReached') {
      toast(t('stopReached', { name: event.stop.name }));
      if (voice) playTone('stopReached');
    }
    if (event.type === 'arrived') {
      if (voice) playTone('arrived');
      setPanel(null);
      if (!event.simulating) {
        setTrips((list) => {
          const next = [event.trip, ...list].slice(0, MAX_TRIPS);
          save('trips', next);
          return next;
        });
      }
    }
  }), [engine, voice, alert, t, toast]);
  useEffect(() => { if (!voice) stopSpeaking(); }, [voice]);
  useEffect(() => {
    const place = destinationFromUrl();
    if (place) engine.plan([place]);
  }, [engine]);

  // ---------- Geometry shared with the map ----------
  const placeCar = useCallback(() => {
    const area = focus.current?.getBoundingClientRect();
    if (!area) return;
    const size = Math.min(area.width, area.height, 720);
    const x = area.left + area.width / 2;
    const y = area.top + area.height / 2;
    const { style } = document.documentElement;
    style.setProperty('--ring-x', `${x}px`);
    style.setProperty('--ring-y', `${y}px`);
    style.setProperty('--credits-bottom', `${window.innerHeight - area.bottom + 4}px`);
    // Beside the dial there is no room on the right: that corner belongs to the limit sign
    const left = view === 'cockpit' && area.left > 200;
    style.setProperty('--credits-left', left ? `${area.left + 4}px` : 'auto');
    style.setProperty('--credits-right', left ? 'auto' : `${window.innerWidth - area.right + 4}px`);
    style.setProperty('--iris', `${size * MAP_RADIUS}px`);
    map.current?.setAnchor(view === 'cockpit' ? { x, y: y + size * 0.12 } : { x, y: area.top + area.height * 0.68 });
    map.current?.fitRoutes();
  }, [view]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(placeCar);
    observer.observe(focus.current);
    placeCar();
    return () => observer.disconnect();
  }, [placeCar]);

  const overviewPadding = () => {
    const r = focus.current.getBoundingClientRect();
    return { top: r.top + 36, left: r.left + 36, right: window.innerWidth - r.right + 36, bottom: window.innerHeight - r.bottom + 60 };
  };

  // Runs for every drawn frame, so it goes straight to the DOM instead of through React.
  const next = stops[0];
  const moveBlips = ({ position, bearing: heading }) => {
    if (north.current) north.current.style.transform = `rotate(${-heading}deg)`;
    const letter = north.current?.firstElementChild;
    if (letter) letter.style.rotate = `${heading}deg`;
    if (target.current && next) {
      target.current.style.transform = `rotate(${bearing(position, next.center) - heading}deg)`;
      target.current.style.opacity = distance(position, next.center) > 140 ? 1 : 0;
    }
  };

  // ---------- Actions ----------
  const go = (place) => {
    places.remember(place);
    setPanel(null);
    engine.setDestination(place);
  };
  const addStop = (place) => {
    places.remember(place);
    setPanel(null);
    engine.addStop(place);
  };
  const pick = async (center) => {
    const place = await describePoint(token, center, { near: fix && [fix.lng, fix.lat], lang: settings.lang });
    if (engine.getState().phase === 'driving') engine.addStop(place);
    else engine.setDestination(place);
  };
  const start = (simulate) => {
    unlockAudio();
    engine.start({ simulate });
    setInterrupted(null);
  };
  const discardInterrupted = () => {
    save('activeTrip', null);
    setInterrupted(null);
  };
  const cancel = () => {
    stopSpeaking();
    save('activeTrip', null);
    engine.cancel();
  };
  const openSearch = (slot = null) => {
    setIntent(slot);
    setPanel('search');
  };

  const mapFailure = useCallback((reason) => {
    if (reason === 'token') onTokenRejected();
    else setMapProblem(reason);
  }, [onTokenRejected]);

  const near = fix ? [fix.lng, fix.lat] : null;
  const routeAhead = () => {
    const route = state.routes[state.selected];
    if (!route || !stops.length) return null;
    return route.coords.filter((_, i) => route.cum[i] >= (driving ? (progress?.along ?? 0) : 0));
  };

  const notice = mapProblem ? t(mapProblem) : gps !== 'active' && !simulating && phase !== 'planning' ? t(`gps.${gps}`) : null;
  const badge = simulating ? t('simulating') : estimated ? t('estimated') : null;
  const quick = [
    { key: 'home', icon: Home, label: t(places.home ? 'home' : 'setHome'), run: () => (places.home ? go(places.home) : openSearch('home')) },
    { key: 'work', icon: Briefcase, label: t(places.work ? 'work' : 'setWork'), run: () => (places.work ? go(places.work) : openSearch('work')) },
    ...places.recents.filter((r) => r.id !== places.home?.id && r.id !== places.work?.id).slice(0, 3)
      .map((r) => ({ key: r.id, icon: History, label: r.name, run: () => go(r) })),
  ];

  return (
    <main ref={root}>
      <MapStage
        ref={map}
        token={token}
        view={view}
        paint={PAINTS[settings.paint]}
        state={state}
        initialCenter={near ?? load('lastPosition', [13.405, 52.52])}
        onFailure={mapFailure}
        onReady={placeCar}
        onFrame={moveBlips}
        onPick={pick}
        onFollowing={setFollowing}
        onSelectRoute={(i) => engine.selectRoute(i)}
        getOverviewPadding={overviewPadding}
      />

      <div className="hud" data-view={view} data-phase={phase}>
        <header className="hud-top space-y-2">
          {phase === 'idle' && (
            <>
              <div className="flex gap-2">
                <button type="button" onClick={() => openSearch()} className="flex h-14 flex-1 items-center gap-3 rounded-full border border-edge bg-panel/95 px-5 text-left text-xl font-semibold transition-colors hover:border-paint">
                  <Search size={24} className="text-paint" aria-hidden="true" />{t('whereTo')}
                </button>
                <button type="button" className="btn-icon !h-14 !w-14" aria-label={t('settings')} title={t('settings')} onClick={() => setPanel('settings')}><Settings size={24} aria-hidden="true" /></button>
              </div>
              <div className="no-bar -mx-3 flex gap-2 overflow-x-auto px-3 side:flex-wrap">
                {quick.map(({ key, icon: Icon, label, run }) => (
                  <button key={key} type="button" className="chip max-w-[14rem]" onClick={run}><Icon size={18} className="shrink-0 text-paint" aria-hidden="true" /><span className="truncate">{label}</span></button>
                ))}
              </div>
              {interrupted && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-panel/95 p-3">
                  <p className="min-w-[12rem] flex-1 text-lg">{t('resume', { name: interrupted.stops.at(-1).name })}</p>
                  <button type="button" className="btn-quiet" onClick={discardInterrupted}>{t('dismiss')}</button>
                  <button type="button" className="btn bg-paint text-ground" onClick={() => { engine.plan(interrupted.stops); setInterrupted(null); }}>{t('resumeYes')}</button>
                </div>
              )}
            </>
          )}
          {driving && progress && <Banner progress={progress} offRoute={offRoute} />}
          {badge && <p role="status" className="mx-auto w-fit rounded-full bg-stop px-3 py-0.5 font-semibold text-ground">{badge}</p>}
          {notice && (
            <p role="status" className={`flex items-center gap-2 rounded-xl bg-panel/95 px-4 py-2.5 ${['denied', 'unavailable', 'lost'].includes(gps) || mapProblem ? 'text-alert' : 'text-stop'}`}>
              <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />{notice}
            </p>
          )}
          <div aria-live="polite" className="space-y-2 empty:hidden">
            {toasts.map(({ id, message, kind }) => (
              <p key={id} className={`flex items-center gap-2 rounded-xl border bg-panel/95 px-4 py-2.5 font-semibold ${kind === 'error' ? 'border-alert text-alert' : 'border-paint text-ink'}`}>
                {kind === 'error' ? <AlertTriangle size={18} className="shrink-0" aria-hidden="true" /> : <Info size={18} className="shrink-0 text-paint" aria-hidden="true" />}{message}
              </p>
            ))}
          </div>
        </header>

        <div className="hud-focus" ref={focus}>
          <Gauge speed={speed} limit={limit} over={overspeed} open={view !== 'cockpit'} ringRef={ring} northRef={north} targetRef={target} hasTarget={Boolean(next)} />
          {view === 'cockpit' && <Clock className="absolute bottom-1 left-1 text-3xl text-dim side:bottom-auto side:left-auto side:right-1 side:top-1" />}
          {view !== 'cockpit' && phase !== 'planning' && (
            <div className="absolute bottom-0 left-0 flex items-center gap-3 rounded-xl bg-panel/95 py-2 pl-4 pr-3">
              <SpeedDigits speed={speed} over={overspeed} className="text-6xl" />
              <LimitSign limit={limit} over={overspeed} />
            </div>
          )}
        </div>

        <footer className="hud-bottom">
          {phase === 'planning' ? (
            <PlanPanel state={state} engine={engine} onAddStop={() => openSearch()} onStart={start} />
          ) : (
            <div className="space-y-2">
              {driving && progress && (
                <>
                  {progress.street && !offRoute && <p className="mx-auto w-fit max-w-full truncate rounded-full bg-panel/95 px-4 py-1 text-lg font-semibold">{progress.street}</p>}
                  <TripStrip progress={progress} onOpen={() => setPanel('menu')} />
                </>
              )}
              <div className="flex items-center justify-between">
                <ViewSwitch view={settings.view} onChange={(v) => update({ view: v })} following={following} onRecenter={() => map.current?.recenter()} />
                {driving && <DriveButtons onSearch={() => openSearch()} onCancel={cancel} />}
              </div>
            </div>
          )}
        </footer>
      </div>

      {panel === 'search' && (
        <SearchPanel token={token} near={near} places={places} routeAhead={routeAhead} hasDestination={stops.length > 0} intent={intent} onGo={go} onStop={addStop} onStored={(slot, p) => toast(t('placeSaved', { name: slot === 'starred' ? p.name : t(slot) }))} onClose={() => setPanel(null)} />
      )}
      {panel === 'menu' && driving && progress && (
        <DriveMenu state={state} engine={engine} onClose={() => setPanel(null)} onAddStop={() => openSearch()} onSettings={() => setPanel('settings')} onWindshield={() => setPanel('windshield')} onToast={toast} />
      )}
      {panel === 'settings' && (
        <SettingsPanel trips={trips} onClearTrips={() => { save('trips', []); setTrips([]); }} onChangeToken={onChangeToken} onClose={() => setPanel(null)} />
      )}
      {panel === 'windshield' && <Windshield state={state} speed={speed} onClose={() => setPanel(null)} />}
      {phase === 'arrived' && <FinishScreen trip={state.trip} onClose={() => engine.cancel()} />}
    </main>
  );
};

export default Cockpit;
