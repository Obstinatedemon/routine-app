// @ts-check
// The AI assistant's providers, keys and consent (RT-64, RT-38, RT-39).
// Every AI uses the owner's own account (RT-122): they paste their own API
// key, never the app's. The key stays on this device only, never in the
// database, logs or prompts. No request is made to a provider before the
// owner has agreed to what it may read, and revoking stops the next request.

/** @typedef {'gemini' | 'claude' | 'openai' | 'groq'} AiProvider */
/** @typedef {'off' | 'read' | 'suggest' | 'act'} AiLevel */
/** @typedef {{ at: number, categories: string[] }} AiConsent */
/**
 * @typedef {{ level?: AiLevel, provider?: AiProvider, consents?: Partial<Record<AiProvider, AiConsent>>,
 *   checkins?: boolean, gymAnalysis?: boolean }} AiSettings
 */
/** @typedef {{ role: 'user' | 'assistant', text: string, images?: { mimeType: string, data: string }[] }} AiMessage */

export const AI_PROVIDERS = {
  gemini: {
    label: 'Gemini', company: 'Google', model: 'gemini-3.8-flash', site: 'Google AI Studio',
    // Asked at once when the main model is overloaded or busy (RT-124): faster, higher free limits.
    fallbackModel: 'gemini-3.5-flash-lite',
    keyUrl: 'https://aistudio.google.com/app/apikey',
    cost: 'Free to start: Google gives every account a free daily allowance. On the free allowance, Google may use what’s sent to improve its products.',
    steps: [
      'Tap “Get my key”. Google AI Studio opens; sign in with your Google account.',
      'Tap “Create API key”. If it asks for a project, pick the one it suggests.',
      'Tap the copy icon next to the new key.',
      'Come back to Routine, tap “Paste”, then “Save key”.'
    ]
  },
  claude: {
    label: 'Claude', company: 'Anthropic', model: 'claude-sonnet-5-5', site: 'Claude Console',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    cost: 'Paid: you buy API credit in the Claude Console. A Claude Pro or Max plan doesn’t cover it.',
    steps: [
      'Tap “Get my key”. The Claude Console opens; sign in or create an account.',
      'Open Billing and add some credit (a few dollars lasts a long time).',
      'Go to API keys, tap “Create key”, name it Routine, and copy it. It’s shown only once.',
      'Come back to Routine, tap “Paste”, then “Save key”.'
    ]
  },
  openai: {
    label: 'ChatGPT', company: 'OpenAI', model: 'gpt-5-mini', site: 'OpenAI Platform',
    keyUrl: 'https://platform.openai.com/api-keys',
    cost: 'Paid: you buy API credit on the OpenAI Platform. A ChatGPT Plus or Pro plan doesn’t cover it.',
    steps: [
      'Tap “Get my key”. The OpenAI Platform opens; sign in with your ChatGPT account.',
      'Open Settings › Billing and add some credit.',
      'Go to API keys, tap “Create new secret key”, name it Routine, and copy it. It’s shown only once.',
      'Come back to Routine, tap “Paste”, then “Save key”.'
    ]
  },
  groq: {
    label: 'Groq', company: 'Groq', model: 'openai/gpt-oss-120b', site: 'GroqCloud', noFiles: true,
    keyUrl: 'https://console.groq.com/keys',
    cost: 'Free, and very fast: no card needed. The free plan has daily limits, and Groq can’t read photos or documents.',
    steps: [
      'Tap “Get my key”. GroqCloud opens; sign in with Google or your email.',
      'Tap “Create API Key”, name it Routine, and tap Submit.',
      'Copy the key (it starts with gsk_). It’s shown only once.',
      'Come back to Routine, tap “Paste”, then “Save key”.'
    ]
  }
};

/** What the AI may read; notes, meetings and uploads are off until chosen. */
export const AI_CATEGORIES = [
  { id: 'timetable', label: 'Timetable', on: true },
  { id: 'history', label: 'Block history and streaks', on: true },
  { id: 'tasks', label: 'Tasks', on: true },
  { id: 'notes', label: 'Notes and remarks', on: false },
  { id: 'meetings', label: 'Calendar meetings', on: false },
  { id: 'uploads', label: 'Photos, screenshots and documents you upload', on: false }
];

export const AI_LEVELS = [
  { value: 'off', label: 'Off' },
  { value: 'read', label: 'Read: answers questions about your data' },
  { value: 'suggest', label: 'Suggest: proposes changes you approve' },
  { value: 'act', label: 'Act on small things: adds tasks and ticks them off' }
];

/**
 * The AI settings with defaults filled in.
 * @param {import('data/model').Settings | null} settings
 * @returns {Required<Pick<AiSettings, 'level' | 'provider' | 'consents'>> & AiSettings}
 */
export function aiOf(settings) {
  const ai = (settings && settings.ai) || {};
  return { ...ai, level: ai.level || 'off', provider: ai.provider || 'gemini', consents: ai.consents || {} };
}

