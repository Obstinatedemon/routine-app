import 'fake-indexeddb/auto';
import { Capacitor } from '@capacitor/core';
import { Filesystem } from '@capacitor/filesystem';
import { FileViewer } from '@capacitor/file-viewer';
import { MAX_FILE_BYTES, PHOTO_PX, shrinkPhoto, deleteAllFiles, deleteFile, extOf, fileUrl, isImage, openFile, saveFile, sizeText } from 'data/files';

jest.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: jest.fn(() => false), convertFileSrc: jest.fn((u) => `https://localhost/_capacitor_file_${u}`) }
}));
jest.mock('@capacitor/filesystem', () => {
  const mockFiles = new Map();
  return {
    Directory: { Data: 'DATA' },
    Filesystem: {
      mockFiles,
      writeFile: jest.fn(async ({ path, data }) => { mockFiles.set(path, data); return { uri: `file:///data/${path}` }; }),
      stat: jest.fn(async ({ path }) => { if (!mockFiles.has(path)) throw new Error('missing'); return {}; }),
      getUri: jest.fn(async ({ path }) => ({ uri: `file:///data/${path}` })),
      deleteFile: jest.fn(async ({ path }) => { if (!mockFiles.delete(path)) throw new Error('missing'); }),
      rmdir: jest.fn(async () => {})
    }
  };
});
jest.mock('@capacitor/file-viewer', () => ({ FileViewer: { openDocumentFromLocalPath: jest.fn(async () => {}) } }));

const photo = () => new File(['png-bytes'], 'Form check.PNG', { type: 'image/png' });

// jsdom lacks structuredClone, which fake-indexeddb uses; the stored values here are plain data.
if (typeof globalThis.structuredClone !== 'function') globalThis.structuredClone = (v) => v;

beforeEach(() => {
  jest.clearAllMocks();
  Filesystem.mockFiles.clear();
  URL.createObjectURL = jest.fn(() => 'blob:kept');
});

describe('data/files helpers', () => {
  it('keeps the extension, tells photos apart and sizes files', () => {
    expect(extOf('Form check.PNG')).toBe('.png');
    expect(extOf('notes')).toBe('');
    expect(isImage({ type: 'image/jpeg' })).toBe(true);
    expect(isImage({ type: 'application/pdf' })).toBe(false);
    expect(sizeText(300)).toBe('1 KB');
    expect(sizeText(830 * 1024)).toBe('830 KB');
    expect(sizeText(2.4 * 1024 * 1024)).toBe('2.4 MB');
  });

  it('refuses a file over the limit, before storing anything', async () => {
    const big = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 });
    await expect(saveFile(big)).rejects.toThrow('too-big');
    const atLimit = new File(['x'], 'ok.pdf', { type: 'application/pdf' });
    Object.defineProperty(atLimit, 'size', { value: MAX_FILE_BYTES });
    await expect(saveFile(atLimit)).resolves.toMatchObject({ name: 'ok.pdf' });
    Capacitor.isNativePlatform.mockReturnValue(true);
    await expect(saveFile(big)).rejects.toThrow('too-big');
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
    Capacitor.isNativePlatform.mockReturnValue(false);
  });
});

describe('data/files in the browser (IndexedDB)', () => {
  it('saves a file and returns only a reference', async () => {
    const ref = await saveFile(photo());
    expect(ref).toEqual({ id: expect.any(String), name: 'Form check.PNG', type: 'image/png', size: 9, addedAt: expect.any(Number) });
    expect(Filesystem.writeFile).not.toHaveBeenCalled();
    expect(await fileUrl(ref)).toBe('blob:kept');
    const blob = URL.createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBe(9);
  });

  it('a file from another device has no address and does not open', async () => {
    const elsewhere = { id: 'not-here', name: 'x.pdf', type: 'application/pdf', size: 1, addedAt: 1 };
    window.open = jest.fn();
    expect(await fileUrl(elsewhere)).toBeNull();
    expect(await openFile(elsewhere)).toBe(false);
    expect(window.open).not.toHaveBeenCalled();
  });

  it('opens a kept file in a new tab, and deletes it', async () => {
    const ref = await saveFile(new File(['%PDF'], 'Report.pdf', { type: 'application/pdf' }));
    window.open = jest.fn();
    expect(await openFile(ref)).toBe(true);
    expect(window.open).toHaveBeenCalledWith('blob:kept', '_blank', 'noopener');
    await deleteFile(ref);
    expect(await fileUrl(ref)).toBeNull();
  });
});

describe('data/files on the phone (app data folder)', () => {
  beforeEach(() => Capacitor.isNativePlatform.mockReturnValue(true));
  afterEach(() => Capacitor.isNativePlatform.mockReturnValue(false));

  it('writes the file under attachments/, by id and extension, as base64', async () => {
    const ref = await saveFile(photo());
    expect(Filesystem.writeFile).toHaveBeenCalledWith({
      path: `attachments/${ref.id}.png`, data: btoa('png-bytes'), directory: 'DATA', recursive: true
    });
    expect(await fileUrl(ref)).toBe(`https://localhost/_capacitor_file_file:///data/attachments/${ref.id}.png`);
  });

  it('opens it with another app by its path; a missing file does not open', async () => {
    const ref = await saveFile(new File(['%PDF'], 'Report.pdf', { type: 'application/pdf' }));
    expect(await openFile(ref)).toBe(true);
    expect(FileViewer.openDocumentFromLocalPath).toHaveBeenCalledWith({ path: `/data/attachments/${ref.id}.pdf` });
    await deleteFile(ref);
    expect(Filesystem.mockFiles.size).toBe(0);
    expect(await openFile(ref)).toBe(false);
    expect(await fileUrl(ref)).toBeNull();
    await expect(deleteFile(ref)).resolves.toBeUndefined(); // already gone is fine
  });
});

describe('shrinkPhoto (RT-93)', () => {
  it('refuses a file that is not an image', async () => {
    await expect(shrinkPhoto(new Blob(['x'], { type: 'application/pdf' }))).rejects.toThrow('not an image');
  });

  it('crops a photo square from its centre to 160 px as a JPEG', async () => {
    const draw = jest.fn();
    const RealImage = global.Image;
    global.Image = class {
      constructor() { this.naturalWidth = 400; this.naturalHeight = 300; }
      set src(v) { this.url = v; setTimeout(() => this.onload(), 0); }
    };
    URL.createObjectURL = jest.fn(() => 'blob:1');
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: draw });
    const toUrl = jest.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AA');
    await expect(shrinkPhoto(new Blob(['x'], { type: 'image/png' }))).resolves.toBe('data:image/jpeg;base64,AA');
    expect(draw).toHaveBeenCalledWith(expect.anything(), 50, 0, 300, 300, 0, 0, PHOTO_PX, PHOTO_PX);
    expect(toUrl).toHaveBeenCalledWith('image/jpeg', 0.75);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    global.Image = RealImage;
    jest.restoreAllMocks();
  });
});

describe('deleteAllFiles (RT-28)', () => {
  it('removes every stored file in the browser, and the folder on Android', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    const ref = await saveFile(new File(['abc'], 'a.txt', { type: 'text/plain' }));
    await deleteAllFiles();
    expect(await fileUrl(ref)).toBeNull();
    Capacitor.isNativePlatform.mockReturnValue(true);
    await deleteAllFiles();
    expect(Filesystem.rmdir).toHaveBeenCalledWith({ path: 'attachments', directory: 'DATA', recursive: true });
    Filesystem.rmdir.mockRejectedValueOnce(new Error('missing'));
    await expect(deleteAllFiles()).resolves.toBeUndefined();
  });
});
