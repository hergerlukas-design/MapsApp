import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { detectLanguage, translator } from '../lib/i18n.js';
import { load, save } from '../lib/storage.js';

export const PAINTS = { cyan: '#00f2ff', lime: '#b4ff2b', magenta: '#ff4fd8', orange: '#ff9a3d', violet: '#a99bff' };

const defaults = () => ({
  lang: detectLanguage(),
  units: 'metric',
  view: 'cockpit',
  paint: 'cyan',
  voice: true,
  alert: true,
  tolerance: 5,
  avoid: [],
});

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

export const SettingsContext = createContext(null);

/** @returns {{settings, update, t, fmt}} `fmt` holds the options the format helpers expect. */
export const useSettings = () => useContext(SettingsContext);

export const useSettingsState = () => {
  const [settings, setSettings] = useState(() => {
    const merged = { ...defaults(), ...load('settings', {}) };
    return PAINTS[merged.paint] ? merged : { ...merged, paint: 'cyan' };
  });
  const update = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);

  useEffect(() => save('settings', settings), [settings]);
  useEffect(() => {
    document.documentElement.lang = settings.lang;
    document.documentElement.style.setProperty('--paint', hexToRgb(PAINTS[settings.paint]));
  }, [settings.lang, settings.paint]);

  return useMemo(
    () => ({ settings, update, t: translator(settings.lang), fmt: { lang: settings.lang, units: settings.units } }),
    [settings, update],
  );
};
