import { LightningElement, api } from 'lwc';
import { getStore } from 'data/store';
import { categoryStats, youStats } from 'data/insights';
import { loadOwnStreaks } from 'data/streaks';

const R = (id, label, sub, icon) => ({ id, label, sub, icon });


/** The You tab (RT-105): the account, then the screens that used to sit in the side menu. */
const GROUPS = [
  {
    id: 'progress',
    label: 'Your progress',
    rows: [
      R('insights', 'Insights', 'Trends, gym photos, ask AI', 'M4 20V10M10 20V4M16 20v-7M22 20H2'),
      R('history', 'History', 'Every day, done and skipped', 'M12 7v5l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5'),
      R('notifications', 'Notifications', '', 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4'),
      R('meetings', 'Meetings', 'Work and personal calendars', 'M3 7h12v10H3zM15 11l6-4v10l-6-4')
    ]
  },
  {
    id: 'settings',
    label: 'Settings',
    rows: [
      R('settings', 'Settings', 'Routine, calendars, AI, voice, reminders', 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4'),
      R('profile', 'Profile', 'Your details for the assistant', 'M12 4a4 4 0 1 0 0 8 4 4 0 1 0 0-8M4 21c1-4 4-6 8-6s7 2 8 6')
    ]
  }
];

/** Fires `navigate` with { screen } and `signout`. */
export default class You extends LightningElement {
  /** The signed-in user: { name, email }. */
  @api user;
  /** Unread notifications, for the Notifications row. */
  @api unread = 0;
  /** Now, for the stat tiles. */
  @api now = new Date();

  /** Day streak, last 7 days and this month (RT-115); empty until counted. */
  stats = [];

  connectedCallback() {
    this.loadStats();
  }

  /** The tiles are extra: if counting fails, the screen shows without them. */
  async loadStats() {
    try {
      const store = getStore();
      const now = this.now || new Date();
      const [week, month, streaks] = await Promise.all([
        categoryStats(store, 'week', now),
        categoryStats(store, 'month', now),
        loadOwnStreaks(store, now)
      ]);
      this.stats = youStats(week, month, streaks.day, now).map((t) => ({ ...t, cls: t.accent ? 'stat-value accent' : 'stat-value' }));
    } catch (e) {
      console.error('You stats', e);
      this.stats = [];
    }
  }

  get hasStats() {
    return this.stats.length > 0;
  }

  get name() {
    return (this.user && (this.user.name || this.user.email)) || 'Your account';
  }

  get email() {
    return (this.user && this.user.name && this.user.email) || '';
  }

  get initial() {
    return this.name.trim().charAt(0).toUpperCase() || '?';
  }

  get groups() {
    return GROUPS.map((g) => ({
      ...g,
      rows: g.rows.map((r) => {
        const row = { ...r, iconCls: `row-icon tint-${r.id}` };
        if (r.id !== 'notifications') return row;
        const n = Number(this.unread) || 0;
        return { ...row, sub: n ? `${n} unread` : 'Reminders that fired' };
      })
    }));
  }

  handleRow(event) {
    const screen = event.currentTarget.dataset.id;
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen } }));
  }

  handleSignOut() {
    this.dispatchEvent(new CustomEvent('signout'));
  }
}
