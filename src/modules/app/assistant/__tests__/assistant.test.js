import { createElement } from 'lwc';
import Assistant from 'app/assistant';
import { createLocalStore, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { ensureBlockIds } from 'data/model';
import { CHAT_CACHE, aiOf, grantConsent, sendToProvider } from 'data/ai';
import { listen, speak } from 'data/voice';

jest.mock('data/ai', () => {
  const actual = jest.requireActual('data/ai');
  return { ...actual, sendToProvider: jest.fn() };
});
jest.mock('data/voice', () => ({
  VOICE_LANGS: [{ id: 'en-IN', label: 'English (India)' }, { id: 'hi-IN', label: 'Hindi' }, { id: 'hinglish', label: 'Hinglish' }],
  canListen: jest.fn(async () => true),
  canSpeak: jest.fn(() => true),
  listen: jest.fn(async () => ''),
  stopListening: jest.fn(async () => {}),
  speak: jest.fn(async () => {}),
  stopSpeaking: jest.fn(async () => {}),
  yesNo: jest.requireActual('data/voice').yesNo
}));
jest.mock('@capacitor-community/speech-recognition', () => ({ SpeechRecognition: {} }));
jest.mock('@capacitor-community/text-to-speech', () => ({ TextToSpeech: {} }));
jest.mock('data/firebase', () => ({ firebaseApp: jest.fn() }));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const $ = (el, sel) => el.shadowRoot.querySelector(sel);
const $$ = (el, sel) => [...el.shadowRoot.querySelectorAll(sel)];
const now = new Date(2026, 11, 14, 9, 0);
let store;

async function setAi(level, extra = {}, cats = ['timetable', 'tasks']) {
  const base = { level, provider: 'gemini', consents: {} };
  const ai = grantConsent(base, 'gemini', cats, now.getTime());
  await store.saveSettings({ id: 's', updatedAt: Date.now(), deleted: false, ai: { ...ai, level, ...extra } });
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
  localStorage.setItem('routine:aiKeys', JSON.stringify({ gemini: 'test-key' })); // every AI needs the user's own key (RT-122)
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

    $(el, '[data-tab="log"]').click();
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
    $(el, '[data-tab="log"]').click();
    await flush();
    $(el, '.undo').click();
    await flush();
    expect((await store.listItems('day', '2026-12-14')).filter((i) => !i.deleted)).toHaveLength(0);
    expect($(el, '.undone')).not.toBeNull();
  });
});

