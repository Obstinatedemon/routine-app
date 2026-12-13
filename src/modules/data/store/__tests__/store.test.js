import { createLocalStore } from 'data/store';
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

  it('lists only marks inside the date range, and tells subscribers about changes', async () => {
    const cb = jest.fn();
    store.subscribe('blockLogs', cb);
    await store.setBlockStatus('2026-12-13', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'run', 'skipped');
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14')).map((l) => l.blockKey)).toEqual(['run']);
    expect(cb).toHaveBeenCalledTimes(2);
  });
});
