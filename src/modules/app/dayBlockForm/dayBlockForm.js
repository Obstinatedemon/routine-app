import { LightningElement, api } from 'lwc';
import { CATEGORIES, categoryInfo, dayMin, toMin } from 'data/model';

/**
 * Change one block for today only, or add a block for today (RT-79): title,
 * times and category, and the tasks added to it for today. The weekly
 * timetable stays as it is.
 * Fires `save` with { title, category, start, end }, `cancel`, `remove` (a block
 * added for today), `addtask` with { text } and `removetask` with { id }.
 */
export default class DayBlockForm extends LightningElement {
  /** The block as shown today, or null to add one. */
  @api block = null;
  /** Today-only tasks of this block. */
  @api tasks = [];
  /** Whether the block was added for today, so it can be removed. */
  @api removable = false;

  error = '';

  get isNew() {
    return !this.block;
  }

  get heading() {
    return this.isNew ? 'Add a block for today' : `Change ${this.block.title} for today`;
  }

  /** What the owner has typed so far; a re-render (an error, say) keeps it. */
  _draft = null;

  /** The fields as typed, or else as the block has them. */
  get draft() {
    if (this._draft) return this._draft;
    const b = this.block;
    return {
      title: b ? b.title : '',
      start: b ? b.start : '',
      end: b && b.end && b.end !== '24:00' ? b.end : '',
      category: b ? b.category : 'personal'
    };
  }

  handleField(event) {
    const { name, value } = event.target;
    this._draft = { ...this.draft, [name]: value };
  }

  get categoryOptions() {
    const current = this.draft.category;
    return CATEGORIES.map((c) => ({ value: c, label: categoryInfo(c).label, selected: c === current }));
  }

  get taskRows() {
    return (this.tasks || []).map((t) => ({ id: t.id, text: t.text, removeLabel: `Remove ${t.text}` }));
  }

  get hasTasks() {
    return this.taskRows.length > 0;
  }

  handleSave(event) {
    event.preventDefault();
    const form = this.template.querySelector('form.fields');
    const value = (name) => form.querySelector(`[name="${name}"]`).value.trim();
    // Read the fields as they are now, and keep them for the next render.
    this._draft = { title: value('title'), start: value('start'), end: value('end'), category: value('category') };
    const { title, start, end } = this._draft;
    if (!title) {
      this.error = 'Give the block a name.';
      return;
    }
    if (!start || !end) {
      this.error = 'Pick a start and an end time.';
      return;
    }
    // Times before the day start count after midnight, so 23:00–01:00 is fine.
    let from = dayMin(toMin(start));
    let to = dayMin(toMin(end));
    if (to <= from) to += 24 * 60;
    if (to - from >= 24 * 60 || from === to) {
      this.error = 'The end must come after the start.';
      return;
    }
    this.error = '';
    this.dispatchEvent(new CustomEvent('save', { detail: { title, category: value('category'), start, end } }));
  }

  handleTaskAdd(event) {
    event.preventDefault();
    const input = event.currentTarget.querySelector('input');
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    this.dispatchEvent(new CustomEvent('addtask', { detail: { text } }));
  }

  handleTaskRemove(event) {
    this.dispatchEvent(new CustomEvent('removetask', { detail: { id: event.currentTarget.dataset.id } }));
  }

  handleRemove() {
    this.dispatchEvent(new CustomEvent('remove'));
  }

  handleCancel() {
    this.dispatchEvent(new CustomEvent('cancel'));
  }
}