// ---- Keys: this device only ----

const KEY_STORE = 'routine:aiKeys';

function keys() {
  try {
    return JSON.parse(localStorage.getItem(KEY_STORE) || '{}');
  } catch {
    return {};
  }
}

/** @param {AiProvider} provider */
export function hasKey(provider) {
  return !!keys()[provider];
}

/** @param {AiProvider} provider @param {string} key */
export function saveKey(provider, key) {
  const all = keys();
  all[provider] = key.trim();
  localStorage.setItem(KEY_STORE, JSON.stringify(all));
}

/** @param {AiProvider} provider */
export function removeKey(provider) {
  const all = keys();
  delete all[provider];
  localStorage.setItem(KEY_STORE, JSON.stringify(all));
}

// ---- Consent (AI-01) and revoking (AI-02) ----

/** Cached chat and context for the assistant, cleared when consent changes. */
export const CHAT_CACHE = 'routine:aiChat';

/**
 * Record the owner's agreement for one provider and the categories it may read.
 * @param {AiSettings} ai
 * @param {AiProvider} provider
 * @param {string[]} categories
 * @param {number} [now]
 * @returns {AiSettings}
 */
export function grantConsent(ai, provider, categories, now = Date.now()) {
  const known = AI_CATEGORIES.map((c) => c.id);
  return { ...ai, consents: { ...(ai.consents || {}), [provider]: { at: now, categories: categories.filter((c) => known.includes(c)) } } };
}

/**
 * Take one provider's access away; the next request to it is blocked and the
 * cached chat is deleted.
 * @param {AiSettings} ai
 * @param {AiProvider} provider
 * @returns {AiSettings}
 */
export function revokeConsent(ai, provider) {
  const consents = { ...(ai.consents || {}) };
  delete consents[provider];
  try {
    sessionStorage.removeItem(CHAT_CACHE);
  } catch { /* no session storage */ }
  return { ...ai, consents };
}

/**
 * Whether a request may go to this provider now, and if not, why.
 * @param {AiSettings} ai
 * @param {AiProvider} provider
 * @returns {{ ok: boolean, reason: string }}
 */
export function canAsk(ai, provider) {
  const p = AI_PROVIDERS[provider];
  if (!ai.level || ai.level === 'off') return { ok: false, reason: 'The assistant is off. Turn it on in Settings › AI assistant.' };
  if (!(ai.consents || {})[provider]) return { ok: false, reason: `Allow ${p.label} in Settings › AI assistant first.` };
  if (!hasKey(provider)) return { ok: false, reason: `Add your ${p.company} API key in Settings › AI assistant.` };
  return { ok: true, reason: '' };
}

// ---- Sending ----

const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
const GROQ_API = 'https://api.groq.com/openai/v1';

export class AiError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** @param {Response} res @param {string} company */
async function checked(res, company) {
  // Google answers a wrong key with 400 API_KEY_INVALID, the others with 401.
  if (res.status === 400 && company === 'Google') {
    const body = await res.json().catch(() => ({}));
    if (/API_KEY_INVALID|API key not valid/i.test(JSON.stringify(body))) throw new AiError(`${company} refused the API key. Check it in Settings › AI assistant.`, 'key');
    // The provider's own reason, for the log; it never holds the key or the prompt.
    console.error('AI request refused', res.status, body && body.error && body.error.message);
    throw new AiError(`${company} couldn’t answer (error 400). Try again.`, 'failed');
  }
  if (res.status === 401 || res.status === 403) throw new AiError(`${company} refused the API key. Check it in Settings › AI assistant.`, 'key');
  if (res.status === 429) throw new AiError(`${company} is busy, or your quota is used up. Try again later.`, 'busy');
  if (res.status >= 500) throw new AiError(`${company} is overloaded right now (error ${res.status}). Try again in a minute.`, 'busy');
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    console.error('AI request refused', res.status, body && body.error && body.error.message);
    throw new AiError(`${company} couldn’t answer (error ${res.status}). Try again.`, 'failed');
  }
  return res.json();
}

/**
 * A conversation every provider accepts (RT-123): no empty messages (a reply
 * that was only a proposal has no text), starting with the owner, and turns
 * alternating, with back-to-back turns of one side joined.
 * @param {AiMessage[]} messages
 * @returns {AiMessage[]}
 */
export function cleanMessages(messages) {
  /** @type {AiMessage[]} */
  const out = [];
  for (const m of messages) {
    const text = (m.text || '').trim();
    const images = m.images || [];
    if (!text && !images.length) continue;
    if (!out.length && m.role !== 'user') continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      out[out.length - 1] = { ...last, text: [last.text, text].filter(Boolean).join('\n\n'), images: [...(last.images || []), ...images] };
    } else out.push({ role: m.role, text: text || 'What does this show?', ...(images.length ? { images } : {}) });
  }
  return out;
}

