import {
  blocksForDay, currentAndNext, dayOf, daySeconds, getDayStart, setDayStart, swapInPlan, todayKey, upcomingBlocks
} from 'data/model';

// Monday's blocks: a late study block at 1 AM belongs to the end of Monday once the day starts at 4 AM.
const blocks = [
  { id: 'w', key: 'wake', title: 'Wake up', start: '06:00', end: '07:00', days: [1, 2], category: 'routine' },
  { id: 'e', key: 'eve', title: 'Evening', start: '22:00', end: '23:30', days: [1, 2], category: 'routine' },
  { id: 's', key: 'study', title: 'Late study', start: '01:00', end: '02:00', days: [1, 2], category: 'learning' },
  { id: 'n', key: 'night', title: 'Night walk', start: '23:30', end: '00:30', days: [1, 2], category: 'routine' }
];
const version = { id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks };
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);

afterEach(() => setDayStart(null));

describe('day start (RT-75)', () => {
  it('is midnight until set, and only takes midnight to 6 AM on the hour', () => {
    expect(getDayStart()).toBe(0);
    setDayStart('04:00');
    expect(getDayStart()).toBe(240);
    setDayStart('13:00');
    expect(getDayStart()).toBe(0);
    setDayStart('06:00');
    expect(getDayStart()).toBe(360);
  });

  it('keeps the small hours on the day before, and noon in gives the same noon', () => {
    expect(todayKey(at(15, 1))).toBe('2026-12-15');
    setDayStart('04:00');
    expect(todayKey(at(15, 1))).toBe('2026-12-14');
    expect(todayKey(at(15, 3, 59))).toBe('2026-12-14');
    expect(todayKey(at(15, 4))).toBe('2026-12-15');
    const noon = dayOf(at(15, 1));
    expect(noon.getHours()).toBe(12);
    expect(dayOf(noon)).toEqual(noon);
    expect(daySeconds(at(15, 1, 30))).toBe((25 * 60 + 30) * 60);
    expect(daySeconds(at(15, 5))).toBe(5 * 3600);
  });

  it('puts a 1 AM block at the end of the day, and lets a block run past midnight', () => {
    setDayStart('04:00');
    const day = blocksForDay(blocks, 1);
    expect(day.map((b) => b.key)).toEqual(['wake', 'eve', 'night', 'study']);
    expect(day.find((b) => b.key === 'study')).toMatchObject({ startMin: 25 * 60, endMin: 26 * 60, range: '1:00 AM–2:00 AM' });
    expect(day.find((b) => b.key === 'night')).toMatchObject({ startMin: 23 * 60 + 30, endMin: 24 * 60 + 30 });
  });

  it('keeps the old order at midnight, and a block past midnight still ends after it starts', () => {
    const day = blocksForDay(blocks, 1);
    expect(day.map((b) => b.key)).toEqual(['study', 'wake', 'eve', 'night']);
    expect(day.find((b) => b.key === 'night')).toMatchObject({ startMin: 23 * 60 + 30, endMin: 24 * 60 + 30, range: '11:30 PM–12:30 AM' });
  });

  it('shows the 1 AM block as running now, still on the day before', () => {
    setDayStart('04:00');
    const now = at(15, 1, 15); // Tuesday 1:15 AM, still Monday
    const day = blocksForDay(blocks, dayOf(now).getDay());
    const { current, next } = currentAndNext(day, now);
    expect(current.key).toBe('study');
    expect(next).toBeNull();
    const up = upcomingBlocks(version, now, 1);
    expect(up[0]).toMatchObject({ key: 'wake', tomorrow: true, secondsUntil: (4 * 60 + 45) * 60 });
  });

  it('calls the time before the first block Sleep, from the day start', () => {
    setDayStart('04:00');
    const now = at(15, 5);
    const { current } = currentAndNext(blocksForDay(blocks, 2), now);
    expect(current).toMatchObject({ key: 'sleep', startMin: 240, range: '4:00 AM–6:00 AM' });
  });

  it('stores swapped late times as clock times', () => {
    setDayStart('04:00');
    const day = blocksForDay(blocks, 1);
    const plan = swapInPlan(null, day, '2026-12-14', 'wake', 'study');
    expect(plan.times).toEqual({ wake: { start: '01:00', end: '02:00' }, study: { start: '06:00', end: '07:00' } });
  });
});