describe('voice and uploads (RT-65, RT-66)', () => {
  const settle = async () => { for (let i = 0; i < 5; i++) { await new Promise((r) => setTimeout(r, 10)); await flush(); } };

  it('keeps Talk and Read aloud as separate switches, with a language', async () => {
    await setAi('read');
    const el = await mount();
    expect($(el, '.mic')).toBeNull();
    $(el, '.voice-talk').checked = true;
    $(el, '.voice-talk').dispatchEvent(new CustomEvent('change'));
    await flush();
    $(el, '.voice-lang').value = 'hi-IN';
    $(el, '.voice-lang').dispatchEvent(new CustomEvent('change'));
    await flush();
    const ai = aiOf(await store.getSettings());
    expect([ai.voiceTalk, !!ai.readAloud, ai.voiceLang]).toEqual([true, false, 'hi-IN']);
    expect($(el, '.mic-state').textContent).toBe('Mic off');
    expect($(el, '.mic').getAttribute('aria-pressed')).toBe('false');
  });

  it('sends what was said, and reads the reply aloud when that is on', async () => {
    await setAi('read', { voiceTalk: true, readAloud: true, voiceLang: 'hinglish' });
    sendToProvider.mockResolvedValue('Gym is at 8:30.');
    let finish;
    listen.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    const el = await mount();
    $(el, '.mic').click();
    await flush();
    expect($(el, '.mic-state').textContent).toBe('Listening…');
    expect(listen).toHaveBeenCalledWith('hinglish');
    finish('gym kab hai');
    await flush();
    expect($(el, '.mic-state').textContent).toBe('Mic off');
    expect($$(el, '.msg .text').map((p) => p.textContent)).toEqual(['gym kab hai', 'Gym is at 8:30.']);
    expect(speak).toHaveBeenCalledWith('Gym is at 8:30.', 'hinglish');
  });

  it('a spoken yes approves the suggestion on screen, a no declines it', async () => {
    await setAi('suggest', { voiceTalk: true });
    sendToProvider.mockResolvedValue('```json\n{"proposals":[{"type":"markBlockDone","key":"gym"},{"type":"addTask","text":"Water","date":"2026-12-14"}]}\n```');
    const el = await mount();
    await send(el, 'gym done');
    listen.mockResolvedValueOnce('haan');
    $(el, '.mic').click();
    await flush();
    expect($$(el, '.p-state').map((p) => p.textContent)).toEqual(['Approved']);
    expect((await store.listBlockLogs('2026-12-14', '2026-12-14')).map((l) => l.status)).toEqual(['done']);
    listen.mockResolvedValueOnce('nahi');
    $(el, '.mic').click();
    await flush();
    expect($$(el, '.p-state').map((p) => p.textContent)).toEqual(['Approved', 'Rejected']);
    expect(await store.listItems('day', '2026-12-14')).toEqual([]);
    expect(sendToProvider).toHaveBeenCalledTimes(1);
  });

  it('attaches a screenshot, sends it with the question and marks it Read by AI', async () => {
    await setAi('read', {}, ['timetable', 'uploads']);
    sendToProvider.mockResolvedValue('Read: 5 km in 28:10.');
    const el = await mount();
    const input = $(el, '.file-image');
    Object.defineProperty(input, 'files', { value: [new File(['png'], 'run.png', { type: 'image/png' })], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await flush();
    expect($(el, '.pending-file').textContent).toContain('run.png');
    await send(el, '');
    await settle();
    expect(sendToProvider.mock.calls[0][1].messages.pop().images).toEqual([{ mimeType: 'image/png', data: btoa('png') }]);
    expect($(el, '.file-name').textContent).toBe('run.png');
    expect($(el, '.file-state').textContent).toBe('Read by AI');
    expect($(el, '.pending-file')).toBeNull();
  });

  it('sends nothing without the uploads permission', async () => {
    await setAi('read');
    const el = await mount();
    const input = $(el, '.file-doc');
    Object.defineProperty(input, 'files', { value: [new File(['%PDF'], 'plan.pdf', { type: 'application/pdf' })], configurable: true });
    input.dispatchEvent(new CustomEvent('change'));
    await send(el, 'Summarise this');
    await settle();
    expect(sendToProvider).not.toHaveBeenCalled();
    expect($(el, '.file-state').textContent).toBe('Not sent');
  });
});

describe('insights and check-ins in the chat (RT-67, RT-69)', () => {
  it('puts a check-in question in the box without sending it', async () => {
    await setAi('read');
    const el = createElement('app-assistant', { is: Assistant });
    el.now = now;
    el.draft = 'I missed Run today. What could help?';
    document.body.appendChild(el);
    await flush();
    expect($(el, '.ask-input').value).toBe('I missed Run today. What could help?');
    expect(sendToProvider).not.toHaveBeenCalled();
  });

  it('sends an Insights question to the chat', async () => {
    await setAi('read');
    sendToProvider.mockResolvedValue('Mornings work best for you.');
    const el = await mount();
    $(el, '[data-tab="insights"]').click();
    await flush();
    $(el, 'app-insights').dispatchEvent(new CustomEvent('ask', { detail: { text: 'Give me insights on my Gym blocks' } }));
    await flush();
    expect($(el, '.ask')).not.toBeNull();
    expect($$(el, '.msg .text').map((m) => m.textContent)).toEqual(['Give me insights on my Gym blocks', 'Mornings work best for you.']);
  });
});

describe('as on the design (RT-114)', () => {
  it('sends a suggestion as the question, and keeps who said what for screen readers', async () => {
    await setAi('suggest');
    sendToProvider.mockResolvedValue('18 of 22 gym sessions done.');
    const el = await mount();
    expect($$(el, '.chip-q').map((b) => b.textContent)).toEqual(['How did my week go?', 'Plan tomorrow', 'What’s next today?']);
    $$(el, '.chip-q')[0].click();
    await flush();
    expect(sendToProvider).toHaveBeenCalled();
    expect($$(el, '.msg .text').map((t) => t.textContent)).toEqual(['How did my week go?', '18 of 22 gym sessions done.']);
    expect($(el, '.who-said').classList.contains('sr-only')).toBe(true);
  });

  it('opens Camera, Screenshot and Document from the paperclip, and closes after a pick', async () => {
    const el = await mount();
    const toggle = $(el, '.attach-toggle');
    expect(toggle.getAttribute('aria-label')).toBe('Attach a photo or document');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect($(el, '.pick')).toBeNull();
    toggle.click();
    await flush();
    expect($$(el, '.pick').map((b) => b.textContent)).toEqual(['Camera', 'Screenshot', 'Document']);
    const input = $(el, '.file-doc');
    input.click = jest.fn();
    $$(el, '.pick')[2].click();
    await flush();
    expect(input.click).toHaveBeenCalled();
    expect($(el, '.pick')).toBeNull();
    expect($(el, '.send').getAttribute('aria-label')).toBe('Send');
  });
});
