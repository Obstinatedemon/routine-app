// @ts-check
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { FileViewer } from '@capacitor/file-viewer';

/**
 * Photos and documents attached to a block (RT-82) stay on this phone: they
 * are never uploaded. The app keeps them in its own storage, so uninstalling
 * the app removes them. Records only hold a reference (id, name, type, size),
 * which syncs like everything else; another device shows the file as missing.
 * On Android the files live in the app's data folder; in a browser, in IndexedDB.
 */

/** @typedef {{ id: string, name: string, type: string, size: number, addedAt: number }} FileRef */

/** The biggest file that can be attached. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** A remark is short: a line or two. */
export const MAX_REMARK = 500;
/** What the file picker offers: photos, PDFs, office documents and text. */
export const ACCEPT = 'image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv';

const DIR = 'attachments';
const DB = 'routine-files';
const STORE = 'files';

const native = () => Capacitor.isNativePlatform();

/** The file's extension, kept so other apps know what it is. @param {string} name */
export function extOf(name) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
  return m ? `.${m[1].toLowerCase()}` : '';
}

/** @param {FileRef} ref */
const pathOf = (ref) => `${DIR}/${ref.id}${extOf(ref.name)}`;

export const isImage = (/** @type {FileRef} */ ref) => (ref.type || '').startsWith('image/');

/** "2.4 MB", "830 KB". @param {number} bytes */
export function sizeText(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// ---- The browser's store ----

/** @returns {Promise<IDBDatabase>} */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * @param {'readonly' | 'readwrite'} mode
 * @param {(s: IDBObjectStore) => IDBRequest} fn
 */
async function idb(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/**
 * @param {Blob} blob
 * @param {'base64' | 'bytes'} as base64 for the phone's file system, bytes for the browser's store
 * @returns {Promise<any>}
 */
function readBlob(blob, as) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(as === 'bytes' ? r.result : String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    if (as === 'bytes') r.readAsArrayBuffer(blob);
    else r.readAsDataURL(blob);
  });
}

/**
 * Keeps a picked file on this device and returns its reference.
 * Throws an Error with message 'too-big' over MAX_FILE_BYTES.
 * @param {File} file
 * @returns {Promise<FileRef>}
 */
export async function saveFile(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error('too-big');
  const ref = { id: crypto.randomUUID(), name: file.name || 'file', type: file.type || '', size: file.size, addedAt: Date.now() };
  if (native()) {
    await Filesystem.writeFile({ path: pathOf(ref), data: await readBlob(file, 'base64'), directory: Directory.Data, recursive: true });
  } else {
    const bytes = await readBlob(file, 'bytes');
    await idb('readwrite', (s) => s.put({ type: ref.type, bytes }, ref.id));
  }
  return ref;
}

/** The file's location on the phone, or null if it isn't on this device. @param {FileRef} ref */
async function nativeUri(ref) {
  try {
    await Filesystem.stat({ path: pathOf(ref), directory: Directory.Data });
    return (await Filesystem.getUri({ path: pathOf(ref), directory: Directory.Data })).uri;
  } catch {
    return null;
  }
}

/**
 * An address the page can show (a photo's thumbnail), or null when the file
 * was attached on another device.
 * @param {FileRef} ref
 * @returns {Promise<string | null>}
 */
export async function fileUrl(ref) {
  if (native()) {
    const uri = await nativeUri(ref);
    return uri ? Capacitor.convertFileSrc(uri) : null;
  }
  const kept = await idb('readonly', (s) => s.get(ref.id));
  return kept ? URL.createObjectURL(new Blob([kept.bytes], { type: kept.type })) : null;
}

/**
 * Opens the file in another app (Android) or a new tab (browser).
 * Returns false when it isn't on this device.
 * @param {FileRef} ref
 */
export async function openFile(ref) {
  if (native()) {
    const uri = await nativeUri(ref);
    if (!uri) return false;
    await FileViewer.openDocumentFromLocalPath({ path: uri.replace(/^file:\/\//, '') });
    return true;
  }
  const url = await fileUrl(ref);
  if (!url) return false;
  window.open(url, '_blank', 'noopener');
  return true;
}

/**
 * The file's bytes as base64, or '' when it isn't on this device.
 * Used only to send a photo to the AI the owner chose (RT-68).
 * @param {FileRef} ref
 * @returns {Promise<string>}
 */
export async function fileBase64(ref) {
  try {
    if (native()) return String((await Filesystem.readFile({ path: pathOf(ref), directory: Directory.Data })).data || '');
    const kept = await idb('readonly', (s) => s.get(ref.id));
    return kept ? await readBlob(new Blob([kept.bytes], { type: kept.type }), 'base64') : '';
  } catch {
    return '';
  }
}

/** Deletes the file from this device, if it is here. @param {FileRef} ref */
export async function deleteFile(ref) {
  try {
    if (native()) await Filesystem.deleteFile({ path: pathOf(ref), directory: Directory.Data });
    else await idb('readwrite', (s) => s.delete(ref.id));
  } catch {
    // Already gone, or never on this device.
  }
}

// ---- Profile photo (RT-93) ----

/** Side of the square profile photo, in pixels. */
export const PHOTO_PX = 160;

/**
 * A profile photo, cropped square from its centre and shrunk to 160 px as a
 * JPEG data URL (about 10 KB), small enough to keep in the settings record on
 * the free Firestore plan. Rejects a file that is not an image.
 * @param {Blob} file
 * @returns {Promise<string>}
 */
export async function shrinkPhoto(file) {
  if (!(file.type || '').startsWith('image/')) throw new Error('not an image');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_PX;
    canvas.height = PHOTO_PX;
    const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, PHOTO_PX, PHOTO_PX);
    return canvas.toDataURL('image/jpeg', 0.75);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Deleting the account (RT-28): every photo and document kept on this phone. */
export async function deleteAllFiles() {
  try {
    if (Capacitor.isNativePlatform()) await Filesystem.rmdir({ path: DIR, directory: Directory.Data, recursive: true });
    else await idb('readwrite', (s) => s.clear());
  } catch {
    // Nothing stored yet.
  }
}
