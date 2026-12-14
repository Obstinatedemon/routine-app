import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';
import { createLocalStore } from 'data/store';
import { SEED } from 'data/seed';
import { backupName, exportData, importData, readBackup, saveBackup } from 'data/backup';

jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: jest.fn(() => false) } }));
jest.mock('@capacitor/filesystem', () => ({
  Directory: { Documents: 'DOCUMENTS' }, Encoding: { UTF8: 'utf8' }, Filesystem: { writeFile: jest.fn() }
}));

const base = { updatedAt: 1, deleted: false };
const now = new Date(2026, 11, 15, 9, 0);

beforeEach(() => localStorage.clear());

describe('export and import all data (RT-27)', () => {
  it('exports everything, and an import into a new account restores it', async () => {
    const old = createLocalStore('old');
    await old.ensureSchedule('2026-12-14', SEED);
    await old.saveItem({ ...base, id: 't1', kind: 'task', scope: 'day', scopeKey: '2026-12-14', text: 'Call bank' });
    await old.saveItem({ ...base, id: 't2', kind: 'task', scope: 'day', scopeKey: '2026-12-14', text: 'Gone', deleted: true });
    await old.saveGoal({ ...base, id: 'g1', horizon: 'year', text: 'Run 10K' });
    await old.setBlockStatus('2026-12-14', 'gym', 'done', 'Good');
    await old.saveSettings({ ...base, id: 's', profile: { name: 'Asha' } });

    const backup = await exportData(old, now);
    expect(backup).toMatchObject({ app: 'routine', version: 1, exportedAt: now.getTime() });
    expect(backup.data.items.map((i) => i.id)).toEqual(['t1']); // deleted ones stay out

    const { data, counts, total } = readBackup(JSON.stringify(backup));
    expect(counts).toMatchObject({ scheduleVersions: 1, items: 1, goals: 1, blockLogs: 1, settings: 1 });
    expect(total).toBe(5);
    const fresh = createLocalStore('new');
    await importData(fresh, data);
    expect((await fresh.getSchedule('2026-12-14')).blocks).toHaveLength(SEED.blocks.length);
    expect((await fresh.listItems('day', '2026-12-14'))[0].text).toBe('Call bank');
    expect((await fresh.listGoals('year'))[0].text).toBe('Run 10K');
    expect((await fresh.listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ status: 'done', remark: 'Good' });
    expect((await fresh.getSettings()).profile.name).toBe('Asha');
  });

  it('replaces records with the same id and keeps the rest', async () => {
    const store = createLocalStore('acct');
    await store.saveGoal({ ...base, id: 'g1', horizon: 'year', text: 'Old' });
    await store.saveGoal({ ...base, id: 'g2', horizon: 'year', text: 'Mine' });
    await importData(store, { goals: [{ ...base, id: 'g1', horizon: 'year', text: 'New' }] });
    expect((await store.listGoals('year')).map((g) => g.text).sort()).toEqual(['Mine', 'New']);
  });

  it('refuses a file that is not an export, a newer one or an empty one, and drops bad records', () => {
    expect(() => readBackup('not json')).toThrow('That file isn’t a Routine export.');
    expect(() => readBackup('{"app":"other","data":{}}')).toThrow('That file isn’t a Routine export.');
    expect(() => readBackup('{"app":"routine","version":2,"data":{}}')).toThrow('newer version');
    expect(() => readBackup('{"app":"routine","version":1,"data":{"items":[]}}')).toThrow('That export has nothing in it.');
    const { counts } = readBackup(JSON.stringify({ app: 'routine', version: 1, data: {
      items: [{ id: 'a' }, { id: '' }, null, { text: 'no id' }, { id: 'b', deleted: true }], goals: 'nope'
    } }));
    expect(counts).toMatchObject({ items: 1, goals: 0 });
  });

  it('names the file by date, and saves it to Documents on Android or as a download', async () => {
    expect(backupName('2026-12-15')).toBe('routine-backup-2026-12-15.json');
    URL.createObjectURL = jest.fn(() => 'blob:1');
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await expect(saveBackup('b.json', { app: 'routine' })).resolves.toBe('your Downloads (b.json)');
    expect(click).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    Capacitor.isNativePlatform.mockReturnValue(true);
    await expect(saveBackup('b.json', { app: 'routine' })).resolves.toBe('Documents/b.json');
    expect(Filesystem.writeFile).toHaveBeenCalledWith({ path: 'b.json', data: '{"app":"routine"}', directory: 'DOCUMENTS', encoding: 'utf8' });
  });
});

