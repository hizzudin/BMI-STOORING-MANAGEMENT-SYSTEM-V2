import { describe, expect, it } from 'vitest';
import { addWibDays, wibDayStart } from './wib.js';

describe('NFR-14 the bounds of a WIB day', () => {
  it('starts at 17:00 UTC of the day before', () => {
    expect(wibDayStart('2026-12-01').toISOString()).toBe('2026-11-30T17:00:00.000Z');
  });

  it('counts calendar days over a month, a year and a leap day', () => {
    expect(addWibDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addWibDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addWibDays('2026-12-01', -6)).toBe('2026-11-25');
  });
});
