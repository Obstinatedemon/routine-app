// Runs against the Firestore emulator with the real firestore.rules:
//   npm run test:rules
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, collection, getFirestore, setDoc, setLogLevel,
  waitForPendingWrites
} from 'firebase/firestore';
import { createFirestoreStore } from 'data/firestoreStore';
import { SEED } from 'data/seed';

// The rule tests cause denied writes on purpose; the SDK would log each one.
setLogLevel('silent');

const PROJECT = 'demo-routine';
const HOST = '127.0.0.1';
const PORT = 8080;

/** Every app opened by a test, closed afterwards. */
const apps = [];

/** A Firestore client signed in as `uid` (or signed out when uid is null). */
function clientFor(uid) {
  const app = initializeApp({ projectId: PROJECT }, `test-${uid}-${apps.length}`);
  apps.push(app);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, HOST, PORT, uid ? { mockUserToken: { user_id: uid } } : undefined);
  return db;
}

function storeFor(uid) {
  const db = clientFor(uid);
  const errors = [];
  const store = createFirestoreStore(db, uid, { onError: (e) => errors.push(e) });
  return { db, store, errors };
}

const denied = { code: 'permission-denied' };

beforeEach(async () => {
  await fetch(`http://${HOST}:${PORT}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
});

afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => deleteApp(a)));
});

describe('Firestore store', () => {
  it('saves the starter timetable on first run under the user’s own path', async () => {
    const { db, store } = storeFor('alice');
    const v = await store.ensureSchedule('2026-12-20', SEED);
    await waitForPendingWrites(db);

    expect(v.blocks.every((b) => b.id)).toBe(true);
    const stored = await getDoc(doc(db, 'users', 'alice', 'scheduleVersions', v.id));
    expect(stored.data()).toMatchObject({ id: v.id, deleted: false, effectiveFrom: '2026-12-13' });
    expect((await store.getSchedule('2026-12-20')).id).toBe(v.id);
    // A second run finds it instead of saving another one.
    expect((await store.ensureSchedule('2026-12-20', SEED)).id).toBe(v.id);
  });

  it('picks the version in effect on a date', async () => {
    const { db, store } = storeFor('alice');
    const base = { blocks: [], dayDetails: {}, deleted: false };
    await store.saveSchedule({ ...base, id: 'v1', effectiveFrom: '2026-12-01' });
    await store.saveSchedule({ ...base, id: 'v2', effectiveFrom: '2026-12-15' });
    await waitForPendingWrites(db);
    expect((await store.getSchedule('2026-12-14')).id).toBe('v1');
    expect((await store.getSchedule('2026-12-15')).id).toBe('v2');
    expect(await store.getSchedule('2026-11-30')).toBeNull();
  });

  it('records one mark per date and block, replaces it, and clears it with a soft delete', async () => {
    const { db, store } = storeFor('alice');
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.setBlockStatus('2026-12-14', 'gym', 'skipped');
    await store.setBlockStatus('2026-12-13', 'run', 'done');
    await waitForPendingWrites(db);
    const logs = await store.listBlockLogs('2026-12-14', '2026-12-14');
    expect(logs).toEqual([expect.objectContaining({ id: '2026-12-14_gym', status: 'skipped', blockKey: 'gym' })]);

    await store.setBlockStatus('2026-12-14', 'gym', null);
    await waitForPendingWrites(db);
    expect(await store.listBlockLogs('2026-12-14', '2026-12-14')).toEqual([]);
    const raw = await getDoc(doc(db, 'users', 'alice', 'blockLogs', '2026-12-14_gym'));
    expect(raw.data()).toMatchObject({ deleted: true, status: 'skipped' });
  });

  it('lists items by scope and goals by horizon', async () => {
    const { db, store } = storeFor('alice');
    const base = { updatedAt: 0, deleted: false, kind: 'task', done: false };
    await store.saveItem({ ...base, id: 'i1', scope: 'day', scopeKey: '2026-12-14', text: 'Call home' });
    await store.saveItem({ ...base, id: 'i2', scope: 'day', scopeKey: '2026-12-15', text: 'Errands' });
    await store.saveGoal({ id: 'g1', updatedAt: 0, deleted: false, horizon: 'month', title: 'Gym 22 days' });
    await waitForPendingWrites(db);
    expect((await store.listItems('day', '2026-12-14')).map((i) => i.text)).toEqual(['Call home']);
    expect((await store.listGoals('month')).map((g) => g.id)).toEqual(['g1']);
  });

  it('lists a day’s block tasks in one query, without deleted ones', async () => {
    const { db, store } = storeFor('alice');
    const base = { updatedAt: 0, deleted: false, kind: 'task', done: false, scope: 'block', category: 'gym' };
    await store.saveItem({ ...base, id: 'b1', scopeKey: '2026-12-14|gym', date: '2026-12-14', blockKey: 'gym', text: 'Stretch' });
    await store.saveItem({ ...base, id: 'b2', scopeKey: '2026-12-14|run', date: '2026-12-14', blockKey: 'run', text: 'Intervals' });
    await store.saveItem({ ...base, id: 'b3', scopeKey: '2026-12-15|gym', date: '2026-12-15', blockKey: 'gym', text: 'Tomorrow' });
    await store.saveItem({ ...base, id: 'd1', scope: 'day', scopeKey: '2026-12-14', text: 'Day task' });
    await store.remove('items', 'b2');
    await waitForPendingWrites(db);
    expect((await store.listBlockItems('2026-12-14')).map((i) => i.text)).toEqual(['Stretch']);
  });

  it('lists every task for search, without deleted ones (RT-22)', async () => {
    const { db, store } = storeFor('alice');
    const base = { updatedAt: 0, deleted: false, kind: 'task', done: false, category: 'personal' };
    await store.saveItem({ ...base, id: 'a1', scope: 'day', scopeKey: '2026-12-14', text: 'Call home' });
    await store.saveItem({ ...base, id: 'a2', scope: 'global', scopeKey: 'global', text: 'Learn guitar' });
    await store.saveItem({ ...base, id: 'a3', scope: 'global', scopeKey: 'global', text: 'Gone' });
    await store.remove('items', 'a3');
    await waitForPendingWrites(db);
    expect((await store.listAllItems()).map((i) => i.text).sort()).toEqual(['Call home', 'Learn guitar']);
  });

  it('lists every version, oldest first', async () => {
    const { db, store } = storeFor('alice');
    const v = (id, effectiveFrom) => ({ id, updatedAt: 1, deleted: false, effectiveFrom, blocks: [], dayDetails: {} });
    await store.saveSchedule(v('b', '2026-12-21'));
    await store.saveSchedule(v('a', '2026-12-01'));
    await waitForPendingWrites(db);
    expect((await store.listSchedules()).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('saves settings, which the rules accept, and returns the newest', async () => {
    const { db, store, errors } = storeFor('alice');
    expect(await store.getSettings()).toBeNull();
    await store.saveSettings({ id: 's1', deleted: false, updatedAt: 0, quietHours: { on: true, from: '22:00', to: '07:00' } });
    await waitForPendingWrites(db);
    expect(errors).toEqual([]);
    expect((await store.getSettings()).quietHours).toEqual({ on: true, from: '22:00', to: '07:00' });
  });

  it('saves a day plan (RT-54), which the rules accept, and lists it by date', async () => {
    const { db, store, errors } = storeFor('alice');
    await store.saveDayPlan({ id: 'day_2026-12-14', deleted: false, updatedAt: 0, date: '2026-12-14', times: { gym: { start: '18:00', end: '19:00' } } });
    await waitForPendingWrites(db);
    expect(errors).toEqual([]);
    expect(await store.listDayPlans('2026-12-15', '2026-12-20')).toEqual([]);
    expect((await store.listDayPlans('2026-12-14', '2026-12-14'))[0].times.gym).toEqual({ start: '18:00', end: '19:00' });
  });

  it('saves a fired notification (RT-71), which the rules accept, and lists it by date', async () => {
    const { db, store, errors } = storeFor('alice');
    await store.saveNotification({ id: 'n_1_2', deleted: false, updatedAt: 0, date: '2026-12-14', at: 2, kind: 'reminder', title: 'Gym starts now', body: '', read: false });
    await waitForPendingWrites(db);
    expect(errors).toEqual([]);
    expect((await store.listNotifications('2026-12-14', '2026-12-14'))[0]).toMatchObject({ title: 'Gym starts now', read: false });
  });

  it('saves a remark on the done mark, which the rules accept', async () => {
    const { db, store, errors } = storeFor('alice');
    await store.setBlockStatus('2026-12-14', 'gym', 'done', 'Felt strong');
    await waitForPendingWrites(db);
    expect(errors).toEqual([]);
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ status: 'done', remark: 'Felt strong' });
  });

  it('saves a whole mark with file references (RT-82), which the rules accept', async () => {
    const { db, store, errors } = storeFor('alice');
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    const [log] = await store.listBlockLogs('2026-12-14', '2026-12-14');
    const file = { id: 'f1', name: 'form.png', type: 'image/png', size: 9, addedAt: 1 };
    await store.saveBlockLog({ ...log, remark: 'New PR', attachments: [file] });
    await waitForPendingWrites(db);
    expect(errors).toEqual([]);
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14'))[0]).toMatchObject({ remark: 'New PR', attachments: [file] });
  });

  it('keeps objective ticks per block and day', async () => {
    const { db, store } = storeFor('alice');
    await store.setBlockChecks('2026-12-14', 'gym', ['o1', 's1']);
    await store.setBlockChecks('2026-12-14', 'gym', ['o1']);
    await store.setBlockChecks('2026-12-15', 'gym', ['o2']);
    await waitForPendingWrites(db);
    const today = await store.listBlockChecks('2026-12-14');
    expect(today.map((c) => [c.blockKey, c.checked])).toEqual([['gym', ['o1']]]);
    await expect(getDocs(collection(storeFor('bob').db, 'users', 'alice', 'blockChecks'))).rejects.toMatchObject(denied);
  });

  it('tells subscribers about changes, but not about the data already there', async () => {
    const { db, store } = storeFor('alice');
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await waitForPendingWrites(db);
    const cb = jest.fn();
    const stop = store.subscribe('blockLogs', cb);
    await new Promise((r) => setTimeout(r, 300));
    expect(cb).not.toHaveBeenCalled();

    await store.setBlockStatus('2026-12-14', 'run', 'done');
    await new Promise((r) => setTimeout(r, 300));
    expect(cb).toHaveBeenCalled();
    stop();
  });
});

describe('export and import (RT-27)', () => {
  it('lists every live record and puts records back, which the rules accept', async () => {
    const { db, store, errors } = storeFor('alice');
    await store.putRecords('goals', [{ id: 'g1', updatedAt: 5, deleted: false, horizon: 'year', text: 'Run' }]);
    await store.saveGoal({ id: 'g2', updatedAt: 1, deleted: true, horizon: 'year', text: 'Gone' });
    await waitForPendingWrites(db);
    expect((await store.listRecords('goals')).map((g) => g.id)).toEqual(['g1']);
    expect(errors).toEqual([]);
  });
});

describe('security rules', () => {
  it('stops a user reading or writing another user’s data', async () => {
    const alice = storeFor('alice');
    await alice.store.setBlockStatus('2026-12-14', 'gym', 'done');
    await waitForPendingWrites(alice.db);

    const bob = clientFor('bob');
    await expect(getDocs(collection(bob, 'users', 'alice', 'blockLogs'))).rejects.toMatchObject(denied);
    await expect(setDoc(doc(bob, 'users', 'alice', 'blockLogs', 'x'), { id: 'x', updatedAt: 1, deleted: false }))
      .rejects.toMatchObject(denied);
  });

  it('stops a signed-out client entirely', async () => {
    const anon = clientFor(null);
    await expect(getDocs(collection(anon, 'users', 'alice', 'blockLogs'))).rejects.toMatchObject(denied);
  });

  it('only allows the app’s collections, and records with id, updatedAt and deleted', async () => {
    const db = clientFor('alice');
    await expect(setDoc(doc(db, 'users', 'alice', 'other', 'x'), { id: 'x', updatedAt: 1, deleted: false }))
      .rejects.toMatchObject(denied);
    await expect(setDoc(doc(db, 'users', 'alice', 'items', 'x'), { id: 'y', updatedAt: 1, deleted: false }))
      .rejects.toMatchObject(denied);
    await expect(setDoc(doc(db, 'users', 'alice', 'items', 'x'), { id: 'x', deleted: false }))
      .rejects.toMatchObject(denied);
  });

  it('lets only the owner delete, for deleting the account (RT-28)', async () => {
    const { db, store } = storeFor('alice');
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await waitForPendingWrites(db);
    const bob = clientFor('bob');
    await expect(deleteDoc(doc(bob, 'users', 'alice', 'blockLogs', '2026-12-14_gym'))).rejects.toMatchObject(denied);
    await expect(deleteDoc(doc(clientFor(null), 'users', 'alice', 'blockLogs', '2026-12-14_gym'))).rejects.toMatchObject(denied);
    await deleteDoc(doc(db, 'users', 'alice', 'blockLogs', '2026-12-14_gym'));
  });

  it('deletes every record of the account and nobody else’s (RT-28)', async () => {
    const { db, store } = storeFor('alice');
    const other = storeFor('bob');
    await store.ensureSchedule('2026-12-14', SEED);
    await store.setBlockStatus('2026-12-14', 'gym', 'done');
    await store.saveSettings({ id: 's', deleted: false, updatedAt: 1, profile: { name: 'A' } });
    await other.store.ensureSchedule('2026-12-14', SEED);
    await waitForPendingWrites(db);
    await waitForPendingWrites(other.db);
    await store.deleteAll();
    for (const c of ['scheduleVersions', 'blockLogs', 'settings']) expect((await getDocs(collection(db, 'users', 'alice', c))).size).toBe(0);
    expect((await getDocs(collection(other.db, 'users', 'bob', 'scheduleVersions'))).size).toBe(1);
  });

  it('keeps the newer change: an older offline edit is refused and reported', async () => {
    const { db, store, errors } = storeFor('alice');
    const ref = doc(db, 'users', 'alice', 'items', 'i1');
    const item = { id: 'i1', deleted: false, kind: 'task', scope: 'global', scopeKey: 'global', done: false };

    // The newer edit reaches the server first...
    await setDoc(ref, { ...item, text: 'newer', updatedAt: 2000 });
    // ...then an edit made earlier offline arrives late.
    await expect(setDoc(ref, { ...item, text: 'older', updatedAt: 1000 })).rejects.toMatchObject(denied);
    expect((await getDoc(ref)).data().text).toBe('newer');

    // Through the store, the refusal goes to onError instead of hanging the UI.
    const realNow = Date.now;
    Date.now = () => 1000;
    try {
      await store.saveItem({ ...item, text: 'older', updatedAt: 1000 });
      await waitForPendingWrites(db);
    } finally {
      Date.now = realNow;
    }
    expect(errors).toEqual([expect.objectContaining(denied)]);
  });
});
