import { LightningElement, api } from 'lwc';
import { categoryInfo, fmtClock, getDayStart } from 'data/model';

/** Pixels per minute: an hour is 96px tall, so a 10-minute block still shows its name. */
export const PX_PER_MIN = 1.6;
/** Moves snap to this many minutes. */
export const SNAP_MIN = 15;
/** Hold this long before a block can be dragged, so a quick swipe still scrolls. */
export const HOLD_MS = 350;
/** A block is never drawn shorter than this, so its title fits. */
const MIN_HEIGHT = 20;
/** Moving more than this before the hold ends means the finger is scrolling. */
const SLOP = 8;

/**
 * Today as a calendar (RT-79): the day's blocks on an hour grid, like a
 * calendar app's day view. Hold a block and drag it up or down to move it for
 * today only; it keeps its length and may overlap others. Tap a block to
 * change it for today, or add one.
 * Fires `move` with { key, startMin, endMin }, `open` with { key } and `add`.
 */
export default class DayCalendar extends LightningElement {
  /** The day's blocks, as blocksForDate gives them. */
  @api blocks = [];
  /** Today's marks by block key: 'done' | 'skipped'. */
  @api statusByKey = {};
  /** Minutes into the day now, for the red line; -1 for none. */
  @api nowMin = -1;
  /** Meetings from the calendars (RT-108): drawn on the grid, never moved. { id, title, joinUrl, startMin, endMin } */
  @api meetings = [];
  /** Another day's plan (RT-108): no moving, no adding for today; a tap still opens a block. */
  @api viewOnly = false;

  /** A hold or drag under way: { key, y, startMin, endMin, delta, active, timer }. */
  drag = null;
  /** A drag just ended: the click that follows it is not a tap. */
  dragged = false;

  disconnectedCallback() {
    if (this.drag) clearTimeout(this.drag.timer);
  }

  /** The grid runs from the hour before the first block to the hour after the last. */
  get range() {
    const list = [...this.blocks, ...(this.meetings || [])];
    if (!list.length) return { from: getDayStart(), to: getDayStart() + 60 };
    const first = Math.min(...list.map((b) => b.startMin));
    const last = Math.max(...list.map((b) => Math.max(b.endMin, b.startMin + 30)));
    return { from: Math.floor(first / 60) * 60, to: Math.ceil(last / 60) * 60 };
  }

  get gridStyle() {
    const { from, to } = this.range;
    return `height: ${(to - from) * PX_PER_MIN}px`;
  }

  get hours() {
    const { from, to } = this.range;
    const out = [];
    for (let m = from; m <= to; m += 60) {
      out.push({ key: String(m), label: fmtClock(m).replace(':00', ''), style: `top: ${(m - from) * PX_PER_MIN}px` });
    }
    return out;
  }

  get nowLine() {
    const { from, to } = this.range;
    if (this.nowMin < from || this.nowMin > to) return null;
    return { style: `top: ${(this.nowMin - from) * PX_PER_MIN}px` };
  }