describe('timetable file (RT-72)', () => {
  const { exportTimetable, importTimetable, readTimetable, timetableName, timetablePreview } = require('data/backup');

  it('exports the timetable with its versions, and a new account gets the same one from a date', async () => {
    const old = createLocalStore('old');
    const v = await old.ensureSchedule('2026-12-14', SEED);
    await old.saveItem({ ...base, id: 't1', kind: 'task', scope: 'day', scopeKey: '2026-12-14', text: 'Not in the file' });
    const file = await exportTimetable(old, now);
    expect(file).toMatchObject({ app: 'routine', kind: 'timetable', version: 1, exportedAt: now.getTime() });
    expect(file.versions).toHaveLength(1);
    expect(JSON.stringify(file)).not.toContain('Not in the file');
    expect(timetableName('2026-12-15')).toBe('routine-timetable-2026-12-15.json');

    const read = readTimetable(JSON.stringify(file));
    const fresh = createLocalStore('new');
    await fresh.ensureSchedule('2026-12-01', { ...SEED, blocks: SEED.blocks.slice(0, 1) });
    await importTimetable(fresh, read, '2026-12-16');
    expect((await fresh.getSchedule('2026-12-15')).blocks).toHaveLength(1); // earlier days keep theirs
    const after = await fresh.getSchedule('2026-12-16');
    expect(after.blocks.map((b) => b.key)).toEqual(v.blocks.map((b) => b.key)); // keys kept: streaks carry on
    expect(after.effectiveFrom).toBe('2026-12-16');
  });

  it('replaces the version that starts on the same date instead of adding another', async () => {
    const store = createLocalStore('acct');
    const v = await store.ensureSchedule('2026-12-14', SEED);
    await importTimetable(store, { blocks: v.blocks.slice(0, 2), dayDetails: {} }, v.effectiveFrom);
    expect(await store.listSchedules()).toHaveLength(1);
    expect((await store.getSchedule('2026-12-14')).blocks).toHaveLength(2);
  });

  it('previews blocks by day and what changes', () => {
    const gym = { key: 'gym', title: 'Gym', start: '08:00', days: [1, 3] };
    const read = { key: 'read', title: 'Read', start: '21:00', days: [1] };
    const p = timetablePreview([{ ...gym, start: '07:00' }, read], [gym, { key: 'run', title: 'Run', start: '06:00', days: [2] }]);
    expect(p).toEqual({ count: 2, byDay: 'Mon 2 · Tue 0 · Wed 1 · Thu 0 · Fri 0 · Sat 0 · Sun 0', added: ['Read'], removed: ['Run'], changed: ['Gym'] });
  });

  it('refuses files it cannot use, and takes the newest version', () => {
    const t = (o) => JSON.stringify({ app: 'routine', kind: 'timetable', version: 1, ...o });
    expect(() => readTimetable('x')).toThrow('That file isn’t a Routine timetable.');
    expect(() => readTimetable(JSON.stringify({ app: 'routine', version: 1, data: {} }))).toThrow('That file isn’t a Routine timetable.');
    expect(() => readTimetable(t({ version: 2, versions: [] }))).toThrow('newer version');
    expect(() => readTimetable(t({ versions: [{ effectiveFrom: '2026-01-01', blocks: [] }] }))).toThrow('no blocks');
    expect(() => readTimetable(t({ versions: [{ effectiveFrom: '2026-01-01', blocks: [{ key: 'a', title: 'A', start: '8am', days: [1] }] }] })))
      .toThrow('without a name, key, start time or days');
    const blocks = (title) => [{ key: 'a', title, start: '08:00', days: [1] }];
    expect(readTimetable(t({ versions: [
      { effectiveFrom: '2026-12-01', blocks: blocks('New') }, { effectiveFrom: '2026-01-01', blocks: blocks('Old') }
    ] })).blocks[0].title).toBe('New');
  });
});
