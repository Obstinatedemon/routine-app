import {
  AI_PROVIDERS, aiOf, canAsk, CHAT_CACHE, cleanMessages, grantConsent, hasKey, removeKey, revokeConsent, saveKey, sendToProvider, testKey
} from 'data/ai';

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

  it('keeps pasted keys on this device only, Gemini’s too (RT-122)', () => {
    expect(hasKey('gemini')).toBe(false);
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
    expect(canAsk(ai, 'gemini').reason).toBe('Add your Google API key in Settings › AI assistant.');
    saveKey('gemini', 'AIza-mine');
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

  it('sends to Gemini with the user’s own key and the system prompt (RT-122)', async () => {
    saveKey('gemini', 'AIza-mine');
    fetch.mockReturnValueOnce(json({ candidates: [{ content: { parts: [{ text: 'Hel' }, { text: 'lo' }] } }] }));
    const reply = await sendToProvider('gemini', { system: 'Be kind', messages: [{ role: 'user', text: 'Hi', images: [{ mimeType: 'image/png', data: 'AAA' }] }] });
    expect(reply).toBe('Hello');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${AI_PROVIDERS.gemini.model}:generateContent`);
    expect(init.headers['x-goog-api-key']).toBe('AIza-mine');
    expect(url).not.toContain('AIza');
    const body = JSON.parse(init.body);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'Be kind' }] });
    expect(body.contents[0]).toEqual({ role: 'user', parts: [{ text: 'Hi' }, { inlineData: { mimeType: 'image/png', data: 'AAA' } }] });

    fetch.mockReturnValueOnce(json({ error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }, 400));
    await expect(sendToProvider('gemini', { system: 's', messages: [] })).rejects.toMatchObject({ code: 'key' });
    fetch.mockReturnValueOnce(json({}, 429)).mockReturnValueOnce(json({}, 429)); // both models busy
    await expect(sendToProvider('gemini', { system: 's', messages: [] })).rejects.toMatchObject({ code: 'busy' });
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

  it('every AI has steps, a page to get the key and what it costs (RT-122)', () => {
    expect(AI_PROVIDERS.gemini.keyUrl).toBe('https://aistudio.google.com/app/apikey');
    expect(AI_PROVIDERS.claude.keyUrl).toBe('https://console.anthropic.com/settings/keys');
    expect(AI_PROVIDERS.openai.keyUrl).toBe('https://platform.openai.com/api-keys');
    for (const p of Object.values(AI_PROVIDERS)) {
      expect(p.steps.length).toBeGreaterThanOrEqual(3);
      expect(p.steps[0]).toMatch(/Get my key/);
      expect(p.steps[p.steps.length - 1]).toMatch(/Paste/);
      expect(p.cost).toBeTruthy();
    }
    expect(AI_PROVIDERS.gemini.cost).toMatch(/^Free/);
    expect(AI_PROVIDERS.claude.cost).toMatch(/Pro or Max plan doesn’t cover it/);
    expect(AI_PROVIDERS.openai.cost).toMatch(/Plus or Pro plan doesn’t cover it/);
  });

  it('checks a key with its provider before it is kept (RT-122)', async () => {
    await expect(testKey('gemini', '  ')).rejects.toThrow('Paste your Google API key first.');
    expect(fetch).not.toHaveBeenCalled();

    fetch.mockReturnValueOnce(json({ models: [] }));
    await expect(testKey('gemini', ' AIza-good ')).resolves.toBeUndefined();
    expect(fetch.mock.calls[0][1].headers['x-goog-api-key']).toBe('AIza-good');

    fetch.mockReturnValueOnce(json({}, 401));
    await expect(testKey('claude', 'sk-ant-bad')).rejects.toThrow('Anthropic didn’t accept that key. Copy it again from Claude Console and paste the whole key.');
    expect(fetch.mock.calls[1][1].headers['x-api-key']).toBe('sk-ant-bad');

    fetch.mockReturnValueOnce(json({}, 400));
    await expect(testKey('gemini', 'nope')).rejects.toMatchObject({ code: 'key' });

    fetch.mockReturnValueOnce(json({ data: [] }));
    await expect(testKey('openai', 'sk-good')).resolves.toBeUndefined();
    expect(fetch.mock.calls[3][1].headers.authorization).toBe('Bearer sk-good');

    fetch.mockRejectedValueOnce(new TypeError('offline'));
    await expect(testKey('openai', 'sk-good')).rejects.toThrow(/Couldn’t reach OpenAI/);
    expect(hasKey('openai')).toBe(false); // testing never saves
  });
});

describe('Gemini slow and failing (RT-123)', () => {
  const ask = (messages) => sendToProvider('gemini', { system: 's', messages });
  beforeEach(() => saveKey('gemini', 'AIza-mine'));

  it('asks Gemini to think briefly, and keeps its thoughts out of the answer', async () => {
    fetch.mockReturnValueOnce(json({ candidates: [{ content: { parts: [{ text: 'Let me think…', thought: true }, { text: 'Answer' }] } }] }));
    expect(await ask([{ role: 'user', text: 'Hi' }])).toBe('Answer');
    expect(JSON.parse(fetch.mock.calls[0][1].body).generationConfig).toEqual({ thinkingConfig: { thinkingLevel: 'low' } });
  });

  it('never sends an empty turn: a proposal-only reply is dropped from the history', async () => {
    expect(cleanMessages([
      { role: 'assistant', text: 'Hello, how can I help?' },
      { role: 'user', text: 'Add stretching' },
      { role: 'assistant', text: '' },
      { role: 'user', text: 'And tomorrow?' },
      { role: 'user', text: '  ' },
      { role: 'user', text: '', images: [{ mimeType: 'image/png', data: 'A' }] }
    ])).toEqual([
      { role: 'user', text: 'Add stretching\n\nAnd tomorrow?', images: [{ mimeType: 'image/png', data: 'A' }] }
    ]);
    expect(cleanMessages([{ role: 'user', text: '', images: [{ mimeType: 'image/png', data: 'A' }] }]))
      .toEqual([{ role: 'user', text: 'What does this show?', images: [{ mimeType: 'image/png', data: 'A' }] }]);
    fetch.mockReturnValueOnce(json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
    await ask([{ role: 'user', text: 'One' }, { role: 'assistant', text: '' }, { role: 'user', text: 'Two' }]);
    const contents = JSON.parse(fetch.mock.calls[0][1].body).contents;
    expect(contents).toEqual([{ role: 'user', parts: [{ text: 'One\n\nTwo' }] }]);
  });

  it('hands a busy Gemini over to Flash-Lite at once, and says why when that is busy too (RT-124)', async () => {
    const wait = jest.spyOn(global, 'setTimeout');
    fetch.mockReturnValueOnce(json({}, 503)).mockReturnValueOnce(json({ candidates: [{ content: { parts: [{ text: 'Back' }] } }] }));
    expect(await ask([{ role: 'user', text: 'Hi' }])).toBe('Back');
    expect(fetch.mock.calls[0][0]).toContain('/models/gemini-3.8-flash:generateContent');
    expect(fetch.mock.calls[1][0]).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(JSON.parse(fetch.mock.calls[1][1].body).generationConfig).toBeUndefined(); // Flash-Lite thinks near-off already
    expect(fetch.mock.calls[1][1].headers['x-goog-api-key']).toBe('AIza-mine');
    expect(wait).not.toHaveBeenCalledWith(expect.any(Function), expect.any(Number));
    fetch.mockReturnValueOnce(json({}, 429)).mockReturnValueOnce(json({ candidates: [{ content: { parts: [{ text: 'Lite' }] } }] }));
    expect(await ask([{ role: 'user', text: 'Hi' }])).toBe('Lite'); // the free per-minute limit too
    fetch.mockReturnValueOnce(json({}, 503)).mockReturnValueOnce(json({}, 503));
    await expect(ask([{ role: 'user', text: 'Hi' }])).rejects.toThrow('Google is overloaded right now (error 503). Try again in a minute.');
    wait.mockRestore();
  });

  it('tries an overloaded Claude once more after a moment', async () => {
    saveKey('claude', 'sk-ant');
    jest.spyOn(global, 'setTimeout').mockImplementation((fn) => { fn(); return 0; });
    fetch.mockReturnValueOnce(json({}, 529)).mockReturnValueOnce(json({ content: [{ type: 'text', text: 'Again' }] }));
    expect(await sendToProvider('claude', { system: 's', messages: [{ role: 'user', text: 'Hi' }] })).toBe('Again');
    expect(fetch).toHaveBeenCalledTimes(2);
    setTimeout.mockRestore();
  });

  it('names the error code, and treats an empty answer as a failure', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    fetch.mockReturnValueOnce(json({ error: { message: 'contents.parts must not be empty' } }, 400));
    await expect(ask([{ role: 'user', text: 'Hi' }])).rejects.toThrow('Google couldn’t answer (error 400). Try again.');
    expect(log).toHaveBeenCalledWith('AI request refused', 400, 'contents.parts must not be empty');
    expect(JSON.stringify(log.mock.calls)).not.toContain('AIza');
    fetch.mockReturnValueOnce(json({ candidates: [{ finishReason: 'SAFETY' }] }));
    await expect(ask([{ role: 'user', text: 'Hi' }])).rejects.toThrow(/empty answer/);
    log.mockRestore();
  });
});

describe('Groq, fast and free (RT-124)', () => {
  beforeEach(() => saveKey('groq', 'gsk_mine'));

  it('is a fourth AI with its own free key and steps', () => {
    expect(AI_PROVIDERS.groq).toMatchObject({ label: 'Groq', model: 'openai/gpt-oss-120b', keyUrl: 'https://console.groq.com/keys' });
    expect(AI_PROVIDERS.groq.cost).toMatch(/^Free, and very fast: no card needed/);
    expect(AI_PROVIDERS.groq.steps.join(' ')).toMatch(/gsk_/);
  });

  it('asks Groq to reason briefly, with the system prompt first', async () => {
    fetch.mockReturnValueOnce(json({ choices: [{ message: { content: 'Quick answer', reasoning: 'hidden' } }] }));
    expect(await sendToProvider('groq', { system: 'Be kind', messages: [{ role: 'user', text: 'Hi' }] })).toBe('Quick answer');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(init.headers.authorization).toBe('Bearer gsk_mine');
    expect(JSON.parse(init.body)).toEqual({ model: 'openai/gpt-oss-120b', reasoning_effort: 'low',
      messages: [{ role: 'system', content: 'Be kind' }, { role: 'user', content: 'Hi' }] });
    fetch.mockReturnValueOnce(json({}, 429));
    await expect(sendToProvider('groq', { system: 's', messages: [{ role: 'user', text: 'Hi' }] })).rejects.toThrow('Groq is busy, or your quota is used up. Try again later.');
  });

  it('says plainly that it can’t read files, without sending them', async () => {
    await expect(sendToProvider('groq', { system: 's', messages: [{ role: 'user', text: 'What is this?', images: [{ mimeType: 'image/png', data: 'A' }] }] }))
      .rejects.toMatchObject({ code: 'unsupported', message: expect.stringMatching(/^Groq can’t read photos or documents/) });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('checks a Groq key before keeping it', async () => {
    fetch.mockReturnValueOnce(json({ data: [] }));
    await expect(testKey('groq', 'gsk_new')).resolves.toBeUndefined();
    expect(fetch.mock.calls[0]).toEqual(['https://api.groq.com/openai/v1/models', { headers: { authorization: 'Bearer gsk_new' } }]);
    fetch.mockReturnValueOnce(json({}, 401));
    await expect(testKey('groq', 'bad')).rejects.toThrow('Groq didn’t accept that key. Copy it again from GroqCloud and paste the whole key.');
  });
});
