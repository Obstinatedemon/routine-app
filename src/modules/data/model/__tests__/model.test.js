import { dateKey, monthKey } from 'data/model';

describe('dateKey', () => {
  it('uses the local calendar date, not UTC', () => {
    // 1:00 AM local time: toISOString() would give the previous day in IST.
    const d = new Date(2026, 11, 14, 1, 0);
    expect(dateKey(d)).toBe('2026-12-14');
  });

  it('pads month and day', () => {
    expect(dateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(monthKey(new Date(2026, 0, 5))).toBe('2026-01');
  });
});
