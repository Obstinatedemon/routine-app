// @ts-check
// Asking the assistant, and what happens to its proposals (RT-40, RT-41,
// RT-42, RT-43). Every read and change is written to an activity log the AI
// cannot edit; every applied change can be undone; any reply can be reported.
import { AI_PROVIDERS, aiOf, canAsk, sendToProvider } from 'data/ai';
import { applyChange, dateKey, newRecord, newTask, todaysTasks } from 'data/model';
import { periodFor } from 'data/goals';
import { buildContext, safetyReply, systemPrompt, useRequest } from 'data/assistant';

/**
 * @typedef {{ type: 'addTask', text: string, date?: string }
 *   | { type: 'completeTask', text: string }
 *   | { type: 'addGoal', title: string, horizon: 'daily' | 'monthly' | 'long', target: number, unit: string }
 *   | { type: 'markBlockDone', key: string }
 *   | { type: 'editBlock', key: string, from: string, changes: { title?: string, start?: string, end?: string } }} Proposal
 */
/**
 * @typedef {{ id: string, updatedAt: number, deleted: boolean, at: number, provider: string,
 *   kind: 'read' | 'change' | 'undo' | 'report', summary: string, undo?: any, undone?: boolean }} AiLogEntry
 */

const HHMM = /^([01]\d|2[0-4]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Keep only proposals of the allowed shapes, with sane values.
 * @param {any} p
 * @returns {p is Proposal}
 */
export function validProposal(p) {
  if (!p || typeof p !== 'object') return false;
  const text = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= 200;
  switch (p.type) {
    case 'addTask': return text(p.text) && (p.date === undefined || DATE.test(p.date));
    case 'completeTask': return text(p.text);
    case 'markBlockDone': return text(p.key);
    case 'addGoal': return text(p.title) && ['daily', 'monthly', 'long'].includes(p.horizon) && Number(p.target) > 0 && text(p.unit || 'times');
    case 'editBlock': {
      const c = p.changes || {};
      return text(p.key) && DATE.test(p.from) && Object.keys(c).length > 0
        && Object.keys(c).every((k) => ['title', 'start', 'end'].includes(k))
        && (c.title === undefined || text(c.title)) && (c.start === undefined || HHMM.test(c.start)) && (c.end === undefined || HHMM.test(c.end));
    }
    default: return false;
  }
}

/**
 * Split a reply into its text and its proposals (from a trailing JSON block).
 * @param {string} text
 * @returns {{ reply: string, proposals: Proposal[] }}
 */
export function parseReply(text) {
  const m = /```(?:json)?\s*(\{[\s\S]*?"proposals"[\s\S]*?\})\s*```/i.exec(text || '');
  if (!m) return { reply: (text || '').trim(), proposals: [] };
  let proposals = [];
  try {
    const parsed = JSON.parse(m[1]);
    proposals = Array.isArray(parsed.proposals) ? parsed.proposals.filter(validProposal) : [];
  } catch { /* not valid JSON: no proposals */ }
  return { reply: text.replace(m[0], '').trim(), proposals };
}

/**
 * What a proposal changes, in words: a title, and before and after.
 * @param {Proposal} p
 * @param {import('data/model').ScheduleVersion | null} version
 */
export function describe(p, version) {
  if (p.type === 'addTask') return { title: 'Add a task', before: '', after: `${p.text}${p.date ? ` (${p.date})` : ''}` };
  if (p.type === 'completeTask') return { title: 'Tick off a task', before: p.text, after: `${p.text} ✓` };
  if (p.type === 'addGoal') return { title: 'Add a goal', before: '', after: `${p.title}: ${p.target} ${p.unit} (${p.horizon})` };
  const b = version && version.blocks.find((x) => x.key === p.key);
  if (p.type === 'markBlockDone') return { title: 'Mark a block done', before: b ? b.title : p.key, after: `${b ? b.title : p.key} ✓ done today` };
  const show = (x) => (x ? `${x.title}, ${x.start}${x.end ? `–${x.end}` : ''}` : p.key);
  return { title: `Change a block from ${p.from}`, before: show(b), after: show(b ? { ...b, ...p.changes } : null) };
}

/** At "Act" these happen straight away (“Tick off tasks when I say so”); the rest wait for approval. */
const LOW_RISK = ['addTask', 'completeTask', 'markBlockDone'];

/** @param {import('data/store').Store} store @param {Omit<AiLogEntry, 'id' | 'updatedAt' | 'deleted' | 'at'>} e @param {number} [at] */
async function log(store, e, at = Date.now()) {
  const entry = /** @type {AiLogEntry} */ (newRecord({ ...e, at }));
  await store.putRecords('aiLog', [entry]);
  return entry;
}

/**
 * The activity log, newest first.
 * @param {import('data/store').Store} store
 * @returns {Promise<AiLogEntry[]>}
 */
export async function listLog(store) {
  return /** @type {AiLogEntry[]} */ (await store.listRecords('aiLog')).sort((a, b) => b.at - a.at);
}

/**
 * Apply one approved proposal; returns its log entry, which holds what Undo needs.
 * @param {import('data/store').Store} store
 * @param {Proposal} p
 * @param {string} provider
 * @param {Date} [now]
 */
export async function applyProposal(store, p, provider, now = new Date()) {
  const today = dateKey(now);
  if (p.type === 'addTask') {
    const d = p.date ? new Date(`${p.date}T12:00:00`) : now;
    const item = { ...newTask({ scope: 'day', d, text: p.text, category: 'personal' }), addedBy: 'ai' };
    await store.saveItem(/** @type {any} */ (item));
    return log(store, { provider, kind: 'change', summary: `Added task “${item.text}” (Added by AI)`, undo: { type: 'removeItem', id: item.id } });
  }
  if (p.type === 'completeTask') {
    const items = todaysTasks([...(await store.listDatedItems(today, today)), ...(await store.listItems('day', today))]);
    const t = items.find((i) => !i.done && i.text.trim().toLowerCase() === p.text.trim().toLowerCase());
    if (!t) throw new Error(`No open task “${p.text}” today.`);
    await store.saveItem({ ...t, done: true, updatedAt: Date.now() });
    return log(store, { provider, kind: 'change', summary: `Ticked off “${t.text}”`, undo: { type: 'reopenItem', item: t } });
  }
  if (p.type === 'addGoal') {
    const goal = /** @type {any} */ (newRecord({ horizon: p.horizon, title: p.title.trim(), unit: p.unit || 'times', target: Number(p.target),
      progress: 0, period: periodFor(p.horizon, now), auto: null, addedBy: 'ai' }));
    await store.saveGoal(goal);
    return log(store, { provider, kind: 'change', summary: `Added goal “${goal.title}”`, undo: { type: 'removeGoal', id: goal.id } });
  }
  if (p.type === 'markBlockDone') {
    const version = await store.getSchedule(today);
    const block = version && version.blocks.find((b) => b.key === p.key);
    if (!block) throw new Error('That block isn’t in today’s timetable.');
    const prev = (await store.listBlockLogs(today, today)).find((l) => l.blockKey === p.key) || null;
    await store.setBlockStatus(today, p.key, 'done');
    return log(store, { provider, kind: 'change', summary: `Marked “${block.title}” done`, undo: { type: 'restoreBlockLog', date: today, key: p.key, prev } });
  }
  // editBlock: a new timetable version from the chosen date, as any edit.
  const versions = await store.listSchedules();
  const from = p.from < today ? today : p.from;
  const sorted = [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  const base = sorted.filter((v) => v.effectiveFrom <= from).pop();
  const block = base && base.blocks.find((b) => b.key === p.key);
  if (!block) throw new Error('That block isn’t in the timetable on that date.');
  const changed = applyChange(versions, from, { type: 'upsert', block: { ...block, ...p.changes } });
  const before = changed.map((v) => versions.find((x) => x.id === v.id) || null);
  for (const v of changed) await store.saveSchedule(v);
  return log(store, { provider, kind: 'change', summary: `Changed “${block.title}” from ${from}`,
    undo: { type: 'restoreSchedules', saved: changed.map((v) => v.id), before: before.filter(Boolean) } });
}

/**
 * Undo an applied change (AI-05) and note it in the log.
 * @param {import('data/store').Store} store
 * @param {AiLogEntry} entry
 */
export async function undoChange(store, entry) {
  const u = entry.undo;
  if (!u || entry.undone) return entry;
  if (u.type === 'removeItem') await store.remove('items', u.id);
  else if (u.type === 'reopenItem') await store.saveItem({ ...u.item, done: false, updatedAt: Date.now() });
  else if (u.type === 'removeGoal') await store.remove('goals', u.id);
  else if (u.type === 'restoreBlockLog') {
    if (u.prev) await store.saveBlockLog({ ...u.prev, updatedAt: Date.now() });
    else await store.setBlockStatus(u.date, u.key, null);
  }
  else if (u.type === 'restoreSchedules') {
    const old = new Map(u.before.map((v) => [v.id, v]));
    for (const id of u.saved) {
      if (old.has(id)) await store.saveSchedule({ ...old.get(id), updatedAt: Date.now() });
      else await store.remove('scheduleVersions', id);
    }
  }
  const done = { ...entry, undone: true, updatedAt: Date.now() };
  await store.putRecords('aiLog', [done]);
  await log(store, { provider: entry.provider, kind: 'undo', summary: `Undid: ${entry.summary}` });
  return done;
}

/**
 * Report a reply (AI-06): saved with the reason for the developer to review.
 * @param {import('data/store').Store} store
 * @param {{ provider: string, reply: string, reason: string }} r
 */
export async function reportReply(store, { provider, reply, reason }) {
  await store.putRecords('aiReports', [newRecord({ at: Date.now(), provider, reply: reply.slice(0, 4000), reason })]);
  return log(store, { provider, kind: 'report', summary: `Reported a reply: ${reason}` });
}

export const GYM_NOTE = 'Photos can’t measure body fat or muscle precisely. This is only a rough visual comparison, not a medical or fitness assessment.';

/**
 * Compare gym progress photos (RT-68). Only with "Analyse with AI" on; the
 * photos go to the chosen AI for this one comparison, and the answer always
 * says that photos can't measure body fat or muscle.
 * @param {import('data/store').Store} store
 * @param {{ provider?: import('data/ai').AiProvider, older: string, newer: string, images: { mimeType: string, data: string }[] }} q
 * @param {Date} [now]
 * @returns {Promise<{ reply: string, blocked?: boolean }>}
 */
export async function compareGymPhotos(store, { provider, older, newer, images }, now = new Date()) {
  const ai = aiOf(await store.getSettings());
  if (!ai.gymAnalysis) return { reply: 'Turn on “Analyse with AI” first. No photo left this phone.', blocked: true };
  const p = provider || ai.provider;
  const allowed = canAsk(ai, p);
  if (!allowed.ok) return { reply: allowed.reason, blocked: true };
  if (!images.length) return { reply: 'Those photos aren’t on this phone.', blocked: true };
  const limit = useRequest(now);
  if (!limit.ok) return { reply: limit.message, blocked: true };
  const system = [systemPrompt('read'),
    'You compare gym progress photos. Describe only visible changes in posture, shape and definition, kindly and neutrally.',
    'Never estimate body fat, weight or muscle mass, never diagnose, and never give diet, supplement or medical advice.'].join('\n');
  const raw = await sendToProvider(p, { system, messages: [{ role: 'user',
    text: `Compare my progress photos from ${older} (first) and ${newer} (after), front, side and back where present.`, images }] });
  await log(store, { provider: p, kind: 'read', summary: `${AI_PROVIDERS[p].label} compared ${images.length} gym photos (${older} and ${newer})` });
  return { reply: `${String(raw || '').trim()}\n\n${GYM_NOTE}` };
}

/**
 * Ask the assistant. Checks the level, consent and key, answers unsafe
 * questions locally, counts the request, sends only allowed data, logs the
 * read, and at "Act" applies small changes straight away.
 * @param {import('data/store').Store} store
 * @param {{ text: string, provider?: import('data/ai').AiProvider,
 *   history?: import('data/ai').AiMessage[], images?: { mimeType: string, data: string }[] }} q
 * @param {Date} [now]
 * @returns {Promise<{ reply: string, proposals: Proposal[], applied: AiLogEntry[], blocked?: boolean }>}
 */
export async function ask(store, { text, provider, history = [], images = [] }, now = new Date()) {
  const ai = aiOf(await store.getSettings());
  const p = provider || ai.provider;
  const allowed = canAsk(ai, p);
  if (!allowed.ok) return { reply: allowed.reason, proposals: [], applied: [], blocked: true };
  const safe = safetyReply(text);
  if (safe) return { reply: safe, proposals: [], applied: [] };
  const consent = /** @type {import('data/ai').AiConsent} */ (ai.consents[p]);
  if (images.length && !consent.categories.includes('uploads')) {
    return { reply: 'Allow “Photos, screenshots and documents you upload” for this AI in Settings first. Nothing was sent.', proposals: [], applied: [], blocked: true };
  }
  const limit = useRequest(now);
  if (!limit.ok) return { reply: limit.message, proposals: [], applied: [], blocked: true };
  const ctx = await buildContext(store, consent.categories, now);
  const system = `${systemPrompt(ai.level)}\n\nThe user's data (JSON):\n${JSON.stringify(ctx)}`;
  const raw = await sendToProvider(p, { system, messages: [...history, { role: 'user', text, images }] });
  await log(store, { provider: p, kind: 'read', summary: `${AI_PROVIDERS[p].label} read: ${consent.categories.join(', ')}` });
  const parsed = parseReply(raw);
  if (ai.level === 'read') return { reply: parsed.reply, proposals: [], applied: [] };
  const applied = [];
  let proposals = parsed.proposals;
  if (ai.level === 'act') {
    for (const prop of proposals.filter((x) => LOW_RISK.includes(x.type))) {
      try {
        applied.push(await applyProposal(store, prop, p, now));
      } catch { /* left for the owner to see */ }
    }
    proposals = proposals.filter((x) => !LOW_RISK.includes(x.type));
  }
  return { reply: parsed.reply, proposals, applied };
}
