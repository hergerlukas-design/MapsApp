import { useEffect, useImperativeHandle, useRef, useState } from 'react';

const IRIS_MS = 700;

/**
 * Bridges React and the MapController. The map library is by far the largest part of the app,
 * so it is loaded on its own while the instruments are already on screen.
 */
const MapStage = ({ ref, token, view, paint, state, onFailure, ...callbacks }) => {
  const stage = useRef(null);
  const container = useRef(null);
  const openness = useRef(null);
  const latest = useRef(callbacks);
  const [map, setMap] = useState(null);
  const { fix, progress, routes, selected, phase, stops, snapped } = state;
  const initialCenter = useRef(null);

  useEffect(() => { latest.current = callbacks; });
  useEffect(() => { initialCenter.current ??= callbacks.initialCenter; });

  useEffect(() => {
    let controller = null;
    let gone = false;
    import('../map/MapController.js').then(({ MapController, isMapSupported }) => {
      if (gone) return;
      if (!isMapSupported()) {
        onFailure('mapUnsupported');
        return;
      }
      const call = (name) => (...args) => latest.current[name]?.(...args);
      controller = new MapController(container.current, {
        token,
        paint: '#00f2ff',
        center: initialCenter.current,
        callbacks: {
          onError: () => onFailure('token'),
          onFrame: call('onFrame'),
          onPick: call('onPick'),
          onFollowing: call('onFollowing'),
          onSelectRoute: call('onSelectRoute'),
          getOverviewPadding: call('getOverviewPadding'),
        },
      });
      setMap(controller);
    }).catch((error) => {
      console.error('Map could not be started', error);
      if (!gone) onFailure('mapFailed');
    });
    return () => {
      gone = true;
      controller?.destroy();
      setMap(null);
    };
  }, [token, onFailure]);

  useImperativeHandle(ref, () => ({
    recenter: () => map?.recenter(),
    setAnchor: (anchor) => map?.setAnchor(anchor),
    fitRoutes: () => map?.fitRoutes(),
  }), [map]);

  // The layout was measured long before the map finished loading
  useEffect(() => { if (map) latest.current.onReady(); }, [map]);

  // The iris between the round minimap and the full map. Cubic, because the last bit of
  // radius is far outside the screen and would otherwise look like a delay.
  const target = view === 'cockpit' ? 0 : 1;
  useEffect(() => {
    const show = (t) => stage.current.style.setProperty('--open', t ** 3);
    const from = openness.current ?? target;
    if (from === target || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      openness.current = target;
      show(target);
      return undefined;
    }
    let frame = 0;
    let started = null;
    const step = (now) => {
      started ??= now;
      const t = Math.min(1, (now - started) / IRIS_MS);
      const eased = 1 - (1 - t) ** 3;
      openness.current = from + (target - from) * eased;
      show(openness.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);

  const guided = phase === 'driving' || phase === 'arrived';
  useEffect(() => map?.setPaint(paint), [map, paint]);
  useEffect(() => map?.setRoutes(routes, selected, guided), [map, routes, selected, guided]);
  useEffect(() => map?.setStops(stops), [map, stops]);
  useEffect(() => map?.setFix(fix, progress, guided && snapped && progress !== null), [map, fix, progress, guided, snapped]);
  // After the fix, so that a switched view already knows where the car is
  useEffect(() => map?.setView(view), [map, view]);

  return (
    <div ref={stage} className="stage">
      <div ref={container} className="h-full w-full" />
    </div>
  );
};

export default MapStage;
