import { getGenerativeModel } from 'firebase/ai';
import {
  AI_PROVIDERS, aiOf, canAsk, CHAT_CACHE, grantConsent, hasKey, removeKey, revokeConsent, saveKey, sendToProvider
} from 'data/ai';

jest.mock('data/firebase', () => ({ firebaseApp: jest.fn(() => ({})) }));
jest.mock('firebase/ai', () => {
  const generateContent = jest.fn();
  return {
    getAI: jest.fn(() => ({})),
    GoogleAIBackend: jest.fn(),
    getGenerativeModel: jest.fn(() => ({ generateContent })),
    generateContent
  };
});

const { generateContent } = jest.requireMock('firebase/ai');
const json = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  global.fetch = jest.fn();
  jest.clearAllMocks();
});

describe('AI providers, keys and consent (RT-64, RT-38, RT-39)', () => {
  it('starts off, with Gemini as the default', () => {
    expect(aiOf(null)).toMatchObject({ level: 'off', provider: 'gemini', consents: {} });
  });

  it('keeps pasted keys on this device only, never needed for Gemini', () => {
    expect(hasKey('gemini')).toBe(true);
    expect(hasKey('claude')).toBe(false);
    saveKey('claude', '  sk-ant-x  ');
    expect(hasKey('claude')).toBe(true);
    expect(JSON.parse(localStorage.getItem('routine:aiKeys'))).toEqual({ claude: 'sk-ant-x' });
    removeKey('claude');
    expect(hasKey('claude')).toBe(false);
  });

  it('asks nothing before the assistant is on, consent is given and a key is saved', () => {
    let ai = aiOf(null);
    expect(canAsk(ai, 'gemini').reason).toMatch(/assistant is off/);
    ai = { ...ai, level: 'suggest' };
    expect(canAsk(ai, 'gemini').reason).toBe('Allow Gemini in Settings › AI assistant first.');
    ai = grantConsent(ai, 'gemini', ['timetable', 'tasks', 'goals', 'nonsense'], 5);
    expect(ai.consents.gemini).toEqual({ at: 5, categories: ['timetable', 'tasks'] }); // Goals are gone (RT-105)
    expect(canAsk(ai, 'gemini')).toEqual({ ok: true, reason: '' });
    ai = grantConsent(ai, 'openai', ['tasks']);
    expect(canAsk(ai, 'openai').reason).toBe('Add your OpenAI API key in Settings › AI assistant.');
  });

  it('revoking blocks the next request and deletes the cached chat', () => {
    sessionStorage.setItem(CHAT_CACHE, '[]');
    let ai = grantConsent({ level: 'read' }, 'gemini', ['timetable']);
    ai = revokeConsent(ai, 'gemini');
    expect(canAsk(ai, 'gemini').ok).toBe(false);
    expect(sessionStorage.getItem(CHAT_CACHE)).toBeNull();
  });

  it('sends to Gemini through Firebase AI Logic with the system prompt', async () => {
    generateContent.mockResolvedValue({ response: { text: () => 'Hello' } });
    const reply = await sendToProvider('gemini', { system: 'Be kind', messages: [{ role: 'user', text: 'Hi', images: [{ mimeType: 'image/png', data: 'AAA' }] }] });
    expect(reply).toBe('Hello');
    expect(getGenerativeModel.mock.calls[0][1]).toEqual({ model: AI_PROVIDERS.gemini.model, systemInstruction: 'Be kind' });
    expect(generateContent.mock.calls[0][0].contents[0]).toEqual({ role: 'user', parts: [{ text: 'Hi' }, { inlineData: { mimeType: 'image/png', data: 'AAA' } }] });
  });

  it('sends to Claude and ChatGPT with the device key, and explains a refused key', async () => {
    saveKey('claude', 'sk-ant');
    fetch.mockReturnValueOnce(json({ content: [{ type: 'text', text: 'From Claude' }] }));
    expect(await sendToProvider('claude', { system: 's', messages: [{ role: 'user', text: 'Hi' }] })).toBe('From Claude');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers['x-api-key']).toBe('sk-ant');
    expect(JSON.parse(init.body)).toMatchObject({ model: AI_PROVIDERS.claude.model, system: 's' });

    saveKey('openai', 'sk-oa');
    fetch.mockReturnValueOnce(json({ choices: [{ message: { content: 'From GPT' } }] }));
    expect(await sendToProvider('openai', { system: 's', messages: [{ role: 'user', text: 'Hi' }] })).toBe('From GPT');
    expect(fetch.mock.calls[1][1].headers.authorization).toBe('Bearer sk-oa');
    expect(JSON.parse(fetch.mock.calls[1][1].body).messages[0]).toEqual({ role: 'system', content: 's' });

    fetch.mockReturnValueOnce(json({}, 401));
    await expect(sendToProvider('openai', { system: 's', messages: [] })).rejects.toMatchObject({ code: 'key' });
  });
});
