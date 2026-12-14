import { addToPlan, blocksForDate, editInPlan, isAddedInPlan, moveInPlan, removeFromPlan } from 'data/model';

const gym = { id: 'g', key: 'gym', title: 'Gym', start: '08:30', end: '10:30', days: [1], category: 'gym' };
const lunch = { id: 'l', key: 'lunch', title: 'Lunch', start: '13:45', end: '14:15', days: [1], category: 'meal' };
const version = { id: 'v', updatedAt: 1, deleted: false, effectiveFrom: '2026-01-01', dayDetails: {}, blocks: [gym, lunch] };
const monday = new Date(2026, 11, 14, 12);
const date = '2026-12-14';
const shown = (plan, d = monday) => blocksForDate(version, d, plan).map((b) => [b.key, b.title, b.range, b.category]);

describe('today-only changes in the day plan (RT-79)', () => {
  it('moves a block, keeping the rest, and stores clock times', () => {
    const plan = moveInPlan(null, date, 'gym', 9 * 60 + 30, 11 * 60 + 30);
    expect(plan).toMatchObject({ id: 'day_2026-12-14', date, deleted: false, times: { gym: { start: '09:30', end: '11:30' } } });
    expect(shown(plan)[0]).toEqual(['gym', 'Gym', '9:30 AM–11:30 AM', 'gym']);
    const late = moveInPlan(plan, date, 'lunch', 24 * 60 + 30, 25 * 60);
    expect(late.times).toEqual({ gym: { start: '09:30', end: '11:30' }, lunch: { start: '00:30', end: '01:00' } });
  });

  it('changes a timetable block’s name, category and times for that day only', () => {
    const plan = editInPlan(null, date, 'gym', { title: 'Swim', category: 'run', start: '07:00', end: '08:00' });
    expect(shown(plan)[0]).toEqual(['gym', 'Swim', '7:00 AM–8:00 AM', 'run']);
    expect(version.blocks[0].title).toBe('Gym'); // the timetable is untouched
    expect(shown(plan, new Date(2026, 11, 21, 12))[0]).toEqual(['gym', 'Gym', '8:30 AM–10:30 AM', 'gym']); // next Monday
  });

  it('adds a block for that day, with a new key, whatever the weekday', () => {
    const { plan, key } = addToPlan(null, date, { title: 'Dentist', category: 'personal', start: '11:00', end: '12:00' });
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(shown(plan).map((b) => b[1])).toEqual(['Gym', 'Dentist', 'Lunch']);
    expect(isAddedInPlan(plan, key)).toBe(true);
    expect(isAddedInPlan(plan, 'gym')).toBe(false);
    expect(isAddedInPlan(null, key)).toBe(false);
    expect(isAddedInPlan({ ...plan, deleted: true }, key)).toBe(false);
  });

  it('changes an added block in place, and removes it with its time', () => {
    const { plan, key } = addToPlan(null, date, { title: 'Dentist', category: 'personal', start: '11:00', end: '12:00' });
    const edited = editInPlan(plan, date, key, { title: 'Dentist (moved)', category: 'care', start: '16:00', end: '17:00' });
    expect(edited.edits).toBeUndefined();
    expect(shown(edited).find((b) => b[0] === key)).toEqual([key, 'Dentist (moved)', '4:00 PM–5:00 PM', 'care']);
    const moved = moveInPlan(edited, date, key, 17 * 60, 18 * 60);
    const removed = removeFromPlan(moved, key);
    expect(removed.times[key]).toBeUndefined();
    expect(shown(removed).map((b) => b[0])).toEqual(['gym', 'lunch']);
  });

  it('ignores a plan for another date or a deleted one', () => {
    const plan = editInPlan(null, date, 'gym', { title: 'Swim', category: 'run', start: '07:00', end: '08:00' });
    expect(shown({ ...plan, deleted: true })[0][1]).toBe('Gym');
    expect(shown({ ...plan, date: '2026-12-15' })[0][1]).toBe('Gym');
    expect(moveInPlan({ ...plan, deleted: true }, date, 'lunch', 600, 630).edits).toBeUndefined(); // starts afresh
  });
});
