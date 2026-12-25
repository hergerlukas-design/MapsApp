/** Display formatting. Inputs are SI units (metres, seconds, m/s) unless stated otherwise. */
const M_PER_MILE = 1609.344;
const FT_PER_M = 3.28084;
const locale = (lang) => (lang === 'de' ? 'de-DE' : 'en-GB');

const num = (value, lang, digits = 0) =>
  value.toLocaleString(locale(lang), { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** @returns {{value: string, unit: string}} */
export const formatDistance = (metres, { units = 'metric', lang = 'de' } = {}) => {
  const m = Math.max(0, metres);
  if (units === 'imperial') {
    const miles = m / M_PER_MILE;
    if (miles < 0.19) return { value: num(Math.round((m * FT_PER_M) / 50) * 50, lang), unit: 'ft' };
    return { value: num(miles, lang, miles < 10 ? 1 : 0), unit: 'mi' };
  }
  if (m < 50) return { value: num(Math.round(m / 5) * 5, lang), unit: 'm' };
  if (m < 300) return { value: num(Math.round(m / 10) * 10, lang), unit: 'm' };
  if (m < 975) return { value: num(Math.round(m / 50) * 50, lang), unit: 'm' };
  const km = m / 1000;
  return { value: num(km, lang, km < 10 ? 1 : 0), unit: 'km' };
};

export const distanceText = (metres, opts) => {
  const { value, unit } = formatDistance(metres, opts);
  return `${value} ${unit}`;
};

export const toDisplaySpeed = (kmh, units) => (units === 'imperial' ? kmh / 1.609344 : kmh);
export const speedUnit = (units) => (units === 'imperial' ? 'mph' : 'km/h');

export const formatDuration = (seconds) => {
  const min = Math.max(0, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
};

export const formatClock = (date, lang) =>
  new Date(date).toLocaleTimeString(locale(lang), { hour: '2-digit', minute: '2-digit', hour12: false });

export const formatDate = (date, lang) =>
  new Date(date).toLocaleDateString(locale(lang), { day: 'numeric', month: 'short' });
