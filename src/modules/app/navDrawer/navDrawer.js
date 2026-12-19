import { LightningElement, api } from 'lwc';

// Icons from the NavDrawer design on the canvas.
const ICONS = {
  today: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15h2',
  timetable: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 10v10M14 10v10',
  tasks: 'M5 4h14v16H5zM9 12l2 2 4-4',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  goals: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2',
  notifications: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  history: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM4 16h4v4H4z',
  assistant: 'M4 5h16v11H9l-5 4zM8 10h.01M12 10h.01M16 10h.01',
  meetings: 'M3 7h12v10H3zM15 10l6-3v10l-6-3',
  signOut: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10'
};

// Only screens that exist. Each later story adds its own item here
// (Tasks, Goals, Notes, Streaks and history, Reminders, Settings...).
const ITEMS = [
  { id: 'today', label: 'Today' },
  { id: 'timetable', label: 'Week timetable' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'goals', label: 'Goals' },
  { id: 'meetings', label: 'Meetings' },
  { id: 'history', label: 'History' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'assistant', label: 'Assistant' },
  { id: 'settings', label: 'Settings' }
];

/** Panel width used to fade the scrim while dragging. */
const PANEL_PX = 304;
/** Movement before a touch counts as a swipe rather than a tap. */
const SLOP = 10;
/** A swipe left this far closes the menu; less springs back. */
const CLOSE_PX = 80;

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
  /** A swipe in progress (RT-77): where it started, and whether it is sideways. */
  swipe = null;
  /** How far the panel has been dragged left, in px (0 or less). */
  dragX = 0;
  /** A swipe just ended: the click that follows it is not a tap. */
  swiped = false;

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
    if (this.swiped) return;
    this.dispatchEvent(new CustomEvent('navigate', { detail: { screen: event.currentTarget.dataset.id } }));
  }

  handleClose() {
    if (this.swiped) return;
    this.dispatchEvent(new CustomEvent('close'));
  }

  // ---- Swipe left to close (RT-77) ----

  get panelStyle() {
    return this.dragX ? `transform: translateX(${this.dragX}px); transition: none;` : '';
  }

  get scrimStyle() {
    return this.dragX ? `opacity: ${Math.max(0, 1 + this.dragX / PANEL_PX).toFixed(2)};` : '';
  }

  handlePointerDown(event) {
    this.swiped = false;
    this.swipe = { x: event.clientX, y: event.clientY, sideways: null };
  }

  handlePointerMove(event) {
    const s = this.swipe;
    if (!s) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    if (s.sideways === null) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      s.sideways = Math.abs(dx) > Math.abs(dy); // up and down scrolls the menu instead
    }
    if (s.sideways) this.dragX = Math.min(0, dx);
  }

  handlePointerUp(event) {
    const s = this.swipe;
    this.swipe = null;
    if (!s || !s.sideways) return;
    this.swiped = true;
    const dx = event.clientX - s.x;
    this.dragX = 0;
    if (dx <= -CLOSE_PX) this.dispatchEvent(new CustomEvent('close'));
  }

  handlePointerCancel() {
    this.swipe = null;
    this.dragX = 0;
  }

  handleSignOut() {
    this.dispatchEvent(new CustomEvent('signout'));
  }

  /** A modal: Esc closes it, and Tab stays inside it. */
  handleKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.dispatchEvent(new CustomEvent('close'));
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
