// @ts-check
// The store: the ONLY thing the UI talks to for data.
// Think of it as your Selector + Service layer. Today it is backed by
// localStorage; in step 2 we add a Firestore adapter with the same methods,
// and later a FastAPI/Postgres one. Components never change.
import { blockLogId, ensureBlockIds, newRecord } from 'data/model';

/** @typedef {'scheduleVersions' | 'blockLogs' | 'blockChecks' | 'items' | 'goals' | 'settings' | 'dayPlans' | 'notifications' | 'meetings' | 'aiLog' | 'aiReports'} Collection */

/** @type {Collection[]} Every collection, for deleting the account (RT-28). */
export const COLLECTIONS = ['scheduleVersions', 'blockLogs', 'blockChecks', 'items', 'goals', 'settings', 'dayPlans', 'notifications', 'meetings', 'aiLog', 'aiReports'];

/**
 * The contract every adapter must implement. All methods are async,
 * because the real backends (Firestore, an HTTP API) are.
 * @typedef {{
 *   getSchedule(date: string): Promise<import('data/model').ScheduleVersion | null>,
 *   ensureSchedule(today: string, starter?: Pick<import('data/model').ScheduleVersion, 'effectiveFrom' | 'blocks' | 'dayDetails'>): Promise<import('data/model').ScheduleVersion | null>,
 *   saveSchedule(v: import('data/model').ScheduleVersion): Promise<void>,
 *   listSchedules(): Promise<import('data/model').ScheduleVersion[]>,
 *   setBlockStatus(date: string, blockKey: string, status: 'done' | 'skipped' | null, remark?: string): Promise<void>,
 *   saveBlockLog(log: import('data/model').BlockLog): Promise<void>,
 *   listBlockLogs(from: string, to: string): Promise<import('data/model').BlockLog[]>,
 *   listBlockChecks(date: string): Promise<import('data/model').BlockChecks[]>,
 *   setBlockChecks(date: string, blockKey: string, checked: string[]): Promise<void>,
 *   listItems(scope: string, scopeKey: string): Promise<import('data/model').Item[]>,
 *   listBlockItems(date: string): Promise<import('data/model').Item[]>,
 *   saveItem(item: import('data/model').Item): Promise<void>,
 *   listDatedItems(from: string, to: string): Promise<import('data/model').Item[]>,
 *   listAllItems(): Promise<import('data/model').Item[]>,
 *   listGoals(horizon: string): Promise<import('data/model').Goal[]>,
 *   saveGoal(goal: import('data/model').Goal): Promise<void>,
 *   getSettings(): Promise<import('data/model').Settings | null>,
 *   saveSettings(settings: import('data/model').Settings): Promise<void>,
 *   listDayPlans(from: string, to: string): Promise<import('data/model').DayPlan[]>,
 *   saveDayPlan(plan: import('data/model').DayPlan): Promise<void>,
 *   listNotifications(from: string, to: string): Promise<import('data/model').AppNotification[]>,
 *   saveNotification(n: import('data/model').AppNotification): Promise<void>,
 *   listMeetings(from: string, to: string): Promise<import('data/meetings').Meeting[]>,
 *   saveMeeting(m: import('data/meetings').Meeting): Promise<void>,
 *   remove(collection: Collection, id: string): Promise<void>,
 *   deleteAll(): Promise<void>,
 *   listRecords(collection: Collection): Promise<Record<string, any>[]>,
 *   putRecords(collection: Collection, records: Record<string, any>[]): Promise<void>,
 *   subscribe(collection: Collection, cb: () => void): () => void
 * }} Store
 */

/** Later than any real date: getSchedule(FAR_FUTURE) finds any version at all. */
const FAR_FUTURE = '9999-12-31';

/**
 * Shared by every adapter. First run saves the starter timetable as the first
 * version, with a real UUID and row ids, effective from its own date or today
 * if earlier. With no starter a new account gets an empty timetable from today
 * (RT-47), so edits have a version to build on. Older data may have rows
 * without ids: add them once.
 * @param {Pick<Store, 'getSchedule' | 'saveSchedule'>} store
 * @param {string} today
 * @param {Pick<import('data/model').ScheduleVersion, 'effectiveFrom' | 'blocks' | 'dayDetails'>} [starter]
 */
export async function ensureScheduleIn(store, today, starter = { effectiveFrom: today, blocks: [], dayDetails: {} }) {
  if (!(await store.getSchedule(FAR_FUTURE))) {
    const first = ensureBlockIds(/** @type {import('data/model').ScheduleVersion} */ (newRecord({
      effectiveFrom: today < starter.effectiveFrom ? today : starter.effectiveFrom,
      blocks: starter.blocks,
      dayDetails: starter.dayDetails
    })));
    await store.saveSchedule(first);
    return first;
  }
  const current = await store.getSchedule(today);
  if (!current) return null;
  const fixed = ensureBlockIds(current);
  if (fixed !== current) await store.saveSchedule(fixed);
  return fixed;
}

/**
 * localStorage adapter. Good enough for step 1 on one device.
 * @param {string} ns  key prefix, so dev and prod data never mix
 * @returns {Store}
 */
