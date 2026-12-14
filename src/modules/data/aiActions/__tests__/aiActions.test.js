import { createLocalStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { grantConsent, sendToProvider } from 'data/ai';
import { GYM_NOTE, applyProposal, ask, compareGymPhotos, describe as describeProposal, listLog, parseReply, reportReply, undoChange, validProposal } from 'data/aiActions';

jest.mock('data/ai', () => {
  const actual = jest.requireActual('data/ai');
  return { ...actual, sendToProvider: jest.fn() };
});
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));

const now = new Date(2026, 11, 14, 9, 0);
let store;
const setAi = (ai) => store.saveSettings({ id: 's', updatedAt: Date.now(), deleted: false, ai });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
  store = createLocalStore('ai-actions');
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
});

describe('proposals (RT-40)', () => {
  it('reads proposals from a trailing JSON block and drops bad ones', () => {
    const r = parseReply('Try this.\n```json\n{"proposals":[{"type":"addTask","text":"Stretch","date":"2026-12-14"},{"type":"deleteAll"},{"type":"editBlock","key":"gym","from":"2026-12-15","changes":{"start":"7am"}}]}\n```');
    expect(r.reply).toBe('Try this.');
    expect(r.proposals).toEqual([{ type: 'addTask', text: 'Stretch', date: '2026-12-14' }]);
    expect(parseReply('Just text').proposals).toEqual([]);
    expect(validProposal({ type: 'editBlock', key: 'gym', from: '2026-12-15', changes: { start: '07:00' } })).toBe(true);
  });

  it('describes a block change as before and after', async () => {
    const v = await store.getSchedule('2026-12-14');
    expect(describeProposal({ type: 'editBlock', key: 'gym', from: '2026-12-15', changes: { start: '07:00', end: '09:00' } }, v))
      .toEqual({ title: 'Change a block from 2026-12-15', before: 'Gym, 08:30–10:30', after: 'Gym, 07:00–09:00' });
  });

  it('nothing is sent before consent, and at Suggest nothing changes until approved', async () => {
    await setAi({ level: 'suggest' });
    const blocked = await ask(store, { text: 'Help' }, now);
    expect(blocked).toMatchObject({ blocked: true, reply: 'Allow Gemini in Settings › AI assistant first.' });
    expect(sendToProvider).not.toHaveBeenCalled();

    await setAi(grantConsent({ level: 'suggest' }, 'gemini', ['timetable', 'tasks']));
    sendToProvider.mockResolvedValue('Add stretching.\n```json\n{"proposals":[{"type":"addTask","text":"Stretch 10 min"}]}\n```');
    const r = await ask(store, { text: 'How do I recover better?' }, now);
    expect(r.reply).toBe('Add stretching.');
    expect(r.proposals).toEqual([{ type: 'addTask', text: 'Stretch 10 min' }]);
    expect(await store.listItems('day', '2026-12-14')).toEqual([]);
    const [req] = sendToProvider.mock.calls[0].slice(1);
    expect(req.system).toMatch(/"timetable":\[/);
    expect(req.system).not.toMatch(/"goals"/);
  });

  it('answers medical questions locally without calling the AI (RT-46)', async () => {
    await setAi(grantConsent({ level: 'suggest' }, 'gemini', ['timetable']));
    const r = await ask(store, { text: 'What dose of creatine should I take?' }, now);
    expect(r.reply).toMatch(/talk to a doctor/);
    expect(sendToProvider).not.toHaveBeenCalled();
  });

  it('at Act, adds small things straight away, tagged Added by AI, and still asks for the rest', async () => {
    await setAi(grantConsent({ level: 'act' }, 'gemini', ['timetable', 'tasks']));
    sendToProvider.mockResolvedValue('Done.\n```json\n{"proposals":[{"type":"addTask","text":"Drink water"},{"type":"addGoal","title":"Read","horizon":"monthly","target":4,"unit":"books"}]}\n```');
    const r = await ask(store, { text: 'Add drink water' }, now);
    expect(r.applied).toHaveLength(1);
    expect(r.proposals.map((p) => p.type)).toEqual(['addGoal']);
    const [item] = await store.listItems('day', '2026-12-14');
    expect(item).toMatchObject({ text: 'Drink water', addedBy: 'ai' });
  });

  it('needs the uploads permission before sending a photo', async () => {
    await setAi(grantConsent({ level: 'read' }, 'gemini', ['timetable']));
    const r = await ask(store, { text: 'What is this?', images: [{ mimeType: 'image/png', data: 'AAA' }] }, now);
    expect(r.blocked).toBe(true);
    expect(sendToProvider).not.toHaveBeenCalled();
  });
});

describe('activity log and undo (RT-41, RT-42)', () => {
  it('logs every read and change, and undoes a task, a goal and a timetable change', async () => {
    await setAi(grantConsent({ level: 'suggest' }, 'gemini', ['timetable']));
    sendToProvider.mockResolvedValue('Hi');
    await ask(store, { text: 'Hello' }, now);

    const task = await applyProposal(store, { type: 'addTask', text: 'Stretch' }, 'gemini', now);
    const goal = await applyProposal(store, { type: 'addGoal', title: 'Run', horizon: 'monthly', target: 8, unit: 'runs' }, 'gemini', now);
    const edit = await applyProposal(store, { type: 'editBlock', key: 'gym', from: '2026-12-15', changes: { start: '07:00' } }, 'gemini', now);
    expect((await store.getSchedule('2026-12-15')).blocks.find((b) => b.key === 'gym').start).toBe('07:00');
    expect((await store.getSchedule('2026-12-14')).blocks.find((b) => b.key === 'gym').start).toBe('08:30');

    const log = await listLog(store);
    expect(log.map((e) => e.kind)).toEqual(expect.arrayContaining(['read', 'change', 'change', 'change']));
    expect(log.find((e) => e.kind === 'read').summary).toBe('Gemini read: timetable');

    await undoChange(store, edit);
    expect((await store.getSchedule('2026-12-15')).blocks.find((b) => b.key === 'gym').start).toBe('08:30');
    await undoChange(store, task);
    expect(await store.listItems('day', '2026-12-14')).toEqual([]);
    await undoChange(store, goal);
    expect(await store.listGoals('monthly')).toEqual([]);
    const after = await listLog(store);
    expect(after.filter((e) => e.kind === 'undo')).toHaveLength(3);
    expect(after.filter((e) => e.kind === 'change').every((e) => e.undone)).toBe(true);
  });

  it('ticks off a task and undoes it', async () => {
    const added = await applyProposal(store, { type: 'addTask', text: 'Call mum' }, 'gemini', now);
    expect(added.summary).toBe('Added task “Call mum” (Added by AI)');
    const tick = await applyProposal(store, { type: 'completeTask', text: 'call MUM' }, 'gemini', now);
    expect((await store.listItems('day', '2026-12-14'))[0].done).toBe(true);
    await undoChange(store, tick);
    expect((await store.listItems('day', '2026-12-14'))[0].done).toBe(false);
  });
});

describe('report (RT-43)', () => {
  it('saves the reply and reason for review, and logs it', async () => {
    await reportReply(store, { provider: 'gemini', reply: 'Bad advice', reason: 'Harmful or unsafe' });
    const [r] = await store.listRecords('aiReports');
    expect(r).toMatchObject({ provider: 'gemini', reply: 'Bad advice', reason: 'Harmful or unsafe' });
    expect((await listLog(store))[0]).toMatchObject({ kind: 'report', summary: 'Reported a reply: Harmful or unsafe' });
  });
});

describe('voice actions and uploads (RT-65, RT-66)', () => {
  it('“Mark gym done” marks the block done at Act, and Undo puts it back', async () => {
    await setAi(grantConsent({ level: 'act' }, 'gemini', ['timetable']));
    sendToProvider.mockResolvedValue('Nice work.\n```json\n{"proposals":[{"type":"markBlockDone","key":"gym"}]}\n```');
    const r = await ask(store, { text: 'Mark gym done' }, now);
    expect(r.proposals).toEqual([]);
    expect(r.applied[0].summary).toBe('Marked “Gym” done');
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14')).map((l) => [l.blockKey, l.status])).toEqual([['gym', 'done']]);
    await undoChange(store, r.applied[0]);
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('below Act, marking a block done waits for approval; undo restores a skipped block', async () => {
    await setAi(grantConsent({ level: 'suggest' }, 'gemini', ['timetable']));
    sendToProvider.mockResolvedValue('```json\n{"proposals":[{"type":"markBlockDone","key":"gym"}]}\n```');
    const r = await ask(store, { text: 'gym ho gaya' }, now);
    expect(r.proposals).toEqual([{ type: 'markBlockDone', key: 'gym' }]);
    expect(describeProposal(r.proposals[0], await store.getSchedule('2026-12-14')).title).toBe('Mark a block done');
    await store.setBlockStatus('2026-12-14', 'gym', 'skipped');
    const e = await applyProposal(store, r.proposals[0], 'gemini', now);
    await undoChange(store, e);
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14'))[0].status).toBe('skipped');
    await expect(applyProposal(store, { type: 'markBlockDone', key: 'nope' }, 'gemini', now)).rejects.toThrow(/isn’t in today/);
  });

  it('sends an upload only with the uploads permission', async () => {
    const img = [{ mimeType: 'image/png', data: 'AAAA' }];
    await setAi(grantConsent({ level: 'read' }, 'gemini', ['timetable']));
    expect((await ask(store, { text: 'Read my run', images: img }, now)).blocked).toBe(true);
    expect(sendToProvider).not.toHaveBeenCalled();
    await setAi(grantConsent({ level: 'read' }, 'gemini', ['timetable', 'uploads']));
    sendToProvider.mockResolvedValue('Read: 5.2 km, pace 5:40/km, heart rate 152.');
    expect((await ask(store, { text: 'Read my run', images: img }, now)).reply).toMatch(/5.2 km/);
    expect(sendToProvider.mock.calls[0][1].messages.pop().images).toEqual(img);
    expect(sendToProvider.mock.calls[0][1].system).toMatch(/first list what you read/);
  });
});

describe('gym photo comparison (RT-68)', () => {
  const images = [{ mimeType: 'image/jpeg', data: 'A' }, { mimeType: 'image/jpeg', data: 'B' }];

  it('sends nothing while “Analyse with AI” is off', async () => {
    await setAi(grantConsent({ level: 'read' }, 'gemini', ['timetable']));
    const r = await compareGymPhotos(store, { older: '2026-11-14', newer: '2026-12-14', images }, now);
    expect(r.blocked).toBe(true);
    expect(sendToProvider).not.toHaveBeenCalled();
  });

  it('with it on, sends the photos to the chosen AI once and always says photos can’t measure body fat', async () => {
    await setAi({ ...grantConsent({ level: 'read' }, 'gemini', ['timetable']), gymAnalysis: true });
    sendToProvider.mockResolvedValue('Shoulders look broader; posture is more upright.');
    const r = await compareGymPhotos(store, { older: '2026-11-14', newer: '2026-12-14', images }, now);
    expect(r.reply).toBe(`Shoulders look broader; posture is more upright.\n\n${GYM_NOTE}`);
    expect(sendToProvider).toHaveBeenCalledTimes(1);
    const [provider, req] = sendToProvider.mock.calls[0];
    expect(provider).toBe('gemini');
    expect(req.messages[0].images).toEqual(images);
    expect(req.system).toMatch(/Never estimate body fat/);
    expect((await listLog(store))[0].summary).toBe('Gemini compared 2 gym photos (2026-11-14 and 2026-12-14)');
  });
});
