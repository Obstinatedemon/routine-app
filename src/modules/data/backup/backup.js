// @ts-check
// Export all data as one JSON file and import it back (RT-27, FR-21).
// Photos and documents kept on the phone (RT-82) are not in the file; the
// profile photo is, as it lives in Settings.
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { COLLECTIONS } from 'data/store';
import { WEEK, editedVersion } from 'data/model';

const APP = 'routine';
const VERSION = 1;

/**
 * Everything in the account, ready to save as a file.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
export async function exportData(store, now) {
  /** @type {Record<string, any[]>} */
  const data = {};
  for (const c of COLLECTIONS) data[c] = await store.listRecords(c);
  return { app: APP, version: VERSION, exportedAt: now.getTime(), data };
}

/**
 * Reads an export file. Throws with a message for the owner if it isn't one.
 * @param {string} text
 * @returns {{ data: Record<string, any[]>, counts: Record<string, number>, total: number }}
 */
export function readBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a Routine export.');
  }
  if (!parsed || parsed.app !== APP || typeof parsed.data !== 'object' || !parsed.data) throw new Error('That file isn’t a Routine export.');
  if (parsed.version > VERSION) throw new Error('That export comes from a newer version of Routine. Update the app first.');
  /** @type {Record<string, any[]>} */
  const data = {};
  /** @type {Record<string, number>} */
  const counts = {};
  let total = 0;
  for (const c of COLLECTIONS) {
    const list = Array.isArray(parsed.data[c]) ? parsed.data[c] : [];
    const good = list.filter((r) => r && typeof r.id === 'string' && r.id && !r.deleted)
      .map((r) => ({ ...r, deleted: false, updatedAt: Number(r.updatedAt) || 0 }));
    data[c] = good;
    counts[c] = good.length;
    total += good.length;
  }
  if (!total) throw new Error('That export has nothing in it.');
  return { data, counts, total };
}

/**
 * Puts an export into the account. Records with the same id are replaced;
 * everything else stays.
 * @param {import('data/store').Store} store
 * @param {Record<string, any[]>} data  from readBackup()
 */
export async function importData(store, data) {
  for (const c of COLLECTIONS) if (data[c] && data[c].length) await store.putRecords(c, data[c]);
}

/** "routine-backup-2026-12-15.json" @param {string} dateKey */
export const backupName = (dateKey) => `routine-backup-${dateKey}.json`;

/**
 * Saves the export: to Documents on Android, as a download in a browser.
 * Returns where it went, for the message.
 * @param {string} name
 * @param {object} backup
 */
export async function saveBackup(name, backup) {
  const text = JSON.stringify(backup);
  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({ path: name, data: text, directory: Directory.Documents, encoding: Encoding.UTF8 });
    return `Documents/${name}`;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return `your Downloads (${name})`;
}

// ---- The timetable as a file (RT-72, FR-46) ----

const TIMETABLE = 'timetable';
const TIMETABLE_VERSION = 1;

/**
 * The whole timetable with its version history; no logs, tasks or account details.
 * @param {import('data/store').Store} store
 * @param {Date} now
 */
export async function exportTimetable(store, now) {
  const versions = (await store.listSchedules()).map(({ effectiveFrom, blocks, dayDetails }) => ({ effectiveFrom, blocks, dayDetails }));
  return { app: APP, kind: TIMETABLE, version: TIMETABLE_VERSION, exportedAt: now.getTime(), versions };
}

/** "routine-timetable-2026-12-15.json" @param {string} dateKey */
export const timetableName = (dateKey) => `routine-timetable-${dateKey}.json`;

/**
 * Reads a timetable file: its newest version's blocks, checked. Throws with a
 * message for the owner if the file can't be used.
 * @param {string} text
 * @returns {{ blocks: import('data/model').Block[], dayDetails: Record<string, string> }}
 */
export function readTimetable(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a Routine timetable.');
  }
  if (!parsed || parsed.app !== APP || parsed.kind !== TIMETABLE || !Array.isArray(parsed.versions)) {
    throw new Error('That file isn’t a Routine timetable.');
  }
  if (parsed.version > TIMETABLE_VERSION) throw new Error('That timetable comes from a newer version of Routine. Update the app first.');
  const latest = [...parsed.versions].filter((v) => v && Array.isArray(v.blocks))
    .sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom))).pop();
  if (!latest || !latest.blocks.length) throw new Error('That timetable has no blocks.');
  const ok = (b) => b && typeof b.key === 'string' && b.key && typeof b.title === 'string' && /^\d\d:\d\d$/.test(b.start)
    && Array.isArray(b.days);
  if (!latest.blocks.every(ok)) throw new Error('That timetable has a block without a name, key, start time or days.');
  return { blocks: latest.blocks, dayDetails: latest.dayDetails && typeof latest.dayDetails === 'object' ? latest.dayDetails : {} };
}

/**
 * What the import holds, and what it changes against the current timetable.
 * @param {import('data/model').Block[]} blocks  from the file
 * @param {import('data/model').Block[]} current  in effect now
 */
export function timetablePreview(blocks, current) {
  const byDay = WEEK.map((w) => `${w.short} ${blocks.filter((b) => b.days.includes(w.day)).length}`).join(' · ');
  const keys = new Set(current.map((b) => b.key));
  const fileKeys = new Set(blocks.map((b) => b.key));
  const added = blocks.filter((b) => !keys.has(b.key)).map((b) => b.title);
  const removed = current.filter((b) => !fileKeys.has(b.key)).map((b) => b.title);
  const changed = blocks.filter((b) => {
    const c = current.find((x) => x.key === b.key);
    return c && JSON.stringify({ ...c, id: 0 }) !== JSON.stringify({ ...b, id: 0 });
  }).map((b) => b.title);
  return { count: blocks.length, byDay, added, removed, changed };
}

/**
 * Saves the file's timetable as a new version from a date; earlier days keep
 * theirs. Blocks keep their keys, so logs and streaks carry on.
 * @param {import('data/store').Store} store
 * @param {{ blocks: import('data/model').Block[], dayDetails: Record<string, string> }} file
 * @param {string} from  dateKey() the import starts on
 */
export async function importTimetable(store, file, from) {
  const current = await store.getSchedule(from);
  const blocks = file.blocks.map((b) => ({ ...b, id: b.id || crypto.randomUUID() }));
  const base = current || { id: '', effectiveFrom: '', blocks: [], dayDetails: {}, updatedAt: 0, deleted: false };
  const version = { ...editedVersion(/** @type {any} */ (base), blocks, from), dayDetails: file.dayDetails };
  await store.saveSchedule(version);
  return version;
}
