// @ts-check
// Gym progress photos (RT-68). "Keep body photos on this phone" is on, and for
// now always on: the photos and even their list stay on this device, never
// in the cloud (a smaller cloud copy is RT-100). They only leave the phone for
// an AI comparison the owner starts, with "Analyse with AI" switched on.
import { dateKey } from 'data/model';
import { deleteFile, fileBase64, saveFile } from 'data/files';

/** @typedef {'front' | 'side' | 'back'} Pose */
/** @typedef {{ id: string, date: string, pose: Pose, ref: import('data/files').FileRef }} GymPhoto */

export const POSES = [
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
  { id: 'back', label: 'Back' }
];

const KEY = 'routine:gymPhotos';

/** @returns {GymPhoto[]} newest first */
export function listGymPhotos() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(list) ? list.sort((a, b) => b.date.localeCompare(a.date) || b.ref.addedAt - a.ref.addedAt) : [];
  } catch {
    return [];
  }
}

/** @param {GymPhoto[]} list */
const keep = (list) => localStorage.setItem(KEY, JSON.stringify(list));

/**
 * Keep a photo on this phone; a new photo of the same pose that day replaces the old one.
 * @param {File} file
 * @param {Pose} pose
 * @param {Date} now
 */
export async function addGymPhoto(file, pose, now) {
  if (!/^image\//.test(file.type)) throw new Error('Choose a photo.');
  const date = dateKey(now);
  const ref = await saveFile(file);
  const list = listGymPhotos();
  const old = list.find((p) => p.date === date && p.pose === pose);
  if (old) await deleteFile(old.ref);
  /** @type {GymPhoto} */
  const photo = { id: ref.id, date, pose, ref };
  keep([photo, ...list.filter((p) => p !== old)]);
  return photo;
}

/** @param {string} id */
export async function removeGymPhoto(id) {
  const list = listGymPhotos();
  const photo = list.find((p) => p.id === id);
  if (photo) await deleteFile(photo.ref);
  keep(list.filter((p) => p.id !== id));
}

/**
 * Photos grouped by day, newest first, in front, side, back order.
 * @param {GymPhoto[]} list
 * @returns {{ date: string, photos: GymPhoto[] }[]}
 */
export function photoSets(list) {
  const order = POSES.map((p) => p.id);
  /** @type {Map<string, GymPhoto[]>} */
  const byDate = new Map();
  for (const p of list) byDate.set(p.date, [...(byDate.get(p.date) || []), p]);
  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, photos]) => ({ date, photos: photos.sort((a, b) => order.indexOf(a.pose) - order.indexOf(b.pose)) }));
}

/**
 * The photos as image parts for an AI comparison.
 * @param {GymPhoto[]} photos
 */
export async function photoParts(photos) {
  const parts = [];
  for (const p of photos) {
    const data = await fileBase64(p.ref);
    if (data) parts.push({ mimeType: p.ref.type || 'image/jpeg', data });
  }
  return parts;
}
