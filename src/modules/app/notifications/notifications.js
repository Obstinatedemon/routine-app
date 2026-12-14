import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { dateKey, fmtClock } from 'data/model';

/** Kinds in the filter, as on the design; later phases add focus, calls, AI and meetings. */
const KINDS = [
  { id: 'reminder', label: 'Reminders', bg: '#3c4043', icon: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4' },
  { id: 'alarm', label: 'Alarms', bg: '#b91c1c', icon: 'M12 8v5l3 2M5 3L2 6M19 3l3 3M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z' },
  { id: 'task', label: 'Tasks', bg: '#7c3aed', icon: 'M5 4h14v16H5zM9 12l2 2 4-4' },
  { id: 'checkin', label: 'Check-ins', bg: '#0f766e', icon: 'M4 5h16v11H9l-5 4zM8 10h.01M12 10h.01M16 10h.01' }
];
/** Days shown at first, and added by "Show earlier days". */
export const DAYS_STEP = 7;

const noon = (d, back) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - back, 12);

/**
 * Notification history by day (RT-71), from the Notifications design: every
 * reminder that fired, newest first, grouped by day, with unread ones marked.
 * Tapping one marks it read; "Mark all read" clears them all. Fires `close`.
 */
export default class Notifications extends LightningElement {
  @api now = new Date();

  /** @type {import('data/model').AppNotification[]} */
  list = [];
  days = DAYS_STEP;
  filter = 'all';
  loaded = false;
  error = '';
  unsubscribe;

  connectedCallback() {
    this.load();
    this.unsubscribe = getStore().subscribe('notifications', () => this.load());
  }

  disconnectedCallback() {
    if (this.unsubscribe) this.unsubscribe();
  }

  get from() {
    return dateKey(noon(this.now, this.days - 1));
  }

  async load() {
    try {
      this.list = await getStore().listNotifications(this.from, dateKey(this.now));
      this.error = '';
    } catch (e) {
      console.error('Notifications', e);
      this.error = 'Couldn’t load your notifications. Check your connection and try again.';
    }
    this.loaded = true;
  }

  get unread() {
    return this.list.filter((n) => !n.read);
  }

  get unreadLine() {
    const n = this.unread.length;
    return n ? `${n} unread` : 'All caught up';
  }

  get noneUnread() {
    return this.unread.length === 0;
  }

  get chips() {
    return [{ id: 'all', label: 'All' }].concat(KINDS).map((k) => ({
      id: k.id, label: k.label, pressed: String(this.filter === k.id), cls: this.filter === k.id ? 'chip on' : 'chip'
    }));
  }

  /** "Today · Mon 14 Dec", "Yesterday · Sun 13 Dec", then "Sat 12 Dec". */
  dayLabel(key) {
    const [y, m, d] = key.split('-').map(Number);
    const short = new Date(y, m - 1, d, 12).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    if (key === dateKey(this.now)) return `Today · ${short}`;
    if (key === dateKey(noon(this.now, 1))) return `Yesterday · ${short}`;
    return short;
  }

  get groups() {
    const shown = this.list
      .filter((n) => this.filter === 'all' || n.kind === this.filter)
      .sort((a, b) => b.at - a.at);
    const byDay = new Map();
    for (const n of shown) {
      if (!byDay.has(n.date)) byDay.set(n.date, []);
      const kind = KINDS.find((k) => k.id === n.kind) || KINDS[0];
      const t = new Date(n.at);
      byDay.get(n.date).push({
        id: n.id,
        title: n.title,
        body: n.body,
        time: fmtClock(t.getHours() * 60 + t.getMinutes()),
        unread: !n.read,
        cls: n.read ? 'item' : 'item unread',
        iconStyle: `background: ${kind.bg}`,
        icon: kind.icon,
        label: `${n.title}, ${n.read ? 'read' : 'unread'}`,
        isCheckin: n.kind === 'checkin',
        chatKey: `${n.id}-chat`
      });
    }
    return [...byDay.entries()].map(([date, items]) => ({ date, label: this.dayLabel(date), items }));
  }

  get isEmpty() {
    return this.loaded && !this.error && this.groups.length === 0;
  }

  get emptyText() {
    return this.filter === 'all'
      ? `No notifications in the last ${this.days} days.`
      : `Nothing of this kind in the last ${this.days} days.`;
  }

  handleFilter(event) {
    this.filter = event.currentTarget.dataset.id;
  }

  /** Show the change at once, then save it. */
  markRead(items) {
    const ids = new Set(items.map((n) => n.id));
    this.list = this.list.map((n) => (ids.has(n.id) ? { ...n, read: true } : n));
    Promise.all(items.map((n) => getStore().saveNotification({ ...n, read: true }))).catch((e) => {
      console.error('Notifications', e);
      this.error = 'Couldn’t save that. Try again.';
    });
  }

  handleItem(event) {
    const n = this.list.find((x) => x.id === event.currentTarget.dataset.id);
    if (n && !n.read) this.markRead([n]);
  }

  /** A check-in's "Open chat" (RT-69): opens the assistant with its question ready, nothing sent. */
  handleOpenChat(event) {
    const n = this.list.find((x) => x.id === event.currentTarget.dataset.id);
    if (!n) return;
    if (!n.read) this.markRead([n]);
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: 'assistant', draft: n.ask || '' } }));
  }

  handleMarkAll() {
    if (this.unread.length) this.markRead(this.unread);
  }

  handleEarlier() {
    this.days += DAYS_STEP;
    this.load();
  }

  handleBack() {
    this.dispatchEvent(new CustomEvent('close'));
  }
}
