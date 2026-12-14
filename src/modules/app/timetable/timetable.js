import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { WEEK, blocksForDay, dateRangeLabel, editedVersion, upsertBlock, removeBlock } from 'data/model';

/**
 * The timetable editor: pick a weekday, see its blocks in time order, and add,
 * edit or delete blocks. Edits are saved as a version effective `today`, so
 * past days never change. Fires `close` when the user goes back.
 */
export default class Timetable extends LightningElement {
  /** The version in effect today. The parent keeps it current. */
  @api schedule;
  /** dateKey() of today: edits take effect from this date. */
  @api today;

  selectedDay = new Date().getDay();
  /** The block open in the form, or null for the list. */
  editing = null;
  saving = false;
  message = '';

  get days() {
    return WEEK.map((w) => {
      const on = w.day === this.selectedDay;
      return { ...w, pressed: String(on), cls: on ? 'chip on' : 'chip' };
    });
  }

  get selectedLabel() {
    return WEEK.find((w) => w.day === this.selectedDay).long;
  }

  get blocks() {
    if (!this.schedule) return [];
    return blocksForDay(this.schedule.blocks, this.selectedDay).map((b) => ({
      ...b,
      meta: [b.range, b.category, b.optional ? 'optional' : null, dateRangeLabel(b, this.today)]
        .filter(Boolean).join(' · ')
    }));
  }

  get isEmpty() {
    return this.blocks.length === 0;
  }

  get allBlocks() {
    return this.schedule ? this.schedule.blocks : [];
  }

  handleDay(event) {
    this.selectedDay = Number(event.currentTarget.dataset.day);
    this.message = '';
  }

  handleAdd() {
    this.message = '';
    this.editing = {
      title: '', start: '', end: null, days: [this.selectedDay],
      category: 'routine', optional: false, detail: '', startDate: this.today
    };
  }

  handleOpen(event) {
    this.message = '';
    const id = event.currentTarget.dataset.id;
    this.editing = this.schedule.blocks.find((b) => b.id === id) || null;
  }

  handleCancel() {
    this.editing = null;
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  async handleSave(event) {
    await this.save(upsertBlock(this.schedule.blocks, event.detail), `Saved “${event.detail.title}”.`);
  }

  async handleDelete(event) {
    const block = this.schedule.blocks.find((b) => b.id === event.detail.id);
    await this.save(removeBlock(this.schedule.blocks, event.detail.id), `Deleted “${block ? block.title : 'block'}”.`);
  }

  /** @param {import('data/model').Block[]} blocks @param {string} done */
  async save(blocks, done) {
    if (this.saving) return;
    this.saving = true;
    try {
      await getStore().saveSchedule(editedVersion(this.schedule, blocks, this.today));
      this.editing = null;
      this.message = done;
    } catch (e) {
      this.message = 'Could not save. Try again.';
    } finally {
      this.saving = false;
    }
  }
}
