import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  CATEGORIES, DEFAULT_WEEK_START, addDays, blocksForDate, carryTask, categoryInfo, dateKey, fmtClock, fmtDayDate, itemScopeKey, monthKey,
  newTask, periodTitle, shiftPeriod, taskWhen
} from 'data/model';

// The levels (FR-14): Day, Month and Year from the design; Anytime holds tasks
// with no date (the global level). A day shows its block tasks too (RT-84), so
// there is no separate Blocks level.
const LEVELS = [
  { id: 'overview', label: 'Overview' },
  { id: 'day', label: 'Day' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'global', label: 'Anytime' }
];

/** The Overview's sections (RT-109), in order. Someday starts folded. */
const SECTIONS = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'later', label: 'Later' },
  { id: 'someday', label: 'Someday' }
];

const ADD_LABEL = {
  overview: 'Add a task for today',
  day: 'Add a task for this day',
  month: 'Add a task for this month',
  year: 'Add a task for this year',
  global: 'Add a task for any time'
};

/**
 * Tasks at five levels, from the TaskLists screen on the design canvas.
 * Reads and writes through data/store; fires `close` for "‹ Today".
 */
export default class TaskLists extends LightningElement {
  /** The timetable in effect today; another day reads its own version. */
  @api schedule;
  /** The current time, from the shell's clock. */
  @api now = new Date();
  /** The view to open on: the Overview (RT-109), or a level such as 'day'. */
  @api startLevel = 'overview';

  level = 'overview';
  /** Overview sections folded or open, by id (RT-109). */
  sectionOpen = { someday: false };
  /** The first day of the week from Settings, for This week. */
  weekStart = DEFAULT_WEEK_START;
  /** Days, months or years away from the current one. */
  offset = 0;
  /** 'all' or a category id. */
  category = 'all';
  /** Tasks of the period on show (for a day, its extra tasks). */
  items = [];
  /** The day's block tasks (RT-84): tasks added to its blocks, ticks of timetable tasks, and its timetable. */
  blockItems = [];
  checksByKey = {};
  daySchedule = null;
  dayPlan = null;
  /** The task open in the editor (RT-55), or null. */
  editing = null;
  editingNew = false;
  /** After moving open tasks (RT-21): what was said, and how to undo it. */
  moved = null;
  error = '';

  /** Back (RT-76): closes the task editor or the add field. Returns whether it did. */
  @api back() {
    if (this.editing) {
      this.editing = null;
      this.editingNew = false;
      return true;
    }
    return false;
  }
  unsubscribe;
  /** Counts loads, so a slow answer for an old view never replaces a newer one. */
  loads = 0;

  /** The app's + button (RT-112): a new task with all its details. */
  @api addTask() {
    this.handleNewDetailed();
  }

  wasEditing = false;

  renderedCallback() {
    // The app's + button hides while the task editor is open (RT-112).
    const editing = !!this.editing;
    if (editing !== this.wasEditing) {
      this.wasEditing = editing;
      this.dispatchEvent(new CustomEvent('editingchange', { detail: { editing } }));
    }
  }

