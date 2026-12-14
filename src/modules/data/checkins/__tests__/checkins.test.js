import { createLocalStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { composeCheckin, currentCheckin, slotOf } from 'data/checkins';

const at = (h, m = 0) => new Date(2026, 11, 14, h, m);
let store;
const setAi = (ai) => store.saveSettings({ id: 's', updatedAt: Date.now(), deleted: false, ai });

beforeEach(async () => {
  localStorage.clear();
  store = createLocalStore('checkins');
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
});

describe('check-ins (RT-69)', () => {
  it('has a morning and an evening, nothing in between', () => {
    expect([slotOf(at(4, 59)), slotOf(at(5)), slotOf(at(10, 59)), slotOf(at(11)), slotOf(at(19)), slotOf(at(23, 59))])
      .toEqual([null, 'morning', 'morning', null, 'evening', 'evening']);
  });

  it('is off while the assistant is off', async () => {
    expect(await currentCheckin(store, at(8))).toBeNull();
  });

  it('gives a fresh start in the morning', async () => {
    await setAi({ level: 'read' });
    const c = await currentCheckin(store, at(8, 15));
    expect(c.title).toBe('Good morning');
    expect(c.body).toMatch(/now is Banana, washroom, get ready/);
    expect((await currentCheckin(store, at(5, 30))).body).toMatch(/next is Wake up/);
  });

  it('asks about missed blocks in the evening, and keeps it once in the notifications', async () => {
    await setAi({ level: 'suggest' });
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    const c = await currentCheckin(store, at(19, 30));
    expect(c.missed).toContain('Wake up');
    expect(c.missed).not.toContain('Gym');
    expect(c.body).toMatch(/aren’t ticked yet/);
    expect(c.ask).toMatch(/^I missed Wake up/);
    await currentCheckin(store, at(20));
    const kept = await store.listNotifications('2026-12-14', '2026-12-14');
    expect(kept).toHaveLength(1);
    expect(kept[0]).toEqual(expect.objectContaining({ kind: 'checkin', title: 'How did today go?', read: false, deleted: false }));
  });

  it('respects the Settings switches and never changes data', async () => {
    const blocks = [{ key: 'gym', title: 'Gym', startMin: 510, endMin: 630, range: '08:30–10:30' }];
    const day = { slot: 'evening', date: '2026-12-14', blocks, logs: [], nowMin: 1200 };
    expect(composeCheckin({ ...day, ai: { level: 'read', askMissed: false } }).title).toBe('Evening check-in');
    expect(composeCheckin({ ...day, ai: { level: 'read', eveningCheckins: false } })).toBeNull();
    expect(composeCheckin({ ...day, ai: { level: 'read' }, logs: [{ blockKey: 'gym', status: 'done' }] }).body).toMatch(/1 block done/);
    await setAi({ level: 'act' });
    await currentCheckin(store, at(21));
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
  });
});
