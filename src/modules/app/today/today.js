import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { currentCheckin, slotOf } from 'data/checkins';
import { UPCOMING_DAYS, meetingRows, setPlacement, upcomingMeetingDays } from 'data/meetings';
import {
  blocksForDate, blockNotes, categoryInfo, currentAndNext, dateKey, dayOf, daySeconds, todayKey, fmtClock, fmtMinutes, plansByDate, todaysTasks, upcomingBlocks
} from 'data/model';
import { inARowText, loadOwnStreaks } from 'data/streaks';
import { clockInfo } from 'data/clocks';
import { ACCEPT, saveFile } from 'data/files';

/** Checklist ids of today-only tasks start with this, so ticks know where to go. */
const TODAY_TASK = 'task:';

const STATUS_LINE = { done: 'Done ✓', skipped: 'Skipped' };
/** How an earlier block stands (RT-83). */
const EARLIER_CHIP = { done: 'Done ✓', skipped: 'Skipped' };

/** Dot colour for "Free time" and "Sleep", which are not real blocks. */
const IDLE_COLOR = '#c8c8c3';

const pad = (n) => String(n).padStart(2, '0');

/** A before or after list as one line: "Banana eaten · Gym bag packed". */
const listLine = (list) => (list || []).map((i) => i.text).join(' · ');

/**
 * Today, as on the ClockToday screen: a live clock, the block running now with
 * time left and progress, and the next two blocks. The shell loads the schedule
 * and passes the time in every second; this component reads and writes today's
 * done/skipped marks through the store.
 */
/** Meeting avatars (RT-112): soft tints, as on the design. */
const AVATARS = [
  'background: #e0e7ff; color: #3730a3',
  'background: #dcfce7; color: #166534',
  'background: #fef3c7; color: #92400e',
  'background: #fce7f3; color: #9d174d'
];