  /**
   * Blocks with their place on the grid. Overlapping blocks share the width:
   * each group of blocks that overlap one another is split into columns.
   */
  get items() {
    const { from } = this.range;
    const d = this.drag && this.drag.active ? this.drag : null;
    const meetingItems = (this.meetings || []).map((m) => ({
      b: { key: `m:${m.id}`, title: m.title, joinUrl: m.joinUrl, meeting: true },
      startMin: m.startMin,
      endMin: Math.max(m.endMin, m.startMin)
    }));
    const list = this.blocks.map((b) => {
      const shift = d && d.key === b.key ? d.delta : 0;
      const startMin = b.startMin + shift;
      const endMin = Math.max(b.endMin, b.startMin) + shift;
      return { b, startMin, endMin };
    }).concat(meetingItems).sort((x, y) => x.startMin - y.startMin || y.endMin - x.endMin);

    /** @type {Array<{ end: number }>} */
    let columns = [];
    let group = [];
    let groupEnd = -Infinity;
    const placed = [];
    const closeGroup = () => {
      group.forEach((p) => { p.cols = columns.length; });
      group = [];
      columns = [];
    };
    for (const it of list) {
      // Columns follow real times: back-to-back blocks share one column.
      const bottom = Math.max(it.endMin, it.startMin + 1);
      if (it.startMin >= groupEnd) closeGroup();
      let col = columns.findIndex((c) => c.end <= it.startMin);
      if (col < 0) {
        col = columns.length;
        columns.push({ end: bottom });
      } else {
        columns[col].end = bottom;
      }
      const p = { ...it, col, cols: 1, bottom };
      group.push(p);
      placed.push(p);
      groupEnd = Math.max(groupEnd, bottom);
    }
    closeGroup();

    return placed.map(({ b, startMin, endMin, col, cols }) => {
      const status = b.meeting ? '' : this.statusByKey[b.key];
      const { color, tint } = b.meeting ? { color: 'var(--meeting, #6366f1)', tint: 'var(--meeting-soft, #eef0ff)' } : categoryInfo(b.category);
      const height = Math.max(MIN_HEIGHT, (endMin - startMin) * PX_PER_MIN);
      const width = 100 / cols;
      const moving = d && d.key === b.key;
      const range = endMin > startMin ? `${fmtClock(startMin)}–${fmtClock(endMin)}` : fmtClock(startMin);
      return {
        key: b.key,
        isMeeting: !!b.meeting,
        joinUrl: b.joinUrl || '',
        title: b.title,
        range,
        cls: ['event', b.meeting ? 'meeting' : '', status ? `is-${status}` : '', moving ? 'is-moving' : '', height < 40 ? 'short' : ''].filter(Boolean).join(' '),
        style: `top: ${(startMin - from) * PX_PER_MIN}px; height: ${height}px; left: ${col * width}%; width: calc(${width}% - 4px); `
          + `background: ${tint}; border-left-color: ${color};`,
        label: b.meeting ? `Meeting: ${b.title}, ${range}${b.joinUrl ? '. Tap to join.' : ''}`
          : this.viewOnly ? `${b.title}, ${range}. Tap to change it.`
          : `${b.title}, ${range}${status ? `, ${status}` : ''}. Tap to change it for today, or hold and drag to move it.`
      };
    });
  }

  get isEmpty() {
    return this.blocks.length === 0 && !(this.meetings && this.meetings.length);
  }

  get emptyText() {
    return this.viewOnly ? 'Nothing planned.' : 'Nothing planned today.';
  }

  get editableToday() {
    return !this.viewOnly;
  }

  // ---- Hold, then drag (touch) ----

  handleTouchStart(event) {
    const key = event.currentTarget.dataset.key;
    const b = this.blocks.find((x) => x.key === key);
    const t = event.touches && event.touches[0];
    if (!b || !t || this.viewOnly) return;
    this.dragged = false;
    const drag = { key, y: t.clientY, startMin: b.startMin, endMin: Math.max(b.endMin, b.startMin), delta: 0, active: false, timer: 0 };
    drag.timer = setTimeout(() => {
      drag.active = true;
      this.drag = { ...drag }; // re-render: the block lifts
    }, HOLD_MS);
    this.drag = drag;
  }

  handleTouchMove(event) {
    const d = this.drag;
    const t = event.touches && event.touches[0];
    if (!d || !t) return;
    const dy = t.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dy) > SLOP) this.cancelDrag(); // scrolling, not holding
      return;
    }
    event.preventDefault(); // the page does not scroll while a block is held
    const length = d.endMin - d.startMin;
    const lowest = getDayStart() - d.startMin;
    const highest = getDayStart() + 24 * 60 - length - d.startMin;
    const delta = Math.round(dy / PX_PER_MIN / SNAP_MIN) * SNAP_MIN;
    const clamped = Math.min(highest, Math.max(lowest, delta));
    if (clamped !== d.delta) this.drag = { ...d, delta: clamped };
  }

  handleTouchEnd() {
    const d = this.drag;
    this.cancelDrag();
    if (!d || !d.active) return;
    this.dragged = true;
    if (!d.delta) return;
    this.dispatchEvent(new CustomEvent('move', {
      detail: { key: d.key, startMin: d.startMin + d.delta, endMin: d.endMin + d.delta }
    }));
  }

  cancelDrag() {
    if (this.drag) clearTimeout(this.drag.timer);
    this.drag = null;
  }

  handleOpen(event) {
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    this.dispatchEvent(new CustomEvent('open', { detail: { key: event.currentTarget.dataset.key } }));
  }

  handleAdd() {
    this.dispatchEvent(new CustomEvent('add'));
  }
}
