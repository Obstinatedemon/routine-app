import { createElement } from 'lwc';
import Insights from 'app/insights';
import { createLocalStore, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { compareGymPhotos } from 'data/aiActions';
import { addGymPhoto } from 'data/gymPhotos';

jest.mock('data/aiActions', () => ({ compareGymPhotos: jest.fn(async () => ({ reply: 'Looks more upright.\n\nPhotos can’t measure body fat.' })) }));
jest.mock('data/files', () => {
  let n = 0;
  return {
    saveFile: jest.fn(async (f) => ({ id: `f${++n}`, name: f.name, type: f.type, size: f.size, addedAt: n })),
    deleteFile: jest.fn(async () => {}),
    fileBase64: jest.fn(async () => 'AAAA'),
    fileUrl: jest.fn(async () => 'blob:photo')
  };
});
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const now = new Date(2026, 11, 14, 20, 0);
let store;

async function mount() {
  const el = createElement('app-insights', { is: Insights });
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

beforeEach(async () => {
  localStorage.clear();
  jest.clearAllMocks();
  store = createLocalStore('insights-ui');
  setStore(store);
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
  await store.setBlockStatus('2026-12-14', 'gym', 'done');
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

describe('Insights (RT-67)', () => {
  it('shows a card per category with its counts, and asks about it', async () => {
    const el = await mount();
    const gym = $(el, '.insight[data-cat="gym"]');
    expect(gym.querySelector('.line').textContent).toBe('1 of 6 done · 0 skipped');
    expect(gym.querySelector('.meter span').style.width).toBe('17%'); // 1 of 6, as a bar (RT-116)
    const asked = jest.fn();
    el.addEventListener('ask', asked);
    gym.querySelector('.ask-about').click();
    expect(asked.mock.calls[0][0].detail.text).toMatch(/^Give me insights on my Gym blocks in the last 7 days: 1 of 6 done/);
    gym.querySelector('.more').click();
    await flush();
    gym.querySelector('.suggested').click();
    expect(asked.mock.calls[1][0].detail.text).toBe('Which days did I miss Gym in the last 7 days, and why might that be?');
  });

  it('switches to this month, and links a card to History', async () => {
    const el = await mount();
    expect($(el, '.period-btn.on').textContent).toBe('Last 7 days');
    $(el, '.period-btn[data-id="month"]').click();
    await flush();
    expect($(el, '.period-btn[data-id="month"]').getAttribute('aria-pressed')).toBe('true');
    expect($(el, '.insight[data-cat="gym"] .line').textContent).toBe('1 of 12 done · 0 skipped');
    const go = jest.fn();
    el.addEventListener('navigate', go);
    $(el, '.open-category').click();
    expect(go.mock.calls[0][0].detail).toEqual({ screen: 'history' });
  });
});

describe('Gym progress photos (RT-68)', () => {
  it('keeps photos on the phone, with AI comparison off by default', async () => {
    const el = await mount();
    expect($(el, '.keep-local').getAttribute('aria-checked')).toBe('true');
    expect($(el, '.keep-local').disabled).toBe(true);
    expect($(el, '.gym-ai').getAttribute('aria-checked')).toBe('false');
    const input = $(el, '.gym-file[data-pose="front"]');
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'front.jpg', { type: 'image/jpeg' })], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect($$(el, '.thumb img').map((i) => i.getAttribute('src'))).toEqual(['blob:photo']);
    expect($(el, '.compare')).toBeNull();
    expect($(el, '.compare-hint').textContent).toMatch(/no photo leaves this phone/);
  });

  it('compares the first and latest day only with “Analyse with AI” on', async () => {
    await addGymPhoto(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), 'front', new Date(2026, 10, 14, 9));
    await addGymPhoto(new File(['x'], 'b.jpg', { type: 'image/jpeg' }), 'front', now);
    const el = await mount();
    $(el, '.gym-ai').click();
    await flush();
    expect((await store.getSettings()).ai.gymAnalysis).toBe(true);
    $(el, '.compare').click();
    await flush();
    expect(compareGymPhotos).toHaveBeenCalledWith(store, { older: '2026-11-14', newer: '2026-12-14', images: [{ mimeType: 'image/jpeg', data: 'AAAA' }, { mimeType: 'image/jpeg', data: 'AAAA' }] }, now);
    expect($(el, '.gym-result').textContent).toMatch(/body fat/);
  });
});
