import { LightningElement, api } from 'lwc';

// Icons from the NavDrawer design on the canvas.
const ICONS = {
  today: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15h2',
  timetable: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 10v10M14 10v10',
  tasks: 'M5 4h14v16H5zM9 12l2 2 4-4',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  goals: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  notifications: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 1 0 0-14M16 16l4 4',
  history: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM4 16h4v4H4z',
  signOut: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10'
};

// Only screens that exist. Each later story adds its own item here
// (Tasks, Goals, Notes, Streaks and history, Reminders, Settings...).
const ITEMS = [
  { id: 'today', label: 'Today' },
  { id: 'timetable', label: 'Week timetable' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'goals', label: 'Goals' },
  { id: 'history', label: 'History' },
  { id: 'search', label: 'Search' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'settings', label: 'Settings' }
];

/**
 * The side menu (RT-56), shown by the shell only while open.
 * Fires `navigate` with { screen }, `close` and `signout`.
 */
export default class NavDrawer extends LightningElement {
  /** The screen on show: its item is highlighted. */
  @api current = 'today';
  /** The signed-in user: { name, email }. */
  @api user;

  focused = false;

  get items() {
    return ITEMS.map((it) => {
      const on = it.id === this.current;
      return { ...it, icon: ICONS[it.id], cls: on ? 'item current' : 'item', ariaCurrent: on ? 'page' : null };
    });
  }

  get signOutIcon() {
    return ICONS.signOut;
  }

  get name() {
    return (this.user && (this.user.name || this.user.email)) || '';
  }

  get email() {
    return (this.user && this.user.name && this.user.email) || '';
  }

  get initial() {
    return this.name.trim().charAt(0).toUpperCase() || '?';
  }

  /** Focus starts on the current screen's item, so Enter or Esc gets you straight back. */
  renderedCallback() {
    if (this.focused) return;
    this.focused = true;
    const start = this.template.querySelector('.item.current') || this.template.querySelector('button');
    if (start) start.focus();
  }

  handleItem(event) {
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.id } }));
  }

  handleClose() {
    this.dispatchEvent(new CustomEvent('close'));
  }

  handleSignOut() {
    this.dispatchEvent(new CustomEvent('signout'));
  }

  /** A modal: Esc closes it, and Tab stays inside it. */
  handleKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.handleClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const buttons = [...this.template.querySelectorAll('.panel button')];
    if (!buttons.length) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = this.template.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }
}
