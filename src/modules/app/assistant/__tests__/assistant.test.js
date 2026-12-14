import { createElement } from 'lwc';
import Assistant from 'app/assistant';
import { createLocalStore, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { CHAT_CACHE, grantConsent, sendToProvider } from 'data/ai';

jest.mock('data/ai', () => {
  const actual = jest.requireActual('data/ai');
  return { ...actual, sendToProvider: jest.fn() };
});
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));
jest.mock('firebase/ai', () => ({ getAI: jest.fn(), getGenerativeModel: jest.fn(), GoogleAIBackend: jest.fn() }));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const now = new Date(2026, 11, 14, 9, 0);
let store;

async function setAi(level) {
  const base = { level, provider: 'gemini', consents: {} };
  const ai = grantConsent(base, 'gemini', ['timetable', 'tasks'], now.getTime());
  await store.saveSettings({ id: 's', updatedAt: Date.now(), deleted: false, ai: { ...ai, level } });
}

async function mount() {
  const el = createElement('app-assistant', { is: Assistant });
  el.now = now;
  document.body.appendChild(el);
  await flush();
  return el;
}

async function send(el, text) {
  $(el, '.ask-input').value = text;
  $(el, '.ask').dispatchEvent(new CustomEvent('submit', { cancelable: true }));
  await flush();
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  jest.clearAllMocks();
  store = createLocalStore('assistant-ui');
  setStore(store);
  await store.saveSchedule(ensureBlockIds({ ...SEED, effectiveFrom: '2026-12-01' }));
});
afterEach(() => {
  document.body.replaceChildren();
  setStore(null);
});

describe('Assistant screen (RT-40 to RT-43)', () => {
  it('points to Settings while the assistant is off', async () => {
    const el = await mount();
    expect($(el, '.off')).not.toBeNull();
    const go = jest.fn();
    el.addEventListener('navigate', go);
    $(el, '.open-settings').click();
    expect(go.mock.calls[0][0].detail).toEqual({ screen: 'settings' });
  });

  it('shows a proposal, applies it only on Approve with the edit, and logs it', async () => {
    await setAi('suggest');
    sendToProvider.mockResolvedValue('Add a stretch.\n```json\n{"proposals":[{"type":"addTask","text":"Stretch","date":"2026-12-14"}]}\n```');
    const el = await mount();
    await send(el, 'Anything to add today?');
    expect($$(el, '.msg')).toHaveLength(2);
    expect($(el, '.msg.ai .text').textContent).toBe('Add a stretch.');
    expect((await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted)).toHaveLength(0);

    $(el, '.prop-main').value = 'Stretch 10 min';
    $(el, '.approve').click();
    await flush();
    const items = (await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted);
    expect(items.map((i) => i.text)).toEqual(['Stretch 10 min']);
    expect($(el, '.p-state').textContent).toBe('Approved');
    expect(JSON.parse(sessionStorage.getItem(CHAT_CACHE))).toHaveLength(2);

    $$(el, '.tab')[1].click();
    await flush();
    expect($$(el, '.entry').length).toBeGreaterThan(0);
  });

  it('rejects a proposal without changing anything', async () => {
    await setAi('suggest');
    sendToProvider.mockResolvedValue('```json\n{"proposals":[{"type":"addTask","text":"Nap","date":"2026-12-14"}]}\n```');
    const el = await mount();
    await send(el, 'help');
    $(el, '.reject').click();
    await flush();
    expect($(el, '.p-state').textContent).toBe('Rejected');
    expect((await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted)).toHaveLength(0);
  });

  it('reports a reply with a reason', async () => {
    await setAi('read');
    sendToProvider.mockResolvedValue('Some answer');
    const el = await mount();
    await send(el, 'hi');
    $(el, '.report').click();
    await flush();
    $(el, '.send-report').click();
    await flush();
    expect(await store.listRecords('aiReports')).toHaveLength(1);
    expect($(el, '.report')).toBeNull();
  });

  it('undoes a change from the Activity tab', async () => {
    await setAi('act');
    sendToProvider.mockResolvedValue('Done.\n```json\n{"proposals":[{"type":"addTask","text":"Water","date":"2026-12-14"}]}\n```');
    const el = await mount();
    await send(el, 'add water');
    expect($(el, '.applied')).not.toBeNull();
    expect((await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted)).toHaveLength(1);
    $$(el, '.tab')[1].click();
    await flush();
    $(el, '.undo').click();
    await flush();
    expect((await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted)).toHaveLength(0);
    expect($(el, '.undone')).not.toBeNull();
  });
});
