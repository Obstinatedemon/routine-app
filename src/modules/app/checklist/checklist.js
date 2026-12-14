import { LightningElement, api } from 'lwc';
import { newObjective } from 'data/model';

/**
 * A list of objectives with optional sub-steps (BlockChecklist on the canvas).
 * Two modes:
 * - editable: add and remove objectives and sub-steps; fires `update` with
 *   the new list. Nothing is ticked here.
 * - otherwise: tick objectives and sub-steps; fires `toggle` with the id.
 * It never saves anything itself.
 */
export default class Checklist extends LightningElement {
  /** @type {import('data/model').Objective[]} */
  @api items = [];
  /** Ticked ids, in tick mode. */
  @api checked = [];
  @api editable = false;
  @api heading = 'Objectives';
  /** In tick mode, objectives past this many fold behind "Show all". 0 = never. */
  @api maxVisible = 0;
  /** A plain list: no sub-steps (before and after lists). */
  @api flat = false;
  @api addLabel = 'Add an objective';
  @api emptyText = 'No objectives yet.';

  expanded = {};
  showAll = false;

  get list() {
    return this.items || [];
  }

  get rows() {
    const done = new Set(this.checked || []);
    const limit = !this.editable && this.max > 0 && !this.showAll ? this.max : this.list.length;
    return this.list.slice(0, limit).map((o) => {
      const subs = o.subs || [];
      const canExpand = !this.flat && (this.editable || subs.length > 0);
      const open = canExpand && !!this.expanded[o.id];
      const subDone = subs.filter((s) => done.has(s.id)).length;
      return {
        id: o.id,
        text: o.text,
        done: done.has(o.id),
        cls: done.has(o.id) ? 'row done' : 'row',
        meta: subs.length ? `${subDone}/${subs.length} sub-steps` : '',
        canExpand,
        open,
        expandedAria: String(open),
        chevronCls: open ? 'chevron open' : 'chevron',
        expandLabel: `${open ? 'Hide' : 'Show'} sub-steps of ${o.text}`,
        removeLabel: `Remove ${o.text}`,
        subInputLabel: `Add a sub-step to ${o.text}`,
        subs: subs.map((s) => ({
          id: s.id,
          text: s.text,
          done: done.has(s.id),
          cls: done.has(s.id) ? 'sub done' : 'sub',
          removeLabel: `Remove ${s.text}`
        }))
      };
    });
  }

  get max() {
    return Number(this.maxVisible) || 0;
  }

  get title() {
    if (this.editable || !this.list.length) return this.heading;
    const done = new Set(this.checked || []);
    return `${this.heading} · ${this.list.filter((o) => done.has(o.id)).length} of ${this.list.length} done`;
  }

  /** The editor names each list in its own heading, so only tick mode shows one. */
  get showTitle() {
    return !this.editable;
  }

  get isEmpty() {
    return this.editable && !this.list.length;
  }

  get hasMore() {
    return !this.editable && this.max > 0 && this.list.length > this.max;
  }

  get moreLabel() {
    const hidden = this.list.length - this.max;
    return this.showAll ? 'Show fewer' : `Show all ${this.list.length} (${hidden} more)`;
  }

  handleMore() {
    this.showAll = !this.showAll;
  }

  handleExpand(event) {
    const id = event.currentTarget.dataset.id;
    this.expanded = { ...this.expanded, [id]: !this.expanded[id] };
  }

  handleToggle(event) {
    this.dispatchEvent(new CustomEvent('toggle', { detail: { id: event.target.dataset.id } }));
  }

  /** @param {import('data/model').Objective[]} items */
  update(items) {
    this.dispatchEvent(new CustomEvent('update', { detail: { items } }));
  }

  handleAdd(event) {
    event.preventDefault();
    const input = event.target.elements.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    const item = newObjective(text);
    if (this.flat) delete item.subs;
    this.update([...this.list, item]);
  }

  handleAddSub(event) {
    event.preventDefault();
    const parent = event.target.dataset.id;
    const input = event.target.elements.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    const sub = { id: crypto.randomUUID(), text };
    this.update(this.list.map((o) => (o.id === parent ? { ...o, subs: [...(o.subs || []), sub] } : o)));
  }

  handleRemove(event) {
    const { id, parent } = event.currentTarget.dataset;
    this.update(parent
      ? this.list.map((o) => (o.id === parent ? { ...o, subs: (o.subs || []).filter((s) => s.id !== id) } : o))
      : this.list.filter((o) => o.id !== id));
  }
}
