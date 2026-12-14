import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { dateKey } from 'data/model';
import { MIN_QUERY, searchNotes } from 'data/search';

/** How far back remarks on done or skipped blocks are searched. */
export const REMARK_DAYS = 365;

/**
 * Search (RT-22): one box over tasks, timetable notes and block remarks.
 * Loads the records when it opens, then filters on every keystroke without
 * reading the store again. Fires `close` for the back button.
 */
export default class Search extends LightningElement {
  /** @type {import('data/model').ScheduleVersion | null} */
  @api schedule = null;
  @api now = new Date();

  query = '';
  /** @type {import('data/model').Item[]} */
  items = [];
  /** @type {import('data/model').BlockLog[]} */
  logs = [];
  loaded = false;
  error = '';
  focused = false;
  unsubscribe;

  connectedCallback() {
    this.load();
    this.unsubscribe = getStore().subscribe('items', () => this.load());
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  renderedCallback() {
    if (this.focused) return;
    const input = this.template.querySelector('input');
    if (input) {
      input.focus();
      this.focused = true;
    }
  }

  async load() {
    const from = new Date(this.now.getFullYear(), this.now.getMonth(), this.now.getDate() - REMARK_DAYS, 12);
    try {
      const [items, logs] = await Promise.all([
        getStore().listAllItems(),
        getStore().listBlockLogs(dateKey(from), dateKey(this.now))
      ]);
      this.items = items;
      this.logs = logs;
      this.error = '';
    } catch (e) {
      console.error('Search', e);
      this.error = 'Couldn’t load your notes. Check your connection and try again.';
    }
    this.loaded = true;
  }

  get results() {
    return searchNotes(this.query, { items: this.items, schedule: this.schedule, logs: this.logs }).map((r) => ({
      ...r,
      showTitle: r.title !== r.text,
      // Tasks can be edited and deleted from here (RT-95); remarks and timetable notes belong to their block.
      itemId: r.kind === 'task' ? r.id.slice('item_'.length) : '',
      editLabel: `Edit ${r.title}`,
      deleteLabel: `Delete ${r.title}`,
      kindLabel: r.kind === 'task' ? 'Task' : r.kind === 'remark' ? 'Remark' : 'Timetable'
    }));
  }

  get tooShort() {
    return this.query.trim().length < MIN_QUERY;
  }

  get summary() {
    if (this.tooShort) return 'Type at least 2 letters to search tasks, remarks and timetable notes.';
    const n = this.results.length;
    if (!this.loaded) return 'Loading…';
    return n ? `${n} ${n === 1 ? 'result' : 'results'}` : 'Nothing matches that.';
  }

  handleInput(event) {
    this.query = event.target.value;
  }

  // ---- Edit and delete a task (RT-95) ----

  /** The task open in the editor, or null. */
  editing = null;
  /** The task just deleted, for Undo. */
  removed = null;

  handleEdit(event) {
    this.editing = this.items.find((i) => i.id === event.currentTarget.dataset.id) || null;
    this.removed = null;
  }

  /** The editor saved, deleted or cancelled: show the results as they are now. */
  async handleEditorClose() {
    this.editing = null;
    this.focused = false;
    await this.load();
  }

  async handleDelete(event) {
    const item = this.items.find((i) => i.id === event.currentTarget.dataset.id);
    if (!item) return;
    this.items = this.items.filter((i) => i.id !== item.id);
    this.removed = item;
    try {
      await getStore().saveItem({ ...item, deleted: true });
    } catch (e) {
      this.error = 'Couldn’t delete that. Try again.';
      this.removed = null;
      await this.load();
    }
  }

  async handleUndo() {
    const item = this.removed;
    this.removed = null;
    this.items = [...this.items, item];
    await getStore().saveItem({ ...item, deleted: false });
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
