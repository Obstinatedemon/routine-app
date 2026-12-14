// @ts-check
// The AI assistant's providers, keys and consent (RT-64, RT-38, RT-39).
// Gemini goes through Firebase AI Logic (no key in the app). Claude and
// ChatGPT use a key the owner pastes; it stays on this device only, never in
// the database, logs or prompts. No request is made to a provider before the
// owner has agreed to what it may read, and revoking stops the next request.
import { getAI, getGenerativeModel, GoogleAIBackend } from 'firebase/ai';
import { firebaseApp } from 'data/firebase';

/** @typedef {'gemini' | 'claude' | 'openai'} AiProvider */
/** @typedef {'off' | 'read' | 'suggest' | 'act'} AiLevel */
/** @typedef {{ at: number, categories: string[] }} AiConsent */
/**
 * @typedef {{ level?: AiLevel, provider?: AiProvider, consents?: Partial<Record<AiProvider, AiConsent>>,
 *   checkins?: boolean, gymAnalysis?: boolean }} AiSettings
 */
/** @typedef {{ role: 'user' | 'assistant', text: string, images?: { mimeType: string, data: string }[] }} AiMessage */

export const AI_PROVIDERS = {
  gemini: { label: 'Gemini', company: 'Google', model: 'gemini-3.8-flash', needsKey: false },
  claude: { label: 'Claude', company: 'Anthropic', model: 'claude-sonnet-5-5', needsKey: true },
  openai: { label: 'ChatGPT', company: 'OpenAI', model: 'gpt-5-mini', needsKey: true }
};

/** What the AI may read; notes, meetings and uploads are off until chosen. */
export const AI_CATEGORIES = [
  { id: 'timetable', label: 'Timetable', on: true },
  { id: 'history', label: 'Block history and streaks', on: true },
  { id: 'goals', label: 'Goals', on: true },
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
  return !AI_PROVIDERS[provider].needsKey || !!keys()[provider];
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

export class AiError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/** @param {Response} res @param {string} company */
async function checked(res, company) {
  if (res.status === 401 || res.status === 403) throw new AiError(`${company} refused the API key. Check it in Settings › AI assistant.`, 'key');
  if (res.status === 429) throw new AiError(`${company} is busy, or your quota is used up. Try again later.`, 'busy');
  if (!res.ok) throw new AiError(`${company} couldn’t answer. Try again.`, 'failed');
  return res.json();
}

/**
 * Send a conversation to one provider and return its text reply. Callers check
 * canAsk first; this never logs the key or the messages.
 * @param {AiProvider} provider
 * @param {{ system: string, messages: AiMessage[] }} request
 * @returns {Promise<string>}
 */
export async function sendToProvider(provider, { system, messages }) {
  const p = AI_PROVIDERS[provider];
  if (provider === 'gemini') {
    const ai = getAI(firebaseApp(), { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, { model: p.model, systemInstruction: system });
    try {
      const r = await model.generateContent({
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.text }, ...(m.images || []).map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } }))]
        }))
      });
      return r.response.text();
    } catch (e) {
      if (/quota|429|exhausted/i.test(String(e && e.message))) throw new AiError('Gemini is busy, or today’s free quota is used up. Try again later.', 'busy');
      throw new AiError('Gemini couldn’t answer. Try again.', 'failed');
    }
  }
  const key = keys()[provider];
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
