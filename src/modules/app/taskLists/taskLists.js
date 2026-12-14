import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import {
  CATEGORIES, addDays, blocksForDate, carryTask, categoryInfo, dateKey, itemScopeKey, newTask, periodTitle, shiftPeriod, taskWhen
} from 'data/model';

// The five levels (FR-14). The design has Blocks, Day, Month and Year;
// Anytime holds tasks with no date (the global level).
const LEVELS = [
  { id: 'blocks', label: 'Blocks' },
  { id: 'day', label: 'Day' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'global', label: 'Anytime' }
];

const ADD_LABEL = {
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
  /** The timetable in effect today: the Blocks level lists its blocks. */
  @api schedule;
  /** The current time, from the shell's clock. */
  @api now = new Date();

  level = 'day';
  /** Days, months or years away from the current one. */
  offset = 0;
  /** 'all' or a category id. */
  category = 'all';
  /** Tasks of the period on show, or today's block tasks on the Blocks level. */
  items = [];
  /** The key of the block whose add field is open on the Blocks level. */
  addingTo = '';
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
    if (this.addingTo) {
      this.addingTo = '';
      return true;
    }
    return false;
  }
  unsubscribe;
  /** Counts loads, so a slow answer for an old view never replaces a newer one. */
  loads = 0;

  connectedCallback() {
    this.unsubscribe = getStore().subscribe('items', () => this.load());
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
    const items = this.level === 'blocks'
      ? await store.listBlockItems(dateKey(this.now))
      : await store.listItems(this.level, itemScopeKey(this.level, this.periodDate));
    if (turn === this.loads) this.items = items;
  }

  // ---- Levels, periods and the category filter ----

  get levels() {
    return LEVELS.map((l) => ({ ...l, pressed: l.id === this.level ? 'true' : 'false', cls: l.id === this.level ? 'level on' : 'level' }));
  }

  handleLevel(event) {
    this.level = event.currentTarget.dataset.id;
    this.offset = 0;
    this.addingTo = '';
    this.items = [];
    this.load();
  }

  get isBlocks() {
    return this.level === 'blocks';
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

  /** Today's blocks, once per block, as the Blocks level lists them. */
  get todaysBlocks() {
    if (!this.schedule) return [];
    const seen = new Set();
    return blocksForDate(this.schedule, this.now).filter((b) => b.id && !seen.has(b.key) && seen.add(b.key));
  }

  /** What the chips count: tasks on show, or today's blocks on the Blocks level. */
  get pool() {
    return this.isBlocks ? this.todaysBlocks : this.items;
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

  get doneCount() {
    return this.rows.filter((r) => r.done).length;
  }

  get progressLine() {
    const n = this.rows.length;
    return n ? `${this.doneCount} of ${n} done` : 'No tasks yet';
  }

  get pct() {
    const n = this.rows.length;
    return n ? Math.round((this.doneCount / n) * 100) : 0;
  }

  get barStyle() {
    return `width:${this.pct}%`;
  }

  get isEmpty() {
    return !this.rows.length;
  }

  get emptyText() {
    return this.category === 'all'
      ? `Nothing planned for ${this.periodTitle} yet.`
      : `No ${this.categoryLabel} tasks for ${this.periodTitle}.`;
  }

  get addLabel() {
    return ADD_LABEL[this.level];
  }

  get blocks() {
    return this.todaysBlocks.filter((b) => this.matches(b.category)).map((b) => {
      const info = categoryInfo(b.category);
      return {
        key: b.key,
        title: b.title,
        time: b.range,
        category: info.label,
        dot: `background:${info.color}`,
        rows: this.items.filter((t) => t.blockKey === b.key).map((t) => this.row(t)),
        adding: this.addingTo === b.key,
        addButtonLabel: `Add a task to ${b.title}`,
        inputLabel: `Task for ${b.title}`
      };
    });
  }

  get noBlocks() {
    return this.isBlocks && !this.blocks.length;
  }

  get noBlocksText() {
    return this.category === 'all' ? 'No blocks today.' : `No ${this.categoryLabel} blocks today.`;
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
      scope: /** @type {any} */ (this.level),
      d: this.periodDate,
      text,
      category: this.category === 'all' ? 'personal' : this.category
    });
    input.value = '';
    this.items = [...this.items, task];
    this.save(() => getStore().saveItem(task));
  }

  /** Open tasks on the day on show, whatever the category filter. */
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
      scope: /** @type {any} */ (this.level),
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

  handleOpenBlockAdd(event) {
    this.addingTo = event.currentTarget.dataset.key;
  }

  /** Focus the block's add field once it opens. */
  renderedCallback() {
    if (!this.addingTo) return;
    const input = this.template.querySelector(`form[data-key="${this.addingTo}"] input`);
    if (input && !input.dataset.focused) {
      input.dataset.focused = 'true';
      input.focus();
    }
  }

  /** Block tasks are for today only and take the block's category. */
  handleBlockAdd(event) {
    event.preventDefault();
    const key = event.target.dataset.key;
    const block = this.todaysBlocks.find((b) => b.key === key);
    const input = event.target.querySelector('input');
    const text = input.value.trim();
    if (!block || !text) return;
    const task = newTask({ scope: 'block', d: this.now, text, category: block.category, blockKey: key });
    input.value = '';
    this.items = [...this.items, task];
    this.save(() => getStore().saveItem(task));
  }

  handleBlockAddKey(event) {
    if (event.key === 'Escape') this.addingTo = '';
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
