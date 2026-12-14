import { blocksForDate, dayPlanId, plansByDate, swapInPlan, upcomingBlocks } from 'data/model';

// Mon 14 Dec 2026. Gym 08:00–09:00, Read 21:00–22:00, Lunch 13:00 with no end (runs to Read).
const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:00', end: '09:00', days: [1, 2], category: 'gym' };
const lunch = { id: 'l', key: 'lunch', title: 'Lunch', start: '13:00', days: [1, 2], category: 'meal' };
const read = { id: 'r', key: 'read', title: 'Read', start: '21:00', end: '22:00', days: [1, 2], category: 'learning' };
const v = { id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks: [gym, lunch, read] };
const mon = new Date(2026, 11, 14, 7, 0);
const tue = new Date(2026, 11, 15, 7, 0);
const titles = (list) => list.map((b) => `${b.title} ${b.range}`);

describe('one-day swaps (RT-54)', () => {
  it('swapping two blocks trades their times on that date only, keeping each block key', () => {
    const plan = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'gym', 'read');
    expect(plan).toMatchObject({ id: dayPlanId('2026-12-14'), date: '2026-12-14', deleted: false });
    expect(plan.id).toBe('day_2026-12-14');
    const day = blocksForDate(v, mon, plan);
    expect(titles(day)).toEqual(['Read 8:00 AM–9:00 AM', 'Lunch 1:00 PM–9:00 PM', 'Gym 9:00 PM–10:00 PM']);
    expect(day.map((b) => b.key)).toEqual(['read', 'lunch', 'gym']);
    expect(titles(blocksForDate(v, tue, plan))).toEqual(titles(blocksForDate(v, tue))); // other days unchanged
    expect(v.blocks[0].start).toBe('08:00'); // the timetable itself is untouched
  });

  it('a block with no end takes the length it had that day', () => {
    const plan = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'lunch', 'gym');
    expect(titles(blocksForDate(v, mon, plan))).toEqual(['Lunch 8:00 AM–9:00 AM', 'Gym 1:00 PM–9:00 PM', 'Read 9:00 PM–10:00 PM']);
  });

  it('a second swap builds on the first, and swapping back restores the times', () => {
    const one = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'gym', 'read');
    const two = swapInPlan(one, blocksForDate(v, mon, one), '2026-12-14', 'gym', 'lunch');
    expect(titles(blocksForDate(v, mon, two))).toEqual(['Read 8:00 AM–9:00 AM', 'Gym 1:00 PM–9:00 PM', 'Lunch 9:00 PM–10:00 PM']);
    const back = swapInPlan(one, blocksForDate(v, mon, one), '2026-12-14', 'read', 'gym');
    expect(titles(blocksForDate(v, mon, back))).toEqual(titles(blocksForDate(v, mon)));
  });

  it('ignores a deleted plan or one for another date', () => {
    const plan = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'gym', 'read');
    expect(titles(blocksForDate(v, mon, { ...plan, deleted: true }))).toEqual(titles(blocksForDate(v, mon)));
    expect(titles(blocksForDate(v, mon, { ...plan, date: '2026-12-15' }))).toEqual(titles(blocksForDate(v, mon)));
    expect(plansByDate([plan, { ...plan, date: '2026-12-15', deleted: true }])).toEqual(new Map([['2026-12-14', plan]]));
  });

  it('Up next follows the day plans', () => {
    const plan = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'gym', 'read');
    const next = upcomingBlocks(v, mon, 1, plansByDate([plan]));
    expect(next[0].title).toBe('Read');
    expect(upcomingBlocks(v, mon, 1)[0].title).toBe('Gym');
  });

  it('Up next uses tomorrow’s own plan once today runs out', () => {
    const late = new Date(2026, 11, 14, 22, 30);
    const tuePlan = swapInPlan(null, blocksForDate(v, tue), '2026-12-15', 'gym', 'read');
    const monPlan = swapInPlan(null, blocksForDate(v, mon), '2026-12-14', 'gym', 'lunch');
    const next = upcomingBlocks(v, late, 1, plansByDate([tuePlan, monPlan]));
    expect(next[0]).toMatchObject({ title: 'Read', tomorrow: true });
  });
});

describe('weekOrder (RT-57)', () => {
  const { weekOrder, DEFAULT_WEEK_START } = require('data/model');
  it('starts on Monday by default and on any chosen day', () => {
    expect(DEFAULT_WEEK_START).toBe(1);
    expect(weekOrder().map((w) => w.short)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(weekOrder(0).map((w) => w.short)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    expect(weekOrder(6).map((w) => w.day)).toEqual([6, 0, 1, 2, 3, 4, 5]);
  });
});
