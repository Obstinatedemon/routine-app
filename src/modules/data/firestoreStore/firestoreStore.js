// @ts-check
// Firestore adapter for the store interface in data/store. Components never
// import this: they call getStore(), which decides which adapter to use.
//
// Each user's data lives under users/{uid}/{collection}/{id}, one document per
// record, with the same fields as the local store (id, updatedAt, deleted).
import { collection, doc, getDocs, onSnapshot, query, setDoc, where, writeBatch } from 'firebase/firestore';
import { blockLogId } from 'data/model';
import { COLLECTIONS, ensureScheduleIn } from 'data/store';

/** @typedef {import('data/store').Store} Store */
/** @typedef {import('data/store').Collection} Collection */

/**
 * @param {import('firebase/firestore').Firestore} db
 * @param {string} uid  the signed-in user; security rules only allow their own path
 * @param {{ onError?: (error: unknown) => void }} [options]
 * @returns {Store}
 */
export function createFirestoreStore(db, uid, { onError = defaultOnError } = {}) {
  /** @param {Collection} c */
  const col = (c) => collection(db, 'users', uid, c);

  /**
   * Firestore puts a write in its local cache at once, so reads and listeners
   * see it straight away, but the promise only settles when the server
   * confirms. Waiting would hang every save while offline, so we return as
   * soon as the write is queued and report a rejection (for example a stale
   * edit refused by the newer-change-wins rule) through onError.
   * @param {Promise<void>} pending
   */
  const queued = (pending) => {
    pending.catch(onError);
  };

  /** Upsert with a fresh updatedAt: the security rules keep the newer change. */
  /** @param {Collection} c @param {{ id: string }} rec */
  const upsert = (c, rec) => queued(setDoc(doc(col(c), rec.id), { ...rec, updatedAt: Date.now() }));

  /** @param {import('firebase/firestore').QuerySnapshot} snap */
  const live = (snap) => snap.docs.map((d) => /** @type {any} */ (d.data())).filter((r) => !r.deleted);

  return {
    async getSchedule(date) {
      // A user has only a handful of versions, so filtering here needs no index.
      return live(await getDocs(col('scheduleVersions')))
        .filter((v) => v.effectiveFrom <= date)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null;
    },
    async listSchedules() {
      return live(await getDocs(col('scheduleVersions'))).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
    },
    async ensureSchedule(today, starter) {
      return ensureScheduleIn(this, today, starter);
    },
    async saveSchedule(v) {
      upsert('scheduleVersions', v);
    },
    async setBlockStatus(date, blockKey, status, remark) {
      const id = blockLogId(date, blockKey);
      if (status === null) return this.remove('blockLogs', id);
      upsert('blockLogs', { id, deleted: false, date, blockKey, status, at: Date.now(), ...(remark ? { remark } : {}) });
    },
    async saveBlockLog(log) {
      upsert('blockLogs', log);
    },
    async listBlockLogs(from, to) {
      const q = query(col('blockLogs'), where('date', '>=', from), where('date', '<=', to));
      return live(await getDocs(q));
    },
    async listBlockChecks(date) {
      return live(await getDocs(query(col('blockChecks'), where('date', '==', date))));
    },
    async setBlockChecks(date, blockKey, checked) {
      upsert('blockChecks', { id: blockLogId(date, blockKey), deleted: false, date, blockKey, checked });
    },
    async listItems(scope, scopeKey) {
      const q = query(col('items'), where('scope', '==', scope), where('scopeKey', '==', scopeKey));
      return live(await getDocs(q));
    },
    async listBlockItems(date) {
      // Two equality filters: Firestore serves this without a composite index.
      const q = query(col('items'), where('scope', '==', 'block'), where('date', '==', date));
      return live(await getDocs(q));
    },
    async saveItem(item) {
      upsert('items', item);
    },
    async listGoals(horizon) {
      return live(await getDocs(query(col('goals'), where('horizon', '==', horizon))));
    },
    async saveGoal(goal) {
      upsert('goals', goal);
    },
    async getSettings() {
      return live(await getDocs(col('settings'))).sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    },
    async listDatedItems(from, to) {
      const q = query(col('items'), where('date', '>=', from), where('date', '<=', to));
      return live(await getDocs(q));
    },
    async listRecords(c) {
      return live(await getDocs(col(c)));
    },
    async putRecords(c, records) {
      records.forEach((r) => upsert(c, r));
    },
    async deleteAll() {
      // Deleting the account (RT-28): every document, in batches of up to 400.
      // Waits for the server, so the account is only removed once its data is gone.
      for (const c of COLLECTIONS) {
        const snap = await getDocs(col(c));
        for (let i = 0; i < snap.docs.length; i += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }
    },
    async listAllItems() {
      // Search (RT-22) reads every task once when its screen opens.
      return live(await getDocs(col('items')));
    },
    async listDayPlans(from, to) {
      const q = query(col('dayPlans'), where('date', '>=', from), where('date', '<=', to));
      return live(await getDocs(q));
    },
    async saveDayPlan(plan) {
      upsert('dayPlans', plan);
    },
    async listNotifications(from, to) {
      const q = query(col('notifications'), where('date', '>=', from), where('date', '<=', to));
      return live(await getDocs(q));
    },
    async saveNotification(n) {
      upsert('notifications', n);
    },
    async listMeetings(from, to) {
      const q = query(col('meetings'), where('date', '>=', from), where('date', '<=', to));
      return live(await getDocs(q));
    },
    async saveMeeting(m) {
      upsert('meetings', m);
    },
    async saveSettings(settings) {
      upsert('settings', settings);
    },
    async remove(collectionName, id) {
      // Soft delete: other devices need to learn about it. Merge keeps the
      // record's other fields; a record that never existed stays a deleted stub.
      queued(setDoc(doc(col(collectionName), id), { id, deleted: true, updatedAt: Date.now() }, { merge: true }));
    },
    subscribe(collectionName, cb) {
      // The first snapshot is the data already loaded; only later changes matter.
      let first = true;
      return onSnapshot(col(collectionName), () => {
        if (first) {
          first = false;
          return;
        }
        cb();
      }, onError);
    }
  };
}

/** @param {unknown} error */
function defaultOnError(error) {
  console.error('Routine: a change could not be saved', error);
}