/** "Design review" → "DR"; one word gives its first two letters. */
export function initialsOf(title) {
  const words = String(title || '').match(/[\p{L}\p{N}]+/gu) || [];
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export default class Today extends LightningElement {
  /** The timetable version in effect today. */
  @api schedule;

  _now = new Date();
  /** Today's marks: block key -> 'done' | 'skipped'. */
  statusByKey = {};
  /** Today's remarks: block key -> text. */
  remarkByKey = {};
  /** Today's marks in full, with remarks and files (RT-83). */
  logByKey = {};
  /** Whether "Earlier today" is open, and which of its blocks are. */
  earlierOpen = false;
  /** Coming up starts open and folds away (RT-107). */
  comingOpen = true;
  /** Documents for an earlier block: everything we accept except photos, which have their own button. */
  docAccept = ACCEPT.split(',').filter((t) => t !== 'image/*').join(',');
  earlierKeys = {};
  /** Key of the block whose "Any remarks?" panel is open, or ''. */
  remarkOpenFor = '';
  focusRemark = false;
  /** Today's ticked objectives: block key -> ids. */
  checksByKey = {};
  /** dateKey() the marks were loaded for; a new day reloads them. */
  loadedFor = '';
  /** Spoken to screen readers after a tap. */
  announcement = '';
  error = '';
  /** Day and block streaks (RT-15); empty until counted. */
  streaks = { day: 0, blocks: {} };
  /** Today's and tomorrow's one-day swaps (RT-54), by date. */
  plans = new Map();
  /** Today's tasks (RT-55): dated today, or on today's list. */
  tasks = [];
  connected = false;
  unsubscribe;
  /** The friendly check-in on show (RT-69), and the part of the day it is for. */
  checkin = null;
  checkinSlot;

  /** The current time, updated by the shell every second. */
  @api
  get now() {
    return this._now;
  }
  set now(value) {
    this._now = value;
    if (this.connected && todayKey(value) !== this.loadedFor) this.loadMarks();
    if (this.connected && slotOf(value) !== this.checkinSlot) this.loadCheckin();
  }

  connectedCallback() {
    this.connected = true;
    const store = getStore();
    const offs = [
      store.subscribe('blockLogs', () => { this.loadMarks(); this.loadCheckin(); }),
      store.subscribe('blockChecks', () => this.loadMarks()),
      store.subscribe('settings', () => { this.refreshStreaks(); this.loadClocks(); }),
      store.subscribe('dayPlans', () => this.loadPlans()),
      store.subscribe('items', () => this.loadTasks()),
      store.subscribe('meetings', () => this.loadMeetings())
    ];
    this.unsubscribe = () => offs.forEach((off) => off());
    this.loadMarks();
    this.loadClocks();
    this.loadCheckin();
  }

  async loadCheckin() {
    this.checkinSlot = slotOf(this._now);
    try {
      this.checkin = await currentCheckin(getStore(), this._now);
    } catch (e) {
      console.error('Check-in', e);
    }
  }

  /** "Open chat": the assistant opens with the check-in's question ready; nothing is sent or changed. */
  handleOpenChat() {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'assistant', draft: this.checkin.ask } }));
  }

  /** Time zones the owner added in Settings (RT-57). */
  clockZones = [];

  async loadClocks() {
    try {
      const settings = await getStore().getSettings();
      this.clockZones = (settings && settings.clocks) || [];
    } catch (e) {
      console.error('Clocks', e);
    }
  }

  /** Each extra clock: city, time, and the day when it isn't today here. */
  get extraClocks() {
    return this.clockZones.map((tz) => {
      const c = clockInfo(tz, this.now);
      return { tz, city: c.city, time: c.time, day: c.day === 'Today' ? '' : c.day, label: `${c.city} ${c.time}, ${c.rel}` };
    });
  }

  get hasExtraClocks() {
    return this.clockZones.length > 0;
  }

  /** Tasks added to a block for today only (RT-78). */
  blockItems = [];

  async loadTasks() {
    const date = todayKey(this._now);
    try {
      const [dated, day] = await Promise.all([getStore().listDatedItems(date, date), getStore().listItems('day', date)]);
      this.tasks = todaysTasks([...dated, ...day]);
      this.blockItems = this.tasks.filter((t) => t.scope === 'block');
    } catch (e) {
      console.error('Tasks', e);
    }
  }

  /** Today's meetings from the calendars (RT-35). */
  meetings = [];

  /** The next days' meetings (RT-102), and whether that list is open. */
  upcomingMeetings = [];
  upcomingOpen = false;

  async loadMeetings() {
    const date = todayKey(this._now);
    const [y, mo, d] = date.split('-').map(Number);
    const last = dateKey(new Date(y, mo - 1, d + UPCOMING_DAYS, 12));
    try {
      const list = await getStore().listMeetings(date, last);
      if (date !== todayKey(this._now)) return;
      this.meetings = list.filter((m) => m.date === date);
      this.upcomingMeetings = upcomingMeetingDays(list, date);
    } catch (e) {
      console.error('Meetings', e);
    }
  }

  /** Hidden meetings (RT-58) show only after "Show hidden". */
  showHiddenMeetings = false;

  get meetingRowsAll() {
    return meetingRows(this.meetings, this.blocks);
  }

  get meetingsToday() {
    return this.meetingRowsAll.filter((m) => this.showHiddenMeetings || !m.hidden).map((m, i) => ({
      ...m,
      initials: initialsOf(m.title),
      avatarStyle: AVATARS[i % AVATARS.length]
    }));
  }

  get hasUpcomingMeetings() {
    return this.upcomingMeetings.length > 0;
  }

  get upcomingMeetingsLabel() {
    const n = this.upcomingMeetings.reduce((sum, d) => sum + d.items.length, 0);
    return `Upcoming meetings (${n})`;
  }

  get upcomingExpanded() {
    return String(this.upcomingOpen);
  }

  handleUpcomingMeetings() {
    this.upcomingOpen = !this.upcomingOpen;
  }

  get hasMeetings() {
    return this.meetings.length > 0;
  }

  get hiddenMeetingsLabel() {
    const n = this.meetingRowsAll.filter((m) => m.hidden).length;
    if (!n) return '';
    if (this.showHiddenMeetings) return 'Hide hidden meetings';
    return n === 1 ? 'Show 1 hidden meeting' : `Show ${n} hidden meetings`;
  }

  handleShowHidden() {
    this.showHiddenMeetings = !this.showHiddenMeetings;
  }

  /** Meetings placed under one block, for the Now card. */
  meetingsIn(key) {
    return this.meetingRowsAll.filter((m) => m.where === 'block' && m.blockKey === key);
  }

  async handlePlacement(event) {
    const m = this.meetings.find((x) => x.id === event.target.dataset.id);
    if (!m) return;
    await setPlacement(getStore(), m, event.target.value);
    await this.loadMeetings();
  }

  async loadPlans() {
    const d = dayOf(this._now);
    const tomorrow = dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 12));
    try {
      this.plans = plansByDate(await getStore().listDayPlans(dateKey(d), tomorrow));
    } catch (e) {
      console.error('Day plans', e);
    }
  }

  disconnectedCallback() {
    this.connected = false;
    if (this.unsubscribe) this.unsubscribe();
  }

  async loadMarks() {
    const date = todayKey(this._now);
    this.loadedFor = date;
    this.loadPlans();
    this.loadTasks();
    this.loadMeetings();
    const [logs, checks] = await Promise.all([getStore().listBlockLogs(date, date), getStore().listBlockChecks(date)]);
    if (date !== this.loadedFor) return; // the day changed while loading
    this.statusByKey = Object.fromEntries(logs.map((l) => [l.blockKey, l.status]));
    this.remarkByKey = Object.fromEntries(logs.filter((l) => l.remark).map((l) => [l.blockKey, l.remark]));
    this.logByKey = Object.fromEntries(logs.map((l) => [l.blockKey, l]));
    this.checksByKey = Object.fromEntries(checks.map((c) => [c.blockKey, c.checked]));
    this.refreshStreaks();
  }

  /** Streaks are extra: if counting fails, Today carries on without them. */
  async refreshStreaks() {
    try {
      this.streaks = await loadOwnStreaks(getStore(), this._now);
    } catch (e) {
      console.error('Streaks', e);
    }
  }

  get dayStreak() {
    const n = this.streaks.day;
    return n > 0 ? `${n}-day streak` : '';
  }

  /** @param {string} key */
  inARow(key) {
    return inARowText(this.streaks.blocks[key]);
  }

  /**
   * Shows the new status at once, then saves it in the background. If the save
   * fails, the stored marks are read back and an error is shown.
   * @param {'done' | 'skipped' | null} status
   * @param {string} spoken
   */
  async mark(status, spoken) {
    const b = this.currentBlock;
    if (!b) return;
    const date = todayKey(this._now);
    const next = { ...this.statusByKey };
    if (status) next[b.key] = status;
    else delete next[b.key];
    this.statusByKey = next;
    // Undo and Skip drop the remark with the done mark; Mark done asks again.
    const remarks = { ...this.remarkByKey };
    delete remarks[b.key];
    this.remarkByKey = remarks;
    this.remarkOpenFor = status === 'done' && b.askRemark ? b.key : '';
    this.focusRemark = !!this.remarkOpenFor;
    this.error = '';
    this.announcement = `${b.title} ${spoken}`;
    try {
      await getStore().setBlockStatus(date, b.key, status);
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }

  /** Tick or untick a task of the block running now; saved for today only. */
  async handleCheck(event) {
    const b = this.currentBlock;
    if (!b) return;
    const id = event.detail.id;
    if (id.startsWith(TODAY_TASK)) {
      await this.toggleBlockItem(id.slice(TODAY_TASK.length));
      return;
    }
    await this.toggleCheck(b.key, id);
  }

  /** Ticks or unticks one of a block's timetable tasks for today. */
  async toggleCheck(key, id) {
    const was = this.checksByKey[key] || [];
    const checked = was.includes(id) ? was.filter((x) => x !== id) : [...was, id];
    this.checksByKey = { ...this.checksByKey, [key]: checked };
    this.error = '';
    try {
      await getStore().setBlockChecks(todayKey(this._now), key, checked);
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }

  /** A today-only task of the running block, ticked or unticked. @param {string} itemId */
  async toggleBlockItem(itemId) {
    const item = this.blockItems.find((i) => i.id === itemId);
    if (!item) return;
    const changed = { ...item, done: !item.done, updatedAt: Date.now() };
    this.blockItems = this.blockItems.map((i) => (i.id === itemId ? changed : i));
    this.error = '';
    try {
      await getStore().saveItem(changed);
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadTasks();
    }
  }

  /** Save the remark on today's done mark. The block is already done, so an empty remark just closes the panel. */
  async handleRemarkSave() {
    const b = this.currentBlock;
    const field = this.template.querySelector('textarea[name="remark"]');
    const text = field ? field.value.trim() : '';
    this.remarkOpenFor = '';
    if (!b || !text) return;
    this.remarkByKey = { ...this.remarkByKey, [b.key]: text };
    this.error = '';
    this.announcement = 'Remark saved';
    try {
      await getStore().setBlockStatus(todayKey(this._now), b.key, 'done', text);
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }

  handleRemarkSkip() {
    this.remarkOpenFor = '';
  }

  renderedCallback() {
    if (!this.focusRemark) return;
    const field = this.template.querySelector('textarea[name="remark"]');
    if (field) {
      field.focus();
      this.focusRemark = false;
    }
  }

  handleDone() {
    this.mark('done', 'marked done');
  }

  handleSkip() {
    this.mark('skipped', 'skipped');
  }

  handleUndo() {
    this.mark(null, 'back to not done');
  }

  /** The real block running now, or null for free time and sleep. */
  get currentBlock() {
    const b = currentAndNext(this.blocks, this.now).current;
    return b && b.id ? b : null;
  }

  get dateLine() {
    return this.now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }

  get clock() {
    const h = this.now.getHours();
    return {
      hm: `${h % 12 || 12}:${pad(this.now.getMinutes())}`,
      sec: `:${pad(this.now.getSeconds())}`,
      period: h < 12 ? 'AM' : 'PM',
      label: this.now.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })
    };
  }

  get blocks() {
    return this.schedule ? blocksForDate(this.schedule, dayOf(this.now), this.plans.get(todayKey(this.now))) : [];
  }

  get upcomingList() {
    return this.schedule ? upcomingBlocks(this.schedule, this.now, 2, this.plans) : [];
  }

  /** A new account has no blocks at all yet (RT-47). */
  get noTimetable() {
    return !this.schedule || !this.schedule.blocks || this.schedule.blocks.length === 0;
  }

  handleAddFirst() {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'timetable' } }));
  }

  /** The Now card: a real block, or Free time / Sleep until the next one. */
  get current() {
    const state = currentAndNext(this.blocks, this.now);
    const b = state.current;
    if (b && b.id) {
      const { label, color } = categoryInfo(b.category);
      const pct = Math.round(state.progress * 100);
      const notes = blockNotes(this.schedule, this.now, b);
      const mine = this.blockItems.filter((i) => i.blockKey === b.key);
      const status = this.statusByKey[b.key];
      const meetings = this.meetingsIn(b.key);
      return {
        isBlock: true,
        meetings,
        hasMeetings: meetings.length > 0,
        isPending: !status,
        statusLine: (STATUS_LINE[status] || '') + (status === 'done' && this.remarkByKey[b.key] ? ` · Remark: ${this.remarkByKey[b.key]}` : ''),
        askingRemark: status === 'done' && this.remarkOpenFor === b.key,
        title: b.title,
        time: [b.range, label, b.optional ? 'optional' : '', this.inARow(b.key)].filter(Boolean).join(' · '),
        left: `${fmtMinutes(Math.ceil(state.secondsLeft / 60))} left`,
        pct: String(pct),
        fillStyle: `width: ${Math.max(3, pct)}%`,
        dotStyle: `background: ${color}`,
        notes: notes.join(' · '),
        // One checklist (RT-78): tasks set in the timetable, then those added for today only.
        objectives: [...(b.objectives || []), ...mine.map((i) => ({ id: TODAY_TASK + i.id, text: i.text }))],
        after: b.after || [],
        afterLine: listLine(b.after),
        // The after list is a hint until the block is done, then a checklist.
        showAfterHint: !status && !!listLine(b.after),
        showAfter: status === 'done' && !!listLine(b.after),
        hasObjectives: !!((b.objectives && b.objectives.length) || mine.length),
        checked: [...(this.checksByKey[b.key] || []), ...mine.filter((i) => i.done).map((i) => TODAY_TASK + i.id)]
      };
    }
    const next = this.upcomingList[0];
    if (!next) {
      return { isBlock: false, title: 'Nothing scheduled', time: 'Add blocks in the timetable', left: '', dotStyle: `background: ${IDLE_COLOR}` };
    }
    // Before the first block of the day, or with nothing left today: sleep. Between blocks: free time.
    const asleep = next.tomorrow || (b && !b.id);
    const mins = fmtMinutes(Math.ceil(next.secondsUntil / 60));
    return {
      isBlock: false,
      title: asleep ? 'Sleep' : 'Free time',
      time: `Until ${next.title}${next.tomorrow ? ' tomorrow' : ''} at ${fmtClock(next.startMin)}`,
      left: asleep ? `${mins} to go` : `${mins} free`,
      dotStyle: `background: ${IDLE_COLOR}`
    };
  }

  get upcoming() {
    return this.upcomingList.map((u, i) => {
      const { label, color } = categoryInfo(u.category);
      const notes = blockNotes(this.schedule, this.now, u);
      return {
        id: `${u.tomorrow ? 't' : 'd'}-${u.id || u.key}`,
        label: i === 0 ? 'Up next' : 'After that',
        title: u.title,
        time: u.range,
        inText: u.tomorrow ? `Tomorrow · ${fmtClock(u.startMin)}` : `in ${fmtMinutes(Math.ceil(u.secondsUntil / 60))}`,
        taskLine: [label + (u.optional ? ' · optional' : ''), this.inARow(u.key)].filter(Boolean).concat(notes).join(' · '),
        beforeLine: listLine(u.before),
        afterLine: listLine(u.after),
        dotStyle: `background: ${color}`,
        badge: fmtClock(u.startMin).replace(/\s?[AP]M$/i, ''),
        badgeStyle: `color: ${color}; background: color-mix(in srgb, ${color} 14%, transparent)`,
        cls: i === 0 ? 'up divided' : 'up'
      };
    });
  }

  get hasUpcoming() {
    return this.upcoming.length > 0;
  }

  // ---- Earlier today (RT-83): blocks that are over, latest first ----

  get earlierBlocks() {
    const min = Math.floor(daySeconds(this.now) / 60);
    // The running block hasn't ended, so it stays on the Now card.
    return this.blocks
      .filter((b) => b.endMin <= min)
      .sort((a, b) => b.startMin - a.startMin);
  }

  get hasEarlier() {
    return this.earlierBlocks.length > 0;
  }

  get earlierLabel() {
    const n = this.earlierBlocks.length;
    const done = this.earlierBlocks.filter((b) => this.statusByKey[b.key] === 'done').length;
    return `${n} ${n === 1 ? 'block' : 'blocks'} · ${done} done`;
  }

  /** Missed blocks still waiting for a tick, as a pill on the heading (RT-112). */
  get earlierOpenCount() {
    return this.earlierBlocks.filter((b) => !this.statusByKey[b.key]).length;
  }

  get earlierOpenLabel() {
    return `${this.earlierOpenCount} open`;
  }

  get earlierExpanded() {
    return String(this.earlierOpen);
  }

  get earlierChevron() {
    return this.earlierOpen ? 'chevron open' : 'chevron';
  }

  get earlier() {
    return this.earlierBlocks.map((b) => {
      const status = this.statusByKey[b.key];
      const open = Boolean(this.earlierKeys[b.key]);
      const checked = this.checksByKey[b.key] || [];
      const mine = this.blockItems.filter((i) => i.blockKey === b.key);
      const tasks = [
        ...(b.objectives || []).map((o) => ({ id: o.id, text: o.text, done: checked.includes(o.id) })),
        ...mine.map((i) => ({ id: TODAY_TASK + i.id, text: i.text, done: Boolean(i.done) }))
      ].map((t) => ({ ...t, cls: t.done ? 'e-task done' : 'e-task', mark: t.done ? '✓' : '○' }));
      const log = status === 'done' ? this.logByKey[b.key] || null : null;
      const files = (log && log.attachments) || [];
      return {
        key: b.key,
        title: b.title,
        time: b.range,
        chip: EARLIER_CHIP[status] || 'Not marked',
        chipCls: `e-chip ${status || 'pending'}`,
        summary: [
          tasks.length ? `${tasks.filter((t) => t.done).length} of ${tasks.length} tasks` : '',
          log && log.remark ? 'remark' : '',
          files.length ? `${files.length} ${files.length === 1 ? 'file' : 'files'}` : ''
        ].filter(Boolean).join(' · '),
        dotStyle: `background: ${categoryInfo(b.category).color}`,
        open,
        expanded: String(open),
        chevronCls: open ? 'chevron open' : 'chevron',
        label: `${b.title}, ${b.range}, ${(EARLIER_CHIP[status] || 'not marked').replace(' ✓', '').toLowerCase()}`,
        tasks,
        hasTasks: tasks.length > 0,
        pending: !status,
        log,
        hasNote: !!(log && (log.remark || files.length)),
        photoLabel: `Add a photo to ${b.title}`,
        docLabel: `Add a document to ${b.title}`
      };
    });
  }

  get comingExpanded() {
    return String(this.comingOpen);
  }

  get comingChevron() {
    return this.comingOpen ? 'chevron open' : 'chevron';
  }

  handleComingToggle() {
    this.comingOpen = !this.comingOpen;
  }

  /**
   * A photo or document for a block that was missed (RT-107): it counts as proof,
   * so the block is marked done, late, with the file on its mark.
   */
  async handleEarlierFiles(event) {
    const input = event.target;
    const key = input.dataset.key;
    const picked = [...(input.files || [])];
    input.value = '';
    if (!picked.length) return;
    const b = this.blocks.find((x) => x.key === key);
    const added = [];
    const failed = [];
    for (const f of picked) {
      try {
        added.push(await saveFile(f));
      } catch (e) {
        failed.push(e && e.message === 'too-big' ? `${f.name} is over 20 MB.` : `Couldn’t keep ${f.name}.`);
      }
    }
    this.error = failed.join(' ');
    if (!added.length) return;
    const date = todayKey(this._now);
    this.statusByKey = { ...this.statusByKey, [key]: 'done' };
    try {
      await getStore().setBlockStatus(date, key, 'done');
      await this.loadMarks();
      const log = this.logByKey[key];
      if (log) await getStore().saveBlockLog({ ...log, attachments: [...(log.attachments || []), ...added], updatedAt: Date.now() });
      await this.loadMarks();
      this.announcement = b ? `${b.title} marked done with ${added.length === 1 ? 'a file' : `${added.length} files`}` : '';
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }

  /** Undo on an earlier block: back to not marked. */
  async handleEarlierUndo(event) {
    const key = event.currentTarget.dataset.key;
    const b = this.blocks.find((x) => x.key === key);
    const next = { ...this.statusByKey };
    delete next[key];
    this.statusByKey = next;
    this.announcement = b ? `${b.title} back to not marked` : '';
    this.error = '';
    try {
      await getStore().setBlockStatus(todayKey(this._now), key, null);
      await this.loadMarks();
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }

  handleEarlierToggle() {
    this.earlierOpen = !this.earlierOpen;
  }

  handleEarlierRow(event) {
    const key = event.currentTarget.dataset.key;
    this.earlierKeys = { ...this.earlierKeys, [key]: !this.earlierKeys[key] };
  }

  /** Marks an earlier block done, late; then it can take a remark and files. */
  async handleEarlierDone(event) {
    const key = event.currentTarget.dataset.key;
    const b = this.blocks.find((x) => x.key === key);
    this.statusByKey = { ...this.statusByKey, [key]: 'done' };
    this.announcement = b ? `${b.title} marked done` : '';
    this.error = '';
    try {
      await getStore().setBlockStatus(todayKey(this._now), key, 'done');
    } catch (e) {
      this.error = 'Couldn’t save that. Try again.';
      this.announcement = this.error;
      await this.loadMarks();
    }
  }
}