  connectedCallback() {
    const store = getStore();
    const offs = ['items', 'blockChecks', 'dayPlans', 'scheduleVersions'].map((c) => store.subscribe(c, () => this.load()));
    this.unsubscribe = () => offs.forEach((off) => off());
    this.level = this.startLevel || 'overview';
    this.load();
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  /** The day, month or year on show. */
  get periodDate() {
    return this.level === 'day' || this.level === 'month' || this.level === 'year'
      ? shiftPeriod(this.level, this.now, this.offset)
      : this.now;
  }

  async load() {
    const turn = ++this.loads;
    const store = getStore();
    if (this.level === 'overview') {
      const [items, settings] = await Promise.all([store.listAllItems(), store.getSettings()]);
      if (turn !== this.loads) return;
      this.items = items.filter((i) => i.kind !== 'note' && !i.deleted);
      if (settings && Number.isInteger(settings.weekStart)) this.weekStart = settings.weekStart;
      return;
    }
    if (this.level !== 'day') {
      const items = await store.listItems(this.level, itemScopeKey(this.level, this.periodDate));
      if (turn === this.loads) this.items = items;
      return;
    }
    const date = dateKey(this.periodDate);
    const [items, blockItems, checks, version, plans] = await Promise.all([
      store.listItems('day', date), store.listBlockItems(date), store.listBlockChecks(date),
      store.getSchedule(date), store.listDayPlans(date, date)
    ]);
    if (turn !== this.loads) return;
    this.items = items;
    this.blockItems = blockItems;
    this.checksByKey = Object.fromEntries(checks.map((c) => [c.blockKey, c.checked]));
    this.daySchedule = version;
    this.dayPlan = plans[0] || null;
  }

  // ---- Levels, periods and the category filter ----

  get levels() {
    return LEVELS.map((l) => ({ ...l, pressed: l.id === this.level ? 'true' : 'false', cls: l.id === this.level ? 'level on' : 'level' }));
  }

  handleLevel(event) {
    this.level = event.currentTarget.dataset.id;
    this.offset = 0;
    this.items = [];
    this.load();
  }

  get isOverview() {
    return this.level === 'overview';
  }

  /** Adding from the Overview puts the task on today. */
  get addScope() {
    return this.isOverview ? 'day' : this.level;
  }

  /** Which Overview section a task belongs in, or '' to leave it out. @param {any} t */
  sectionOf(t) {
    const today = dateKey(this.now);
    const back = (this.now.getDay() - this.weekStart + 7) % 7;
    const weekEnd = addDays(today, 6 - back);
    const month = monthKey(this.now);
    const year = String(this.now.getFullYear());
    const late = (past) => (past ? (t.done ? '' : 'overdue') : null);
    if (t.scope === 'global') return 'someday';
    if (t.scope === 'year') return late(t.scopeKey < year) ?? (t.scopeKey === year ? 'year' : 'later');
    if (t.scope === 'month') return late(t.scopeKey < month) ?? (t.scopeKey === month ? 'month' : t.scopeKey.startsWith(year) ? 'year' : 'later');
    const date = t.scope === 'block' ? t.date : t.scopeKey;
    if (!date) return '';
    const past = late(date < today);
    if (past !== null) return past;
    if (date === today) return 'today';
    if (date <= weekEnd) return 'week';
    if (date.startsWith(month)) return 'month';
    return date.startsWith(year) ? 'year' : 'later';
  }

  /** "Fri 18 Dec", "December", "2027"... for a task in the Overview. @param {any} t */
  overviewWhen(t) {
    const time = taskWhen(t);
    if (t.scope === 'day' || t.scope === 'block') {
      const date = t.scope === 'block' ? t.date : t.scopeKey;
      const day = date === dateKey(this.now) ? '' : fmtDayDate(date);
      const block = t.scope === 'block' ? this.blockTitle(t.blockKey) : '';
      return [day, time, block ? `under ${block}` : ''].filter(Boolean).join(' · ');
    }
    if (t.scope === 'month') {
      const [y, m] = t.scopeKey.split('-').map(Number);
      return new Date(y, m - 1, 1, 12).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    }
    if (t.scope === 'year') return t.scopeKey;
    return time;
  }

  /** @param {string} key */
  blockTitle(key) {
    const b = this.schedule && this.schedule.blocks && this.schedule.blocks.find((x) => x.key === key);
    return b ? b.title : '';
  }

  get sections() {
    const groups = Object.fromEntries(SECTIONS.map((s) => [s.id, []]));
    this.items.filter((t) => this.matches(t.category)).forEach((t) => {
      const id = this.sectionOf(t);
      if (id) groups[id].push(t);
    });
    return SECTIONS.filter((s) => groups[s.id].length).map((s) => {
      const list = groups[s.id].sort((a, b) => Number(a.done) - Number(b.done));
      const open = this.sectionOpen[s.id] !== false;
      const left = list.filter((t) => !t.done).length;
      return {
        ...s,
        open,
        expanded: String(open),
        chevron: open ? 'chevron open' : 'chevron',
        titleCls: s.id === 'overdue' ? 'sec-title overdue' : 'sec-title',
        countText: left ? `${left} left` : 'All done',
        rows: list.map((t) => ({ ...this.row(t), when: this.overviewWhen(t) }))
      };
    });
  }

  get overviewEmpty() {
    return this.sections.length === 0;
  }

  handleSection(event) {
    const id = event.currentTarget.dataset.id;
    this.sectionOpen = { ...this.sectionOpen, [id]: this.sectionOpen[id] === false };
  }

  get showPeriod() {
    return !this.isOverview;
  }

  get isDay() {
    return this.level === 'day';
  }

  get hasPeriods() {
    return this.level === 'day' || this.level === 'month' || this.level === 'year';
  }

  get periodTitle() {
    if (this.level === 'global') return 'Anytime';
    return periodTitle(/** @type {'day'|'month'|'year'} */ (this.level), this.periodDate, this.now);
  }

  get unit() {
    return this.level === 'day' ? 'day' : this.level === 'month' ? 'month' : 'year';
  }

  get prevLabel() {
    return `Previous ${this.unit}`;
  }

  get nextLabel() {
    return `Next ${this.unit}`;
  }

  handlePrev() {
    this.moved = null;
    this.offset -= 1;
    this.load();
  }

  handleNext() {
    this.moved = null;
    this.offset += 1;
    this.load();
  }

  // ---- The day's block tasks (RT-84) ----

  /** The day's blocks, once each, with that day's own changes. */
  get dayBlocks() {
    const version = this.daySchedule || this.schedule;
    if (!this.isDay || !version) return [];
    const seen = new Set();
    return blocksForDate(version, this.periodDate, this.dayPlan).filter((b) => b.id && !seen.has(b.key) && seen.add(b.key));
  }

  /** Each block's timetable tasks, then the ones added for that day, in block order. */
  get blockTasks() {
    const out = [];
    this.dayBlocks.forEach((b) => {
      const checked = this.checksByKey[b.key] || [];
      const blockLine = `${b.title} · ${fmtClock(b.startMin)}`;
      (b.objectives || []).forEach((o) => out.push({
        id: `${b.key}:${o.id}`, objectiveId: o.id, key: b.key, text: o.text, done: checked.includes(o.id), category: b.category, blockLine
      }));
      this.blockItems.filter((i) => i.blockKey === b.key && !i.deleted).forEach((i) => out.push({
        id: i.id, itemId: i.id, key: b.key, text: i.text, done: Boolean(i.done), category: b.category, blockLine
      }));
    });
    return out;
  }

  get blockTaskRows() {
    return this.blockTasks.filter((t) => this.matches(t.category)).map((t) => ({
      ...t,
      cls: t.done ? 'btask done' : 'btask',
      dot: `background:${categoryInfo(t.category).color}`,
      removable: Boolean(t.itemId),
      deleteLabel: `Delete ${t.text}`
    }));
  }

  get hasBlockTasks() {
    return this.blockTaskRows.length > 0;
  }

  /** Ticks a block task: a timetable task is ticked for that day, an added one on itself. */
  handleBlockToggle(event) {
    const t = this.blockTasks.find((x) => x.id === event.target.dataset.id);
    if (!t) return;
    if (t.itemId) {
      const item = this.blockItems.find((i) => i.id === t.itemId);
      const changed = { ...item, done: event.target.checked };
      this.blockItems = this.blockItems.map((i) => (i.id === item.id ? changed : i));
      this.save(() => getStore().saveItem(changed));
      return;
    }
    const was = this.checksByKey[t.key] || [];
    const checked = event.target.checked ? [...was.filter((x) => x !== t.objectiveId), t.objectiveId] : was.filter((x) => x !== t.objectiveId);
    this.checksByKey = { ...this.checksByKey, [t.key]: checked };
    this.save(() => getStore().setBlockChecks(dateKey(this.periodDate), t.key, checked));
  }

  /** A task added to a block for that day can go; the timetable's own stay. */
  handleBlockTaskDelete(event) {
    const id = event.currentTarget.dataset.id;
    this.blockItems = this.blockItems.filter((i) => i.id !== id);
    this.save(() => getStore().remove('items', id));
  }

  /** What the chips count: the tasks on show, block tasks included. */
  get pool() {
    return [...this.items, ...this.blockTasks];
  }

  get chips() {
    const counts = {};
    this.pool.forEach((x) => { counts[x.category] = (counts[x.category] || 0) + 1; });
    return [{ id: 'all', label: 'All', count: this.pool.length, dot: '' }]
      .concat(CATEGORIES.map((c) => ({ id: c, label: categoryInfo(c).label, count: counts[c] || 0, dot: `background:${categoryInfo(c).color}` })))
      .map((c) => ({ ...c, hasDot: c.id !== 'all', pressed: c.id === this.category ? 'true' : 'false', cls: c.id === this.category ? 'chip on' : 'chip' }));
  }

  handleCategory(event) {
    this.category = event.currentTarget.dataset.id;
  }

  matches(category) {
    return this.category === 'all' || category === this.category;
  }

  get categoryLabel() {
    return categoryInfo(this.category).label;
  }

  // ---- Lists ----

  /** @param {any} t */
  row(t) {
    return {
      id: t.id, text: t.text, done: t.done,
      cls: t.done ? 'task done' : 'task',
      dot: `background:${categoryInfo(t.category).color}`,
      deleteLabel: `Delete ${t.text}`,
      editLabel: `Edit ${t.text}`,
      when: taskWhen(t)
    };
  }

  get rows() {
    return this.items.filter((t) => this.matches(t.category)).map((t) => this.row(t));
  }

  /** Every task on show, extra and block tasks alike, for the progress. */
  get allRows() {
    return [...this.rows, ...this.blockTaskRows];
  }

  get doneCount() {
    return this.allRows.filter((r) => r.done).length;
  }

  get progressLine() {
    const n = this.allRows.length;
    return n ? `${this.doneCount} of ${n} done` : 'No tasks yet';
  }

  get pct() {
    const n = this.allRows.length;
    return n ? Math.round((this.doneCount / n) * 100) : 0;
  }

  get barStyle() {
    return `width:${this.pct}%`;
  }

  get isEmpty() {
    return !this.rows.length;
  }

  get showEmpty() {
    return !this.isOverview && this.isEmpty;
  }

  get showRows() {
    return !this.isOverview && !this.isEmpty;
  }

  get emptyText() {
    if (this.isDay && this.hasBlockTasks) return 'No extra tasks. Only these can move to the next day.';
    return this.category === 'all'
      ? `Nothing planned for ${this.periodTitle} yet.`
      : `No ${this.categoryLabel} tasks for ${this.periodTitle}.`;
  }

  get addLabel() {
    return ADD_LABEL[this.level];
  }

  // ---- Changes ----

  async save(work) {
    this.error = '';
    try {
      await work();
    } catch (e) {
      console.error(e);
      this.error = 'Couldn’t save that. Try again.';
      this.load();
    }
  }

  handleToggle(event) {
    const item = this.items.find((t) => t.id === event.target.dataset.id);
    if (!item) return;
    const changed = { ...item, done: event.target.checked };
    this.items = this.items.map((t) => (t.id === item.id ? changed : t));
    this.save(() => getStore().saveItem(changed));
  }

  handleDelete(event) {
    const id = event.currentTarget.dataset.id;
    this.items = this.items.filter((t) => t.id !== id);
    this.save(() => getStore().remove('items', id));
  }

  /** Adds to the period on show. A new task takes the chosen category, or Personal. */
  handleAdd(event) {
    event.preventDefault();
    const input = event.target.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    const task = newTask({
      scope: /** @type {any} */ (this.addScope),
      d: this.periodDate,
      text,
      category: this.category === 'all' ? 'personal' : this.category
    });
    input.value = '';
    this.items = [...this.items, task];
    this.save(() => getStore().saveItem(task));
  }

  /** Open extra tasks on the day on show, whatever the category filter; block tasks stay with their block. */
  get openTasks() {
    return this.level === 'day' ? this.items.filter((t) => t.kind === 'task' && !t.done && !t.deleted) : [];
  }

  get nextDayKey() {
    return addDays(dateKey(this.periodDate), 1);
  }

  get canCarry() {
    return this.openTasks.length > 0;
  }

  /** "tomorrow" from today, else the next day's date. */
  get nextDayLabel() {
    return this.offset === 0
      ? 'tomorrow'
      : shiftPeriod('day', this.periodDate, 1).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }

  get carryLabel() {
    const n = this.openTasks.length;
    return `Move ${n} open ${n === 1 ? 'task' : 'tasks'} to ${this.nextDayLabel}`;
  }

  /** One action moves every open task to the next day; Undo puts them back. */
  handleCarry() {
    const before = this.openTasks;
    const to = this.nextDayKey;
    const after = before.map((t) => carryTask(t, to));
    const n = after.length;
    const when = this.nextDayLabel;
    this.items = this.items.filter((t) => !before.includes(t));
    this.moved = { text: `Moved ${n} ${n === 1 ? 'task' : 'tasks'} to ${when}.`, before };
    this.save(async () => { for (const t of after) await getStore().saveItem(t); });
  }

  handleUndoCarry() {
    const { before } = this.moved;
    this.moved = null;
    this.save(async () => { for (const t of before) await getStore().saveItem(t); });
  }

  handleEdit(event) {
    const item = this.items.find((t) => t.id === event.currentTarget.dataset.id);
    if (!item) return;
    this.editing = item;
    this.editingNew = false;
  }

  /** A new task with all its details, for the period on show. */
  handleNewDetailed() {
    this.editing = newTask({
      scope: /** @type {any} */ (this.addScope),
      d: this.periodDate,
      text: '',
      category: this.category === 'all' ? 'personal' : this.category
    });
    this.editingNew = true;
  }

  handleEditorClose() {
    this.editing = null;
    this.editingNew = false;
    this.load();
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
