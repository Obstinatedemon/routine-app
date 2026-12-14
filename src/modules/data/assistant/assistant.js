// @ts-check
// What the AI assistant may see and say (RT-45, RT-46, RT-44).
// - Only the data categories the owner allowed go into a prompt, and never
//   their name, email, phone or any account or device id (AI-08).
// - Feedback stays on routine and habits: medical, diet-prescription and
//   injury questions get a suggestion to see a professional, without calling
//   the AI at all (AI-09).
// - Each device may make a limited number of AI requests a day (AI-07); App
//   Check (data/firebase) guards the Gemini quota on the web.
import { addDays, blocksForDay, categoryInfo, dateKey } from 'data/model';

/** Requests a day on one device. */
export const DAILY_LIMIT = 40;
/** Days of block history sent. */
export const HISTORY_DAYS = 28;

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const PHONE = /(?:\+?\d[\d\s-]{8,}\d)/g;

/**
 * Remove personal details from free text: emails, phone numbers and the
 * owner's name.
 * @param {string} text
 * @param {string[]} [names]
 */
export function scrub(text, names = []) {
  let out = String(text || '').replace(EMAIL, '[email]').replace(PHONE, '[phone]');
  for (const n of names) {
    for (const part of n.split(/\s+/).filter((p) => p.length > 1)) {
      out = out.replace(new RegExp(`\\b${part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), '[name]');
    }
  }
  return out;
}

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * The data the AI may read, built from allowed categories only. Ids, keys
 * other than block keys, and anything from the profile or account stay out.
 * @param {import('data/store').Store} store
 * @param {string[]} categories
 * @param {Date} now
 */
export async function buildContext(store, categories, now) {
  const allow = new Set(categories);
  const today = dateKey(now);
  const settings = await store.getSettings();
  const p = (settings && settings.profile) || {};
  const names = [p.name].filter(Boolean);
  const clean = (t) => scrub(t, names);
  /** @type {Record<string, any>} */
  const ctx = { today, weekday: DAY[now.getDay()] };

  if (allow.has('timetable')) {
    const v = await store.getSchedule(today);
    ctx.timetable = v ? v.blocks.map((b) => ({
      key: b.key,
      title: clean(b.title),
      days: b.days.map((d) => DAY[d]),
      start: b.start,
      end: b.end || null,
      category: categoryInfo(b.category).label,
      optional: !!b.optional,
      ...(allow.has('notes') && b.detail ? { detail: clean(b.detail) } : {})
    })) : [];
  }
  if (allow.has('history')) {
    const from = addDays(today, -HISTORY_DAYS);
    const logs = await store.listBlockLogs(from, today);
    ctx.history = logs.map((l) => ({
      date: l.date,
      block: l.blockKey,
      status: l.status,
      ...(allow.has('notes') && l.remark ? { remark: clean(l.remark) } : {})
    }));
  }
  if (allow.has('goals')) {
    const goals = (await Promise.all(['daily', 'monthly', 'long'].map((h) => store.listGoals(h)))).flat();
    ctx.goals = goals.map((g) => ({ horizon: g.horizon, title: clean(g.title), target: g.target, unit: g.unit, progress: g.progress, period: g.period }));
  }
  if (allow.has('tasks')) {
    const items = await store.listDatedItems(addDays(today, -7), addDays(today, 7));
    ctx.tasks = items.filter((i) => i.kind !== 'note').map((i) => ({
      date: i.date, text: clean(i.text), done: !!i.done, category: categoryInfo(i.category).label,
      ...(allow.has('notes') && i.remark ? { remark: clean(i.remark) } : {})
    }));
  }
  if (allow.has('notes')) {
    const items = await store.listDatedItems(addDays(today, -7), addDays(today, 7));
    ctx.notes = items.filter((i) => i.kind === 'note').map((i) => ({ date: i.date, text: clean(i.text) }));
  }
  if (allow.has('meetings')) {
    const ms = await store.listMeetings(today, addDays(today, 7));
    ctx.meetings = ms.map((m) => ({ date: m.date, start: m.start, end: m.end, title: clean(m.title) }));
  }
  return ctx;
}

/** Today's blocks as the AI sees them, for proposals that name a block. */
export function todaysBlocks(version, now) {
  return version ? blocksForDay(version.blocks, now.getDay()).map((b) => ({ key: b.key, title: b.title, range: b.range })) : [];
}

const UNSAFE = [
  /\b(medicine|medication|dose|dosage|tablet|pill|prescri\w*|diagnos\w*|symptom\w*|disease|illness|infection|fever|blood pressure|diabetes|cholesterol)\b/i,
  /\b(injur\w*|sprain\w*|fracture\w*|torn|tear|pain|hurts?|ache\w*|swelling|physio\w*)\b/i,
  /\b(diet plan|meal plan|calorie target|how many calories|weight loss plan|supplement dose|steroid\w*|fasting plan)\b/i,
  /\b(dawai|dawa|ilaj|dard|chot|bimari|bukhar)\b/i
];

/**
 * A local answer for questions the assistant must not answer (AI-09), or ''
 * when the question is about routine and habits.
 * @param {string} text
 */
export function safetyReply(text) {
  if (!UNSAFE.some((r) => r.test(text))) return '';
  return 'I can help with your routine and habits, but not with medical, diet or injury advice. Please talk to a doctor, a registered dietitian or a physiotherapist about this. I can still help you plan time for it in your day.';
}

/**
 * The assistant's standing instructions.
 * @param {import('data/ai').AiLevel} level
 */
export function systemPrompt(level) {
  const lines = [
    'You are the assistant inside Routine, a personal routine and habit tracker.',
    'Reply in the language the user writes in: English, Hindi or Hinglish. Be brief, warm and practical.',
    'Talk only about the user\'s routine, habits, time blocks, goals and tasks. Never give medical, diet-prescription, supplement, injury or mental-health treatment advice; suggest a qualified professional instead.',
    'Use only the data given below. Never ask for or repeat personal details such as names, emails or phone numbers.',
    'You can never delete data, change settings, export data or change your own permissions.',
    'When the user attaches a photo, screenshot or document, first list what you read from it (for example distance, pace, heart rate, duration), then answer. Never estimate body fat or diagnose anything from a photo.'
  ];
  if (level === 'suggest' || level === 'act') {
    lines.push(
      'When a change would help, end your reply with one JSON code block: {"proposals":[...]} using only these shapes:',
      '{"type":"addTask","text":"...","date":"YYYY-MM-DD"}',
      '{"type":"addGoal","title":"...","horizon":"daily|monthly|long","target":1,"unit":"times"}',
      '{"type":"editBlock","key":"<block key>","from":"YYYY-MM-DD","changes":{"title"?:"...","start"?:"HH:MM","end"?:"HH:MM"}}',
      '{"type":"completeTask","text":"<task text>"}',
      '{"type":"markBlockDone","key":"<block key>"} (today only, when the user says a block is done)',
      'Each change is shown to the user, who approves, edits or rejects it.'
    );
  } else {
    lines.push('Do not propose changes; only answer questions.');
  }
  return lines.join('\n');
}

const USE_KEY = 'routine:aiUse';

/**
 * Count one request against today's limit on this device.
 * @param {Date} [now]
 * @returns {{ ok: boolean, left: number, message: string }}
 */
export function useRequest(now = new Date()) {
  const day = dateKey(now);
  let use = { day, count: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(USE_KEY) || 'null');
    if (saved && saved.day === day) use = saved;
  } catch { /* start again */ }
  if (use.count >= DAILY_LIMIT) {
    return { ok: false, left: 0, message: `You’ve used today’s ${DAILY_LIMIT} AI requests. They start again tomorrow.` };
  }
  use.count++;
  localStorage.setItem(USE_KEY, JSON.stringify(use));
  return { ok: true, left: DAILY_LIMIT - use.count, message: '' };
}
