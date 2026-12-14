import { checkTaskTimes, isTimedTask, newTask, placeTask, taskWhen, todaysTasks } from 'data/model';
import { planTaskReminders } from 'data/reminders';

jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' }, registerPlugin: () => ({}) }));
jest.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }));

const mon = new Date(2026, 11, 14, 9, 0);
const task = (over) => ({ ...newTask({ scope: 'day', d: mon, text: 'Plan the week', category: 'personal' }), ...over });

describe('task times (RT-55)', () => {
  it('describes a timed task and its length', () => {
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00' }))
      .toEqual({ ok: true, line1: 'Mon 14 Dec, 8:30 PM → 9:00 PM', line2: '30 min' });
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '23:00', endDate: '2026-12-15', endTime: '01:00' }).line1)
      .toBe('Mon 14 Dec, 11:00 PM → Tue 15 Dec, 1:00 AM');
  });

  it('rejects an end before (or at) the start, and missing parts', () => {
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '21:00', endDate: '2026-12-14', endTime: '20:00' }))
      .toEqual({ ok: false, line1: 'The end is before the start', line2: 'Move the end after Mon 14 Dec, 9:00 PM.' });
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '21:00', endDate: '2026-12-14', endTime: '21:00' }).ok).toBe(false);
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '', endDate: '2026-12-14', endTime: '21:00' }).line1).toBe('Pick when it starts');
    expect(checkTaskTimes({ startDate: '2026-12-14', startTime: '20:00', endDate: '', endTime: '21:00' }).line1).toBe('Pick when it ends');
  });

  it('all day needs dates only, and counts the days', () => {
    expect(checkTaskTimes({ allDay: true, startDate: '2026-12-14', endDate: '2026-12-14' })).toEqual({ ok: true, line1: 'Mon 14 Dec, all day', line2: '1 day' });
    expect(checkTaskTimes({ allDay: true, startDate: '2026-12-14', endDate: '2026-12-16' }).line2).toBe('3 days');
    expect(checkTaskTimes({ allDay: true, startDate: '2026-12-14', endDate: '2026-12-13' }).ok).toBe(false);
  });

  it('when text and timed or not', () => {
    const timed = task({ startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00' });
    expect(isTimedTask(timed)).toBe(true);
    expect(taskWhen(timed)).toBe('8:30 PM–9:00 PM');
    expect(taskWhen(task({ allDay: true, startDate: '2026-12-14', endDate: '2026-12-14' }))).toBe('All day');
    expect(isTimedTask(task({ allDay: true, startDate: '2026-12-14', startTime: '20:30' }))).toBe(false);
    expect(taskWhen(task({}))).toBe('');
  });

  it('places a task by its level and start date', () => {
    const t = task({ startDate: '2026-12-20', startTime: '10:00' });
    expect(placeTask(t, 'day', mon)).toMatchObject({ scope: 'day', scopeKey: '2026-12-20', date: '2026-12-20' });
    expect(placeTask(t, 'month', mon)).toMatchObject({ scope: 'month', scopeKey: '2026-12', date: '2026-12-20' });
    const b = placeTask(t, 'block', mon, 'gym');
    expect(b).toMatchObject({ scope: 'block', scopeKey: '2026-12-20|gym', date: '2026-12-20', blockKey: 'gym' });
    const anytime = placeTask({ ...b, startDate: '' }, 'global', mon);
    expect(anytime).toMatchObject({ scope: 'global', scopeKey: 'global' });
    expect(anytime.date).toBeUndefined();
    expect(anytime.blockKey).toBeUndefined();
  });

  it('Today lists all-day and untimed tasks first, then by time, each once', () => {
    const a = task({ text: 'Run', startDate: '2026-12-14', startTime: '17:00' });
    const b = task({ text: 'Call', startDate: '2026-12-14', startTime: '09:30' });
    const c = task({ text: 'Bills', allDay: true, startDate: '2026-12-14' });
    expect(todaysTasks([a, b, c, a, { ...task({ text: 'Gone' }), deleted: true }]).map((t) => t.text)).toEqual(['Bills', 'Call', 'Run']);
  });
});

describe('task reminders (RT-55)', () => {
  const t = (over) => task({ startDate: '2026-12-14', startTime: '20:30', endDate: '2026-12-14', endTime: '21:00', ...over });
  const at = (h, m) => new Date(2026, 11, 14, h, m).getTime();

  it('5 minutes before and at the start by default', () => {
    expect(planTaskReminders([t()], mon).map((r) => [r.at, r.title, r.body])).toEqual([
      [at(20, 25), 'Plan the week in 5 minutes', '8:30 PM–9:00 PM · Personal · Task'],
      [at(20, 30), 'Plan the week starts now', '8:30 PM–9:00 PM · Personal · Task']
    ]);
  });

  it('at the start only, or none; never for done, all-day or past tasks, or in quiet hours', () => {
    expect(planTaskReminders([t({ remind: 'start' })], mon).map((r) => r.at)).toEqual([at(20, 30)]);
    expect(planTaskReminders([t({ remind: 'none' })], mon)).toEqual([]);
    expect(planTaskReminders([t({ done: true })], mon)).toEqual([]);
    expect(planTaskReminders([t({ allDay: true })], mon)).toEqual([]);
    expect(planTaskReminders([t({ startTime: '08:00' })], mon)).toEqual([]);
    expect(planTaskReminders([t()], mon, { quiet: { on: true, from: '20:00', to: '07:00' } })).toEqual([]);
  });
});
