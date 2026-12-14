import { createElement } from 'lwc';
import BlockNote from 'app/blockNote';
import { deleteFile, fileUrl, openFile, saveFile } from 'data/files';

jest.mock('data/files', () => {
  const actual = jest.requireActual('data/files');
  return {
    ...actual,
    saveFile: jest.fn(),
    fileUrl: jest.fn(),
    openFile: jest.fn(),
    deleteFile: jest.fn(async () => {})
  };
}, { virtual: true });

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];

const photo = { id: 'p1', name: 'form.png', type: 'image/png', size: 2048, addedAt: 1 };
const pdf = { id: 'd1', name: 'plan.pdf', type: 'application/pdf', size: 3 * 1024 * 1024, addedAt: 2 };
const log = (extra = {}) => ({ id: '2026-12-14_gym', date: '2026-12-14', blockKey: 'gym', status: 'done', at: 1, updatedAt: 1, deleted: false, ...extra });

async function mount(props) {
  const el = createElement('app-block-note', { is: BlockNote });
  Object.assign(el, props);
  document.body.appendChild(el);
  await flush();
  return el;
}

beforeEach(() => {
  jest.clearAllMocks();
  URL.revokeObjectURL = jest.fn(); // jsdom has none
  fileUrl.mockImplementation(async (r) => (r.id === 'gone' ? null : `blob:${r.id}`));
});
afterEach(() => document.body.replaceChildren());

describe('app-block-note (RT-82)', () => {
  it('lists files with a thumbnail for photos, an icon for documents, and their sizes', async () => {
    const el = await mount({ log: log({ attachments: [photo, pdf] }), editable: true, label: 'Gym' });
    expect($$(el, '.file-name').map((n) => n.textContent)).toEqual(['form.png', 'plan.pdf']);
    expect($$(el, '.file-meta').map((n) => n.textContent)).toEqual(['2 KB', '3.0 MB']);
    expect($(el, '.thumb').getAttribute('src')).toBe('blob:p1');
    expect($$(el, '.icon').map((n) => n.textContent)).toEqual(['📄']);
    expect($(el, 'textarea').getAttribute('aria-label')).toBe('Remark on Gym');
    expect($(el, '.hint').textContent).toBe('Photos and documents stay on this phone.');
  });

  it('marks a file from another device, and says so when it is opened', async () => {
    const gone = { ...pdf, id: 'gone' };
    openFile.mockResolvedValue(false);
    const el = await mount({ log: log({ attachments: [gone] }), editable: true });
    expect($(el, '.file-meta').textContent).toBe('3.0 MB · On another device');
    expect($(el, '.file').className).toContain('missing');
    $(el, '.open').click();
    await flush();
    expect($(el, '.error').textContent).toBe('plan.pdf is on another device.');
  });

  it('opens a kept file', async () => {
    openFile.mockResolvedValue(true);
    const el = await mount({ log: log({ attachments: [pdf] }), editable: true });
    $(el, '.open').click();
    await flush();
    expect(openFile).toHaveBeenCalledWith(pdf);
    expect($(el, '.error')).toBeNull();
  });

  it('saves the remark, trimmed, with the files already there', async () => {
    const el = await mount({ log: log({ remark: 'Ok', attachments: [photo] }), editable: true });
    const save = jest.fn();
    el.addEventListener('save', save);
    expect($(el, 'textarea').value).toBe('Ok');
    expect($(el, '.save')).toBeNull(); // nothing changed yet
    const ta = $(el, 'textarea');
    ta.value = ' Ok  ';
    ta.dispatchEvent(new CustomEvent('input'));
    await flush();
    expect($(el, '.save')).toBeNull(); // only spaces changed
    ta.value = '  New PR on squats ';
    ta.dispatchEvent(new CustomEvent('input'));
    await flush();
    $(el, '.remark').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
    expect(save.mock.calls[0][0].detail).toEqual({ remark: 'New PR on squats', attachments: [photo] });
  });

  it('adds picked files, keeping the typed remark; a file over the limit is refused', async () => {
    const big = new File(['x'], 'video.mp4');
    const small = new File(['png'], 'form.png', { type: 'image/png' });
    saveFile.mockImplementation(async (f) => {
      if (f === big) throw new Error('too-big');
      return photo;
    });
    const el = await mount({ log: log({ attachments: [pdf] }), editable: true });
    const save = jest.fn();
    el.addEventListener('save', save);
    const ta = $(el, 'textarea');
    ta.value = 'Tired';
    ta.dispatchEvent(new CustomEvent('input'));
    const input = $(el, 'input[type="file"]');
    Object.defineProperty(input, 'files', { value: [small, big], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect(save.mock.calls[0][0].detail).toEqual({ remark: 'Tired', attachments: [pdf, photo] });
    expect($(el, '.error').textContent).toBe('video.mp4 is over 20 MB.');
  });

  it('removes a file from the mark and from the phone', async () => {
    const el = await mount({ log: log({ attachments: [photo, pdf] }), editable: true });
    const save = jest.fn();
    el.addEventListener('save', save);
    $$(el, '.remove')[0].click();
    await flush();
    expect(save.mock.calls[0][0].detail.attachments).toEqual([pdf]);
    expect(deleteFile).toHaveBeenCalledWith(photo);
  });

  it('read-only: shows the remark and files, with no fields or remove buttons', async () => {
    const el = await mount({ log: log({ remark: 'Great', attachments: [photo] }), editable: false });
    expect($(el, '.remark-text').textContent).toBe('Remark: Great');
    expect($(el, 'textarea')).toBeNull();
    expect($(el, 'input[type="file"]')).toBeNull();
    expect($(el, '.remove')).toBeNull();
    expect($(el, '.open')).not.toBeNull();
  });

  it('lets go of shown photos when it closes', async () => {
    const el = await mount({ log: log({ attachments: [photo, pdf] }), editable: true });
    document.body.replaceChildren();
    expect(URL.revokeObjectURL.mock.calls.map((c) => c[0]).sort()).toEqual(['blob:d1', 'blob:p1']);
  });
});
