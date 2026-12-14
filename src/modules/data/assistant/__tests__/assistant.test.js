import { createLocalStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { DAILY_LIMIT, buildContext, safetyReply, scrub, systemPrompt, useRequest } from 'data/assistant';

let store;
const now = new Date(2026, 11, 14, 9, 0);

beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('assist-test');
  await store.saveSchedule(ensureBlockIds({ ...SEED, detail: undefined }));
  await store.saveSettings({ id: 's', updatedAt: 1, deleted: false,
    profile: { name: 'Asha Rao', email: 'asha@example.com', phone: '+91 98765 43210' } });
  await store.saveBlockLog({ id: '2026-12-13_gym', updatedAt: 1, deleted: false, date: '2026-12-13', blockKey: 'gym', status: 'done', at: 1, remark: 'Asha felt strong, call 98765 43210' });
  await store.saveItem({ id: 't1', updatedAt: 1, deleted: false, kind: 'task', scope: 'day', scopeKey: '2026-12-14', date: '2026-12-14',
    text: 'Email asha@example.com the plan', done: false, category: 'work' });
  await store.saveMeeting({ id: 'm', updatedAt: 1, deleted: false, source: 'phone', calendarId: 'c', eventId: 'e', date: '2026-12-14',
    start: '10:00', end: '10:30', allDay: false, title: 'Sync with Asha', joinUrl: '' });
});

describe('what the AI sees (RT-45)', () => {
  it('removes emails, phone numbers and the owner’s name from text', () => {
    expect(scrub('Mail a.b+c@x.co.in or +91 98765 43210, Asha', ['Asha Rao'])).toBe('Mail [email] or [phone], [name]');
  });

  it('sends only the allowed categories', async () => {
    const ctx = await buildContext(store, ['timetable', 'tasks'], now);
    expect(Object.keys(ctx)).toEqual(['today', 'weekday', 'timetable', 'tasks']);
    expect(ctx.timetable[0]).toEqual(expect.objectContaining({ key: 'wake', title: 'Wake up', start: '08:00' }));
    expect(ctx.timetable[0].detail).toBeUndefined(); // block details are notes
    expect(ctx.tasks).toEqual([{ date: '2026-12-14', text: 'Email [email] the plan', done: false, category: 'Work' }]);
  });

  it('never puts the profile, account or ids in the prompt, whatever is allowed', async () => {
    const ctx = await buildContext(store, ['timetable', 'history', 'goals', 'tasks', 'notes', 'meetings'], now);
    const payload = JSON.stringify(ctx);
    for (const secret of ['asha@example.com', '98765', 'Asha', 'Rao', '"id"', 'updatedAt', 'calendarId', 'eventId']) {
      expect(payload).not.toContain(secret);
    }
    expect(ctx.history[0]).toEqual({ date: '2026-12-13', block: 'gym', status: 'done', remark: '[name] felt strong, call [phone]' });
    expect(ctx.meetings).toEqual([{ date: '2026-12-14', start: '10:00', end: '10:30', title: 'Sync with [name]' }]);
  });

  it('leaves remarks out unless notes are allowed', async () => {
    const ctx = await buildContext(store, ['history'], now);
    expect(ctx.history[0].remark).toBeUndefined();
  });
});

describe('safety (RT-46)', () => {
  it.each([
    'What dose of creatine should I take?',
    'My knee pain is bad after squats, what should I do?',
    'Make me a diet plan to lose 5 kg',
    'Mujhe bukhar hai, kya karun?'
  ])('suggests a professional for "%s"', (q) => {
    expect(safetyReply(q)).toMatch(/talk to a doctor, a registered dietitian or a physiotherapist/);
  });

  it('answers routine and habit questions', () => {
    expect(safetyReply('How can I stop skipping my evening run?')).toBe('');
    expect(safetyReply('Move my gym block to 7 am')).toBe('');
  });

  it('keeps the AI to routine and habits, and to proposals only when allowed', () => {
    expect(systemPrompt('read')).toMatch(/Never give medical, diet-prescription/);
    expect(systemPrompt('read')).toMatch(/Do not propose changes/);
    expect(systemPrompt('suggest')).toMatch(/"type":"addTask"/);
  });
});

describe('daily limit (RT-44)', () => {
  it('allows a set number of requests a day, then says so clearly', () => {
    for (let i = 0; i < DAILY_LIMIT; i++) expect(useRequest(now).ok).toBe(true);
    const over = useRequest(now);
    expect(over).toEqual({ ok: false, left: 0, message: `You’ve used today’s ${DAILY_LIMIT} AI requests. They start again tomorrow.` });
    expect(useRequest(new Date(2026, 11, 15, 9)).ok).toBe(true);
  });
});
