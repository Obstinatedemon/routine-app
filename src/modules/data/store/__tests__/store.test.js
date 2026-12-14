import { createLocalStore, getStore, moveLocalInto, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { editedVersion, removeBlock, upsertBlock } from 'data/model';

describe('local store: schedule', () => {
  let store;
  beforeEach(() => {
    localStorage.clear();
    store = createLocalStore('test');
  });

  it('saves the starter timetable on first run, with a UUID and row ids', async () => {
    const v = await store.ensureSchedule('2026-12-20', SEED);
    expect(v.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(v.effectiveFrom).toBe('2026-12-13');
    expect(v.blocks).toHaveLength(SEED.blocks.length);
    expect(v.blocks.every((b) => b.id)).toBe(true);
    expect(await store.getSchedule('2026-12-20')).toEqual({ ...v, updatedAt: expect.any(Number) });
  });

  it('starts the first version today if today is before the starter date', async () => {
    const v = await store.ensureSchedule('2026-12-01', SEED);
    expect(v.effectiveFrom).toBe('2026-12-01');
  });

  it('saves an empty timetable from today when there is no starter (RT-47)', async () => {
    const v = await store.ensureSchedule('2026-12-20');
    expect(v.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(v.effectiveFrom).toBe('2026-12-20');
    expect(v.blocks).toEqual([]);
    expect((await store.ensureSchedule('2026-12-21')).id).toBe(v.id);
  });

  it('returns the saved version on later runs instead of re-seeding', async () => {
    const first = await store.ensureSchedule('2026-12-20', SEED);
    const again = await store.ensureSchedule('2026-12-21', SEED);
    expect(again.id).toBe(first.id);
    expect(again.blocks.map((b) => b.id)).toEqual(first.blocks.map((b) => b.id));
  });

  it('adds row ids to a stored version that has none, once', async () => {
    await store.saveSchedule({ ...SEED, id: 'old' });
    const fixed = await store.ensureSchedule('2026-12-20', SEED);
    expect(fixed.id).toBe('old');
    expect(fixed.blocks.every((b) => b.id)).toBe(true);
    const reread = await store.ensureSchedule('2026-12-20', SEED);
    expect(reread.blocks.map((b) => b.id)).toEqual(fixed.blocks.map((b) => b.id));
  });

  it('keeps past days unchanged when an edit is saved today', async () => {
    const v = await store.ensureSchedule('2026-12-20', SEED);
    const gym = v.blocks.find((b) => b.key === 'gym');
    let blocks = upsertBlock(v.blocks, { ...gym, start: '07:00' });
    blocks = removeBlock(blocks, v.blocks.find((b) => b.key === 'learn1').id);
    await store.saveSchedule(editedVersion(v, blocks, '2026-12-20'));

    const today = await store.getSchedule('2026-12-20');
    const yesterday = await store.getSchedule('2026-12-19');
    expect(today.blocks.find((b) => b.key === 'gym').start).toBe('07:00');
    expect(today.blocks.some((b) => b.key === 'learn1')).toBe(false);
    expect(yesterday.id).toBe(v.id);
    expect(yesterday.blocks.find((b) => b.key === 'gym').start).toBe('08:30');
    expect(yesterday.blocks.some((b) => b.key === 'learn1')).toBe(true);
  });

  it('tells subscribers about a saved edit straight away', async () => {
    const v = await store.ensureSchedule('2026-12-20', SEED);
    const cb = jest.fn();
    const unsubscribe = store.subscribe('scheduleVersions', cb);
    await store.saveSchedule(editedVersion(v, v.blocks.slice(1), '2026-12-20'));
    expect(cb).toHaveBeenCalledTimes(1);
    unsubscribe();
    await store.saveSchedule(editedVersion(v, v.blocks.slice(2), '2026-12-20'));
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

describe('local store: block marks', () => {
  let store;
  beforeEach(() => {
    localStorage.clear();
    store = createLocalStore('test');
  });

  it('records one mark per date and block, and a second mark replaces it', async () => {
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'gym', 'skipped');
    const logs = await store.listBlockLogs('2026-12-14', '2026-12-14');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ id: '2026-12-14_gym', date: '2026-12-14', blockKey: 'gym', status: 'skipped', deleted: false });
    expect(logs[0].updatedAt).toEqual(expect.any(Number));
  });

  it('clears a mark with a soft delete, and can mark it again', async () => {
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'gym', null);
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
    expect(JSON.parse(localStorage.getItem('test:blockLogs'))['2026-12-14_gym'].deleted).toBe(true);

    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toHaveLength(1);
  });

  it('saves a whole mark with its remark and file references (RT-82)', async () => {
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    const [log] = await store.listBlockLogs('2026-12-14', '2026-12-14');
    const file = { id: 'f1', name: 'form.png', type: 'image/png', size: 9, addedAt: 1 };
    await store.saveBlockLog({ ...log, remark: 'New PR', attachments: [file] });
    const [saved] = await store.listBlockLogs('2026-12-14', '2026-12-14');
    expect(saved).toMatchObject({ id: '2026-12-14_gym', status: 'done', remark: 'New PR', attachments: [file] });
    expect(saved.updatedAt).toBeGreaterThanOrEqual(log.updatedAt);
  });

  it('lists only marks inside the date range, and tells subscribers about changes', async () => {
    const cb = jest.fn();
    store.subscribe('blockLogs', cb);
    await store.setBlockStatus('2026-12-13', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'run', 'skipped');
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14')).map((l) => l.blockKey)).toEqual(['run']);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});

describe('first sign-in: moving local data into the account', () => {
  let device;
  let account;
  beforeEach(async () => {
    localStorage.clear();
    device = createLocalStore('device');
    // Another local store stands in for the account's Firestore store.
    account = createLocalStore('account');
  });

  it('copies the timetable, marks, items and goals, but not deleted records', async () => {
    const v = await device.ensureSchedule('2026-12-20', SEED);
    await device.setBlockStatus('2026-12-20', 'gym', 'done');
    await device.setBlockStatus('2026-12-20', 'run', 'skipped');
    await device.setBlockStatus('2026-12-19', 'gym', 'done');
    await device.setBlockStatus('2026-12-19', 'gym', null);
    const [run] = await device.listBlockLogs('2026-12-20', '2026-12-20').then((l) => l.filter((x) => x.blockKey === 'run'));
    await device.saveBlockLog({ ...run, remark: 'Windy', attachments: [{ id: 'f1', name: 'map.png', type: 'image/png', size: 1, addedAt: 1 }] });
    await device.saveItem({ id: 'i1', deleted: false, updatedAt: 1, scope: 'day', scopeKey: '2026-12-20', text: 'Call' });
    await device.saveGoal({ id: 'g1', deleted: false, updatedAt: 1, horizon: 'month', text: 'Run 50 km' });

    expect(await moveLocalInto(account, 'device')).toBe(true);

    expect((await account.getSchedule('2026-12-20')).id).toBe(v.id);
    const logs = await account.listBlockLogs('2026-12-19', '2026-12-20');
    expect(logs.map((l) => `${l.date} ${l.blockKey} ${l.status}`).sort())
      .toEqual(['2026-12-20 gym done', '2026-12-20 run skipped']);
    expect(logs.find((l) => l.blockKey === 'run')).toMatchObject({ remark: 'Windy', attachments: [{ id: 'f1' }] });
    expect((await account.listItems('day', '2026-12-20')).map((i) => i.text)).toEqual(['Call']);
    expect((await account.listGoals('month')).map((g) => g.text)).toEqual(['Run 50 km']);
  });

  it('leaves an account that already has a timetable alone', async () => {
    await device.ensureSchedule('2026-12-20', SEED);
    await device.setBlockStatus('2026-12-20', 'gym', 'done');
    const existing = await account.ensureSchedule('2026-12-20', SEED);

    expect(await moveLocalInto(account, 'device')).toBe(false);
    expect((await account.getSchedule('2026-12-20')).id).toBe(existing.id);
    expect(await account.listBlockLogs('2026-12-20', '2026-12-20')).toEqual([]);
  });

  it('does nothing when the device has no data', async () => {
    expect(await moveLocalInto(account, 'device')).toBe(false);
    expect(await account.getSchedule('2026-12-20')).toBeNull();
  });
});

describe('getStore and setStore', () => {
  afterEach(() => setStore(null));

  it('uses the given store until it is reset to the local store', () => {
    const remote = createLocalStore('remote');
    setStore(remote);
    expect(getStore()).toBe(remote);
    setStore(null);
    expect(getStore()).not.toBe(remote);
  });
});

describe('local store: tasks', () => {
  let store;
  beforeEach(() => {
    localStorage.clear();
    store = createLocalStore('test');
  });

  it('lists a day’s block tasks, not other days, levels or deleted ones', async () => {
    const base = { updatedAt: 0, deleted: false, kind: 'task', done: false, scope: 'block', category: 'gym' };
    await store.saveItem({ ...base, id: 'b1', scopeKey: '2026-12-14|gym', date: '2026-12-14', blockKey: 'gym', text: 'Stretch' });
    await store.saveItem({ ...base, id: 'b2', scopeKey: '2026-12-14|run', date: '2026-12-14', blockKey: 'run', text: 'Intervals' });
    await store.saveItem({ ...base, id: 'b3', scopeKey: '2026-12-15|gym', date: '2026-12-15', blockKey: 'gym', text: 'Tomorrow' });
    await store.saveItem({ ...base, id: 'd1', scope: 'day', scopeKey: '2026-12-14', date: '2026-12-14', text: 'Day task' });
    await store.remove('items', 'b2');
    expect((await store.listBlockItems('2026-12-14')).map((i) => i.text)).toEqual(['Stretch']);
  });
});

describe('local store: objective ticks', () => {
  let store;
  beforeEach(() => {
    localStorage.clear();
    store = createLocalStore('test');
  });

  it('keeps ticks per block and day, so the next day starts unticked', async () => {
    await store.setBlockChecks('2026-12-14', 'gym', ['o1', 's1']);
    await store.setBlockChecks('2026-12-14', 'run', ['o9']);
    await store.setBlockChecks('2026-12-14', 'gym', ['o1']);
    const today = await store.listBlockChecks('2026-12-14');
    expect(Object.fromEntries(today.map((c) => [c.blockKey, c.checked]))).toEqual({ gym: ['o1'], run: ['o9'] });
    expect(today[0]).toMatchObject({ id: '2026-12-14_gym', deleted: false, updatedAt: expect.any(Number) });
    expect(await store.listBlockChecks('2026-12-15')).toEqual([]);
  });

  it('tells subscribers when ticks change', async () => {
    const cb = jest.fn();
    store.subscribe('blockChecks', cb);
    await store.setBlockChecks('2026-12-14', 'gym', ['o1']);
    expect(cb).toHaveBeenCalled();
  });

  it('copies ticks into the account on first sign-in', async () => {
    const device = createLocalStore('routine');
    await device.saveSchedule({ ...SEED, id: 'v1', updatedAt: 1, deleted: false });
    await device.setBlockChecks('2026-12-14', 'gym', ['o1']);
    const account = createLocalStore('account');
    expect(await moveLocalInto(account)).toBe(true);
    expect((await account.listBlockChecks('2026-12-14'))[0].checked).toEqual(['o1']);
  });
});

describe('local store: remarks', () => {
  beforeEach(() => localStorage.clear());

  it('keeps a remark on the done mark, and drops it on undo', async () => {
    const store = createLocalStore('test');
    await store.setBlockStatus('2026-12-14', 'gym', 'done', 'Felt strong');
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ status: 'done', remark: 'Felt strong' });
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14'))[0]).not.toHaveProperty('remark');
    await store.setBlockStatus('2026-12-14', 'gym', 'done', 'Again');
    await store.setBlockStatus('2026-12-14', 'gym', null);
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });

  it('copies remarks into the account on first sign-in', async () => {
    const device = createLocalStore('routine');
    await device.saveSchedule({ ...SEED, id: 'v1', updatedAt: 1, deleted: false });
    await device.setBlockStatus('2026-12-14', 'gym', 'done', 'Felt strong');
    const account = createLocalStore('account');
    await moveLocalInto(account);
    expect((await account.listBlockLogs('2026-12-14', '2026-12-14'))[0].remark).toBe('Felt strong');
  });
});

describe('local store: listSchedules', () => {
  it('lists every live version, oldest first', async () => {
    localStorage.clear();
    const store = createLocalStore('test');
    const v = (id, effectiveFrom) => ({ id, updatedAt: 1, deleted: false, effectiveFrom, blocks: [], dayDetails: {} });
    await store.saveSchedule(v('b', '2026-12-21'));
    await store.saveSchedule(v('a', '2026-12-01'));
    await store.saveSchedule(v('c', '2026-12-28'));
    await store.remove('scheduleVersions', 'c');
    expect((await store.listSchedules()).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('local store: settings', () => {
  beforeEach(() => localStorage.clear());

  it('has none at first, then returns the newest saved record', async () => {
    const store = createLocalStore('s');
    expect(await store.getSettings()).toBeNull();
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1000);
    await store.saveSettings({ id: 'a', deleted: false, updatedAt: 0, quietHours: { on: true, from: '22:00', to: '07:00' } });
    nowSpy.mockReturnValue(2000);
    await store.saveSettings({ id: 'b', deleted: false, updatedAt: 0, quietHours: { on: false, from: '23:00', to: '06:00' } });
    nowSpy.mockRestore();
    expect(await store.getSettings()).toMatchObject({ id: 'b', updatedAt: 2000, quietHours: { on: false } });
  });

  it('tells subscribers, and is copied into the account on first sign-in', async () => {
    const device = createLocalStore('device');
    const account = createLocalStore('account');
    const cb = jest.fn();
    device.subscribe('settings', cb);
    await device.ensureSchedule('2026-12-20', SEED);
    await device.saveSettings({ id: 'a', deleted: false, updatedAt: 0, quietHours: { on: true, from: '22:00', to: '07:00' } });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(await moveLocalInto(account, 'device')).toBe(true);
    expect((await account.getSettings()).quietHours).toEqual({ on: true, from: '22:00', to: '07:00' });
  });
});

describe('local store: every task (RT-22)', () => {
  it('lists tasks at every level, without deleted ones', async () => {
    localStorage.clear();
    const store = createLocalStore('all-items');
    const base = { updatedAt: 0, deleted: false, kind: 'task', done: false, category: 'personal' };
    await store.saveItem({ ...base, id: 'd1', scope: 'day', scopeKey: '2026-12-14', text: 'Day task' });
    await store.saveItem({ ...base, id: 'g1', scope: 'global', scopeKey: 'global', text: 'Anytime task' });
    await store.saveItem({ ...base, id: 'g2', scope: 'global', scopeKey: 'global', text: 'Gone' });
    await store.remove('items', 'g2');
    expect((await store.listAllItems()).map((i) => i.text).sort()).toEqual(['Anytime task', 'Day task']);
  });
});