export function createLocalStore(ns = 'routine') {
  /** @type {Record<string, Set<() => void>>} */
  const listeners = {};

  /** @param {Collection} c */
  const read = (c) => {
    try {
      return /** @type {Record<string, any>} */ (JSON.parse(localStorage.getItem(`${ns}:${c}`) || '{}'));
    } catch {
      return {};
    }
  };

  /** @param {Collection} c @param {Record<string, any>} rows */
  const write = (c, rows) => {
    localStorage.setItem(`${ns}:${c}`, JSON.stringify(rows));
    (listeners[c] || new Set()).forEach((cb) => cb());
  };

  /** Upsert with a fresh updatedAt: newest write wins across devices later. */
  /** @param {Collection} c @param {{ id: string }} rec */
  const upsert = (c, rec) => {
    const rows = read(c);
    rows[rec.id] = { ...rec, updatedAt: Date.now() };
    write(c, rows);
  };

  /** @param {Collection} c */
  const live = (c) => Object.values(read(c)).filter((r) => !r.deleted);

  return {
    async getSchedule(date) {
      // Latest version whose effectiveFrom is on or before the date.
      return live('scheduleVersions')
        .filter((v) => v.effectiveFrom <= date)
        .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] || null;
    },
    async ensureSchedule(today, starter) {
      return ensureScheduleIn(this, today, starter);
    },
    async saveSchedule(v) {
      upsert('scheduleVersions', v);
    },
    async listSchedules() {
      return live('scheduleVersions').sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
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
      return live('blockLogs').filter((l) => l.date >= from && l.date <= to);
    },
    async listBlockChecks(date) {
      return live('blockChecks').filter((c) => c.date === date);
    },
    async setBlockChecks(date, blockKey, checked) {
      upsert('blockChecks', { id: blockLogId(date, blockKey), deleted: false, date, blockKey, checked });
    },
    async listItems(scope, scopeKey) {
      return live('items').filter((i) => i.scope === scope && i.scopeKey === scopeKey);
    },
    async listBlockItems(date) {
      return live('items').filter((i) => i.scope === 'block' && i.date === date);
    },
    async listDatedItems(from, to) {
      return live('items').filter((i) => i.date && i.date >= from && i.date <= to);
    },
    async listAllItems() {
      return live('items');
    },
    async saveItem(item) {
      upsert('items', item);
    },
    async listGoals(horizon) {
      return live('goals').filter((g) => g.horizon === horizon);
    },
    async saveGoal(goal) {
      upsert('goals', goal);
    },
    async getSettings() {
      return live('settings').sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    },
    async listDayPlans(from, to) {
      return live('dayPlans').filter((p) => p.date >= from && p.date <= to);
    },
    async saveDayPlan(plan) {
      upsert('dayPlans', plan);
    },
    async listNotifications(from, to) {
      return live('notifications').filter((n) => n.date >= from && n.date <= to);
    },
    async saveNotification(n) {
      upsert('notifications', n);
    },
    async listMeetings(from, to) {
      return live('meetings').filter((m) => m.date >= from && m.date <= to);
    },
    async saveMeeting(m) {
      upsert('meetings', m);
    },
    async saveSettings(settings) {
      upsert('settings', settings);
    },
    async listRecords(c) {
      // Export (RT-27): every live record of a collection, as stored.
      return live(c);
    },
    async putRecords(c, records) {
      // Import (RT-27): each record as it is, under its own id.
      const rows = read(c);
      records.forEach((r) => { rows[r.id] = { ...r, updatedAt: Date.now() }; });
      write(c, rows);
    },
    async deleteAll() {
      // Deleting the account (RT-28): every record goes, not a soft delete.
      COLLECTIONS.forEach((c) => {
        localStorage.removeItem(`${ns}:${c}`);
        (listeners[c] || new Set()).forEach((cb) => cb());
      });
    },
    async remove(collection, id) {
      // Soft delete, like IsDeleted: other devices need to learn about the delete.
      const rows = read(collection);
      if (rows[id]) {
        rows[id] = { ...rows[id], deleted: true, updatedAt: Date.now() };
        write(collection, rows);
      }
    },
    subscribe(collection, cb) {
      (listeners[collection] ||= new Set()).add(cb);
      return () => listeners[collection].delete(cb);
    }
  };
}

/**
 * First sign-in: copy what this device saved before signing in (the local
 * store under `ns`) into the account. Only when the account has no timetable
 * yet, so a second device never mixes its own starter data into an account
 * that already has data. Deleted records stay behind. The local copy is left
 * as it was.
 * @param {Store} target  the account's store
 * @param {string} [ns]
 * @returns {Promise<boolean>} true if anything was copied
 */
export async function moveLocalInto(target, ns = 'routine') {
  const local = createLocalStore(ns);
  if (!(await local.getSchedule(FAR_FUTURE)) || (await target.getSchedule(FAR_FUTURE))) return false;
  /** @param {Collection} c */
  const live = (c) => {
    try {
      return Object.values(JSON.parse(localStorage.getItem(`${ns}:${c}`) || '{}')).filter((r) => !r.deleted);
    } catch {
      return [];
    }
  };
  for (const v of live('scheduleVersions')) await target.saveSchedule(v);
  for (const l of live('blockLogs')) await target.saveBlockLog(/** @type {any} */ (l));
  for (const c of live('blockChecks')) await target.setBlockChecks(c.date, c.blockKey, c.checked);
  for (const i of live('items')) await target.saveItem(i);
  for (const g of live('goals')) await target.saveGoal(g);
  for (const s of live('settings')) await target.saveSettings(/** @type {any} */ (s));
  for (const p of live('dayPlans')) await target.saveDayPlan(/** @type {any} */ (p));
  for (const n of live('notifications')) await target.saveNotification(/** @type {any} */ (n));
  return true;
}

/** @type {Store | null} */
let instance = null;

/** One place decides which adapter the whole app uses. */
export function getStore() {
  return (instance ||= createLocalStore());
}

/**
 * Switch adapters: data/auth uses the Firestore store while someone is signed
 * in. null goes back to the local store. Only call it while no screen holds
 * a subscription, as the shell does around sign-in and sign-out.
 * @param {Store | null} store
 */
export function setStore(store) {
  instance = store;
}
