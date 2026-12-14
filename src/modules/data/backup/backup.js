// @ts-check
// Export all data as one JSON file and import it back (RT-27, FR-21).
// Photos and documents kept on the phone (RT-82) are not in the file; the
// profile photo is, as it lives in Settings.
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { COLLECTIONS } from 'data/store';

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
