import { LightningElement, api } from 'lwc';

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
        if (r.id !== 'notifications') return r;
        const n = Number(this.unread) || 0;
        return { ...r, sub: n ? `${n} unread` : 'Reminders that fired' };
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
