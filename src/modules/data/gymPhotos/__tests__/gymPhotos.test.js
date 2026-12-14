import { deleteFile, fileBase64, saveFile } from 'data/files';
import { addGymPhoto, listGymPhotos, photoParts, photoSets, removeGymPhoto } from 'data/gymPhotos';

jest.mock('data/files', () => {
  let n = 0;
  return {
    saveFile: jest.fn(async (f) => ({ id: `f${++n}`, name: f.name, type: f.type, size: f.size, addedAt: n })),
    deleteFile: jest.fn(async () => {}),
    fileBase64: jest.fn(async (ref) => (ref.id === 'gone' ? '' : `b64-${ref.id}`))
  };
});

const day = (d) => new Date(2026, 11, d, 18);
const photo = (name) => new File(['x'], name, { type: 'image/jpeg' });

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
});

describe('gym progress photos (RT-68)', () => {
  it('keeps photos and their list on this phone only, one per pose a day', async () => {
    await addGymPhoto(photo('a.jpg'), 'front', day(7));
    await addGymPhoto(photo('b.jpg'), 'back', day(14));
    const first = await addGymPhoto(photo('c.jpg'), 'front', day(14));
    const again = await addGymPhoto(photo('d.jpg'), 'front', day(14));
    expect(deleteFile).toHaveBeenCalledWith(first.ref);
    expect(saveFile).toHaveBeenCalledTimes(4);
    const sets = photoSets(listGymPhotos());
    expect(sets.map((s) => [s.date, s.photos.map((p) => p.pose)])).toEqual([['2026-12-14', ['front', 'back']], ['2026-12-07', ['front']]]);
    expect(sets[0].photos[0].id).toBe(again.id);
    expect(JSON.parse(localStorage.getItem('routine:gymPhotos'))).toHaveLength(3);
  });

  it('takes only photos, and removes a photo with its file', async () => {
    await expect(addGymPhoto(new File(['x'], 'a.pdf', { type: 'application/pdf' }), 'side', day(14))).rejects.toThrow('Choose a photo.');
    const p = await addGymPhoto(photo('a.jpg'), 'side', day(14));
    await removeGymPhoto(p.id);
    expect(deleteFile).toHaveBeenCalledWith(p.ref);
    expect(listGymPhotos()).toEqual([]);
  });

  it('turns photos into image parts, skipping ones not on this phone', async () => {
    const parts = await photoParts([
      { id: 'a', date: '2026-12-14', pose: 'front', ref: { id: 'a', type: 'image/png' } },
      { id: 'gone', date: '2026-12-14', pose: 'side', ref: { id: 'gone', type: 'image/png' } }
    ]);
    expect(parts).toEqual([{ mimeType: 'image/png', data: 'b64-a' }]);
    expect(fileBase64).toHaveBeenCalledTimes(2);
  });
});
