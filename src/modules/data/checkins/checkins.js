// @ts-check
// Friendly check-ins (RT-69): a fresh start in the morning, and in the
// evening a word about the day, asking about missed blocks. They are written
// on the phone from the day's own data, shown on Today and kept in the
// notification history. A check-in never changes anything: "Open chat" only
// opens the assistant, where any change still needs approval (AI-03).
import { blocksForDate, dayOf, plansByDate, todayKey } from 'data/model';
import { stableId } from 'data/meetings';

/** The assistant settings a check-in needs (kept apart from data/ai, which loads Firebase). @param {any} settings */
const aiOf = (settings) => ({ level: 'off', ...((settings && settings.ai) || {}) });

/** @typedef {'morning' | 'evening'} CheckinSlot */
/** @typedef {{ id: string, slot: CheckinSlot, date: string, title: string, body: string, missed: string[], ask: string }} Checkin */

/**
 * Morning is 05:00–10:59, evening from 19:00 to midnight; otherwise no check-in.
 * @param {Date} now
 * @returns {CheckinSlot | null}
 */
export function slotOf(now) {
  const m = now.getHours() * 60 + now.getMinutes();
  if (m >= 5 * 60 && m < 11 * 60) return 'morning';
  if (m >= 19 * 60) return 'evening';
  return null;
}

/**
 * The check-in for this moment, or null.
 * @param {{ slot: CheckinSlot | null, date: string, blocks: { key: string, title: string, startMin: number, endMin: number, range: string }[],
 *   logs: { blockKey: string, status: string }[], ai: ReturnType<typeof aiOf>, nowMin: number }} day
 * @returns {Checkin | null}
 */
export function composeCheckin({ slot, date, blocks, logs, ai, nowMin }) {
  if (!slot || ai.level === 'off' || ai.checkins === false || !blocks.length) return null;
  const id = stableId(`checkin:${date}:${slot}`);
  if (slot === 'morning') {
    const next = blocks.find((b) => b.endMin > nowMin) || blocks[0];
    return {
      id, slot, date, missed: [],
      title: 'Good morning',
      body: `Fresh start: ${blocks.length} block${blocks.length === 1 ? '' : 's'} today, ${next.startMin <= nowMin ? "now" : "next"} is ${next.title} (${next.range}). One step at a time.`,
      ask: 'Help me plan today.'
    };
  }
  if (ai.eveningCheckins === false) return null;
  const done = new Set(logs.filter((l) => l.status === 'done').map((l) => l.blockKey));
  const missed = blocks.filter((b) => b.endMin <= nowMin && !done.has(b.key)).map((b) => b.title);
  if (missed.length && ai.askMissed !== false) {
    const list = missed.length > 3 ? `${missed.slice(0, 3).join(', ')} and ${missed.length - 3} more` : missed.join(', ');
    return {
      id, slot, date, missed,
      title: 'How did today go?',
      body: `${list} ${missed.length === 1 ? 'isn’t' : 'aren’t'} ticked yet. Want to talk about what got in the way, or move ${missed.length === 1 ? 'it' : 'them'}?`,
      ask: `I missed ${missed.join(', ')} today. What could help?`
    };
  }
  const count = done.size;
  return {
    id, slot, date, missed: [],
    title: 'Evening check-in',
    body: count ? `${count} block${count === 1 ? '' : 's'} done today. Nice work — rest well.` : 'Wind down well. Tomorrow is a fresh start.',
    ask: 'How was my day?'
  };
}

/**
 * Today's check-in from the store, kept once in the notification history.
 * @param {import('data/store').Store} store
 * @param {Date} now
 * @returns {Promise<Checkin | null>}
 */
export async function currentCheckin(store, now) {
  const slot = slotOf(now);
  if (!slot) return null;
  const ai = aiOf(await store.getSettings());
  if (ai.level === 'off' || ai.checkins === false) return null;
  const day = dayOf(now);
  const date = todayKey(now);
  const version = await store.getSchedule(date);
  if (!version) return null;
  const plans = plansByDate(await store.listDayPlans(date, date));
  const blocks = blocksForDate(version, day, plans.get(date) || null);
  const logs = await store.listBlockLogs(date, date);
  const nowMin = Math.round((now.getTime() - new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()) / 60000);
  const c = composeCheckin({ slot, date, blocks, logs, ai, nowMin });
  if (!c) return null;
  const kept = await store.listNotifications(date, date);
  if (!kept.some((n) => n.id === c.id)) {
    await store.saveNotification(/** @type {any} */ ({ id: c.id, updatedAt: Date.now(), deleted: false, date, at: now.getTime(),
      kind: 'checkin', title: c.title, body: c.body, read: false, ask: c.ask }));
  }
  return c;
}

