import { describe, expect, it } from 'vitest';
import { distanceText, formatDuration, toDisplaySpeed } from '../format.js';

describe('format', () => {
  it.each([
    [3, '5 m'], [47, '45 m'], [234, '230 m'], [612, '600 m'], [980, '1,0 km'], [4321, '4,3 km'], [15700, '16 km'], [-5, '0 m'],
  ])('rounds %d m for drivers', (m, text) => expect(distanceText(m)).toBe(text));

  it('supports imperial units', () => {
    expect(distanceText(100, { units: 'imperial', lang: 'en' })).toBe('350 ft');
    expect(distanceText(5000, { units: 'imperial', lang: 'en' })).toBe('3.1 mi');
    expect(toDisplaySpeed(100, 'imperial')).toBeCloseTo(62.1, 1);
  });

  it('formats durations', () => {
    expect(formatDuration(20)).toBe('0 min');
    expect(formatDuration(59.6 * 60)).toBe('1 h');
    expect(formatDuration(3900)).toBe('1 h 5 min');
  });
});