/**
 * Send a conversation to one provider and return its text reply. Callers check
 * canAsk first; this never logs the key or the messages. An overloaded
 * provider is tried once more after a moment.
 * @param {AiProvider} provider
 * @param {{ system: string, messages: AiMessage[] }} request
 * @returns {Promise<string>}
 */
export async function sendToProvider(provider, { system, messages }) {
  const clean = cleanMessages(messages);
  const p = AI_PROVIDERS[provider];
  if (p.noFiles && clean.some((m) => m.images && m.images.length)) {
    throw new AiError(`${p.label} can’t read photos or documents. Choose Gemini, Claude or ChatGPT in Settings › AI assistant to ask about a file.`, 'unsupported');
  }
  try {
    return await sendOnce(provider, system, clean);
  } catch (e) {
    if (!(e instanceof AiError) || e.code !== 'busy') throw e;
    // A busy Gemini (overloaded, or the free per-minute limit) hands over to its lighter model (RT-124).
    if (p.fallbackModel) return sendOnce(provider, system, clean, p.fallbackModel);
    if (!/overloaded/.test(e.message)) throw e;
    await new Promise((r) => setTimeout(r, RETRY_MS));
    return sendOnce(provider, system, clean);
  }
}

/** Wait before trying an overloaded provider again. */
export const RETRY_MS = 1500;

/**
 * One request to one provider.
 * @param {AiProvider} provider
 * @param {string} system
 * @param {AiMessage[]} messages
 * @param {string} [model]  another of the provider's models (Gemini's fallback)
 * @returns {Promise<string>}
 */
async function sendOnce(provider, system, messages, model) {
  const p = AI_PROVIDERS[provider];
  const key = keys()[provider];
  if (provider === 'gemini') {
    const id = model || p.model;
    const res = await fetch(`${GEMINI_API}/models/${id}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        // Think briefly: the default (high) makes every answer slow (RT-123).
        // Flash-Lite already thinks near-off by default, so it gets no setting.
        ...(id === p.model ? { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } } : {}),
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.text }, ...(m.images || []).map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } }))]
        }))
      })
    });
    const data = await checked(res, p.company);
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    const text = parts.filter((x) => !x.thought).map((x) => x.text || '').join('').trim();
    if (!text) throw new AiError('Google gave an empty answer. Try asking again, a little differently.', 'failed');
    return text;
  }
  if (provider === 'claude') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: p.model,
        max_tokens: 1500,
        system,
        messages: messages.map((m) => ({
          role: m.role,
          content: [{ type: 'text', text: m.text },
            ...(m.images || []).map((i) => ({ type: i.mimeType === 'application/pdf' ? 'document' : 'image', source: { type: 'base64', media_type: i.mimeType, data: i.data } }))]
        }))
      })
    });
    const data = await checked(res, p.company);
    return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  }
  if (provider === 'groq') {
    const res = await fetch(`${GROQ_API}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: p.model,
        reasoning_effort: 'low',
        messages: [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.text }))]
      })
    });
    const data = await checked(res, p.company);
    const text = ((data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '').trim();
    if (!text) throw new AiError('Groq gave an empty answer. Try asking again, a little differently.', 'failed');
    return text;
  }
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: p.model,
      messages: [{ role: 'system', content: system }, ...messages.map((m) => ({
        role: m.role,
        content: [{ type: 'text', text: m.text },
          ...(m.images || []).map((i) => (i.mimeType === 'application/pdf'
            ? { type: 'file', file: { filename: 'upload.pdf', file_data: `data:${i.mimeType};base64,${i.data}` } }
            : { type: 'image_url', image_url: { url: `data:${i.mimeType};base64,${i.data}` } }))]
      }))]
    })
  });
  const data = await checked(res, p.company);
  return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
}

/**
 * Check a key with its provider before keeping it (RT-122). Listing the
 * models costs nothing and needs a valid key.
 * @param {AiProvider} provider
 * @param {string} key
 * @returns {Promise<void>} rejects with an AiError saying what's wrong
 */
export async function testKey(provider, key) {
  const p = AI_PROVIDERS[provider];
  const k = key.trim();
  if (!k) throw new AiError(`Paste your ${p.company} API key first.`, 'key');
  let res;
  try {
    if (provider === 'gemini') res = await fetch(`${GEMINI_API}/models?pageSize=1`, { headers: { 'x-goog-api-key': k } });
    else if (provider === 'claude') {
      res = await fetch('https://api.anthropic.com/v1/models?limit=1', {
        headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
      });
    } else if (provider === 'groq') res = await fetch(`${GROQ_API}/models`, { headers: { authorization: `Bearer ${k}` } });
    else res = await fetch('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${k}` } });
  } catch {
    throw new AiError(`Couldn’t reach ${p.company}. Check your internet connection and try again.`, 'network');
  }
  if (res.ok) return;
  if ([400, 401, 403].includes(res.status)) {
    throw new AiError(`${p.company} didn’t accept that key. Copy it again from ${p.site} and paste the whole key.`, 'key');
  }
  await checked(res, p.company);
}
