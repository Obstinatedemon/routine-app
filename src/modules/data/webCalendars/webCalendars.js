// @ts-check
// Google and Microsoft calendars on the web (RT-34, RT-101). The phone app reads
// the phone's own calendars (data/calendars); the web app signs in to each
// account in a popup and reads while it is open. Read-only scopes only. Access
// tokens stay in this browser tab's session storage, never in the database, and
// last about an hour; after that "Refresh" asks again. Components use this
// through data/webCalendars; meetings are stored through data/store.
import { meetingsFromEvents, replaceMeetings, MEETING_DAYS, MEETING_DAYS_BACK } from 'data/meetings';
import { dateKey } from 'data/model';

/* global __CALENDAR_CONFIG__ */
// Client ids come from firebase.config.json at build time (they are public ids, not secrets).
const CONFIG = typeof __CALENDAR_CONFIG__ !== 'undefined' ? __CALENDAR_CONFIG__ : {};

/** @typedef {'google' | 'microsoft'} Provider */
/** @typedef {{ provider: Provider, account: string, calendars: { id: string, name: string }[] }} WebCalendarAccount */

export const PROVIDERS = {
  google: {
    label: 'Google',
    authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    scope: 'openid email https://www.googleapis.com/auth/calendar.readonly',
    clientId: () => CONFIG.googleClientId || ''
  },
  microsoft: {
    label: 'Microsoft',
    authUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    // Microsoft signs single-page apps in with a code and PKCE (RT-101), not the implicit flow.
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid email User.Read Calendars.Read',
    clientId: () => CONFIG.microsoftClientId || ''
  }
};

/** @param {Provider} provider */
export function webCalendarsConfigured(provider) {
  return !!PROVIDERS[provider].clientId();
}

const TOKEN_KEY = 'routine:calendarTokens';

function tokens() {
  try {
    return JSON.parse(sessionStorage.getItem(TOKEN_KEY) || '{}');
  } catch {
    return {};
  }
}

/** @param {Provider} provider @param {string} account */
const tokenKey = (provider, account) => `${provider}|${account.toLowerCase()}`;

/**
 * A live access token for one account, or '' when it must sign in again.
 * @param {Provider} provider
 * @param {string} account
 * @param {number} [now]
 */
export function tokenFor(provider, account, now = Date.now()) {
  const t = tokens()[tokenKey(provider, account)];
  return t && t.expiresAt > now + 60000 ? t.token : '';
}

function keepToken(provider, account, token, expiresIn) {
  const all = tokens();
  all[tokenKey(provider, account)] = { token, expiresAt: Date.now() + expiresIn * 1000 };
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(all));
}

/** @param {Provider} provider @param {string} account */
export function forgetToken(provider, account) {
  const all = tokens();
  delete all[tokenKey(provider, account)];
  sessionStorage.setItem(TOKEN_KEY, JSON.stringify(all));
}

/** Errors a person can act on, in plain words. */
export class CalendarError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/**
 * Plain words for what the sign-in page sent back.
 * @param {string} error
 * @param {string} description
 */
export function signInProblem(error, description = '') {
  const d = `${error} ${description}`;
  if (/AADSTS(65001|90094|90099|500011)|admin|consent_required/i.test(d)) {
    return new CalendarError('Your organisation needs to approve Routine before it can read this calendar. Ask your IT team, or add the account on your phone and read it there.', 'admin');
  }
  if (/access_denied|cancel/i.test(d)) return new CalendarError('Sign-in was cancelled. Nothing was connected.', 'cancelled');
  const code = (/AADSTS\d+/.exec(d) || [])[0] || error;
  return new CalendarError(`Couldn’t sign in to that account${code ? ` (${code})` : ''}. Try again.`, 'failed');
}

const base64url = (/** @type {ArrayBuffer | Uint8Array} */ bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * A PKCE pair: a random verifier kept in the page, and its SHA-256 challenge sent to sign in.
 * @returns {Promise<{ verifier: string, challenge: string }>}
 */
export async function pkcePair() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64url(await crypto.subtle.digest('SHA-256', Uint8Array.from(verifier, (ch) => ch.charCodeAt(0))));
  return { verifier, challenge };
}

/**
 * Swap Microsoft's one-time code for an access token (the verifier proves it is this page).
 * @param {{ code: string, verifier: string, redirectUri: string }} o
 * @returns {Promise<{ token: string, expiresIn: number }>}
 */
export async function redeemCode({ code, verifier, redirectUri }) {
  const p = PROVIDERS.microsoft;
  const res = await fetch(p.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: p.clientId(), grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier, scope: p.scope }).toString()
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw signInProblem(data.error || 'token_failed', data.error_description || '');
  return { token: data.access_token, expiresIn: Number(data.expires_in) || 3600 };
}

/**
 * The sign-in page's URL for a popup.
 * @param {Provider} provider
 * @param {{ redirectUri: string, state: string, hint?: string, challenge?: string }} o
 */
export function authUrl(provider, { redirectUri, state, hint, challenge }) {
  const p = PROVIDERS[provider];
  const q = new URLSearchParams({
    client_id: p.clientId(),
    redirect_uri: redirectUri,
    response_type: provider === 'microsoft' ? 'code' : 'token',
    scope: p.scope,
    state
  });
  if (provider === 'microsoft') {
    q.set('response_mode', 'fragment');
    q.set('code_challenge', challenge || '');
    q.set('code_challenge_method', 'S256');
  }
  // A new account picks which one; a refresh goes straight to the known one.
  if (hint) q.set('login_hint', hint);
  else q.set('prompt', 'select_account');
  return `${p.authUrl}?${q}`;
}

/**
 * Open the provider's sign-in in a popup; /oauth.html posts the result back.
 * @param {Provider} provider
 * @param {string} [hint]  an account to refresh, without choosing again
 * @returns {Promise<{ token: string, expiresIn: number }>}
 */
async function popupSignIn(provider, hint) {
  // Open the window first (still inside the tap, so it isn't blocked), then point it at the sign-in page.
  const win = window.open('', 'routine-calendar', 'width=480,height=640');
  const pkce = provider === 'microsoft' ? await pkcePair() : null;
  return new Promise((resolve, reject) => {
    const state = Math.random().toString(36).slice(2);
    const redirectUri = `${location.origin}/oauth.html`;
    if (win) win.location.href = authUrl(provider, { redirectUri, state, hint, challenge: pkce ? pkce.challenge : undefined });
    if (!win) {
      reject(new CalendarError('The sign-in window was blocked. Allow pop-ups for Routine and try again.', 'blocked'));
      return;
    }
    const done = (fn) => {
      window.removeEventListener('message', onMessage);
      clearInterval(timer);
      fn();
    };
    const onMessage = (event) => {
      if (event.origin !== location.origin || !event.data || event.data.type !== 'routine-oauth') return;
      const r = new URLSearchParams(event.data.hash.replace(/^#/, ''));
      if (r.get('state') !== state) return;
      if (r.get('error')) done(() => reject(signInProblem(r.get('error'), r.get('error_description') || '')));
      else if (pkce) done(() => redeemCode({ code: r.get('code') || '', verifier: pkce.verifier, redirectUri }).then(resolve, reject));
      else done(() => resolve({ token: r.get('access_token') || '', expiresIn: Number(r.get('expires_in')) || 3600 }));
    };
    window.addEventListener('message', onMessage);
    const timer = setInterval(() => {
      if (win.closed) done(() => reject(new CalendarError('Sign-in was cancelled. Nothing was connected.', 'cancelled')));
    }, 500);
  });
}

async function get(url, token, headers = {}) {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, ...headers } });
  if (res.status === 401) throw new CalendarError('Sign in again to refresh this account.', 'expired');
  if (res.status === 403) throw new CalendarError('This account doesn’t allow Routine to read its calendar. Ask your IT team.', 'admin');
  if (!res.ok) throw new CalendarError('Couldn’t read the calendar. Try again.', 'failed');
  return res.json();
}

/**
 * Who signed in, and their calendars.
 * @param {Provider} provider
 * @param {string} token
 */
export async function readAccount(provider, token) {
  if (provider === 'google') {
    const me = await get('https://www.googleapis.com/oauth2/v3/userinfo', token);
    const list = await get('https://www.googleapis.com/calendar/v3/users/me/calendarList', token);
    return {
      account: me.email,
      calendars: (list.items || []).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary, color: c.backgroundColor || '#888888', primary: !!c.primary }))
    };
  }
  const me = await get('https://graph.microsoft.com/v1.0/me', token);
  const list = await get('https://graph.microsoft.com/v1.0/me/calendars', token);
  return {
    account: me.mail || me.userPrincipalName,
    calendars: (list.value || []).map((c) => ({ id: c.id, name: c.name, color: c.hexColor || '#888888', primary: !!c.isDefaultCalendar }))
  };
}

/**
 * Sign in to one more account. Returns the account and its calendars.
 * @param {Provider} provider
 */
export async function connectAccount(provider) {
  const { token, expiresIn } = await popupSignIn(provider);
  const info = await readAccount(provider, token);
  keepToken(provider, info.account, token, expiresIn);
  return info;
}

/**
 * Sign in again to an account whose hour is up.
 * @param {Provider} provider
 * @param {string} account
 */
export async function refreshAccount(provider, account) {
  const { token, expiresIn } = await popupSignIn(provider, account);
  const info = await readAccount(provider, token);
  keepToken(provider, info.account, token, expiresIn);
  return info;
}

/**
 * One calendar's events in a window, in the phone plugin's shape.
 * @param {Provider} provider
 * @param {string} token
 * @param {string} calendarId
 * @param {Date} from
 * @param {Date} to
 */
export async function readEvents(provider, token, calendarId, from, to) {
  if (provider === 'google') {
    const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    const r = await get(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${q}`, token);
    return (r.items || [])
      .filter((e) => e.status !== 'cancelled' && !(e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'))
      .map((e) => {
        const allDay = !!(e.start && e.start.date);
        return {
          eventId: e.id,
          calendarId,
          title: e.summary || '',
          start: allDay ? Date.parse(`${e.start.date}T00:00:00Z`) : Date.parse(e.start.dateTime),
          end: allDay ? Date.parse(`${e.end.date}T00:00:00Z`) : Date.parse(e.end.dateTime),
          allDay,
          location: [e.hangoutLink, e.location].filter(Boolean).join(' '),
          description: e.description || ''
        };
      });
  }
  const q = new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: '250' });
  const r = await get(`https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId)}/calendarView?${q}`, token,
    { Prefer: 'outlook.timezone="UTC"' });
  return (r.value || [])
    .filter((e) => !e.isCancelled && !(e.responseStatus && e.responseStatus.response === 'declined'))
    .map((e) => ({
      eventId: e.id,
      calendarId,
      title: e.subject || '',
      start: Date.parse(`${e.start.dateTime.replace(/\.\d+$/, '')}Z`),
      end: Date.parse(`${e.end.dateTime.replace(/\.\d+$/, '')}Z`),
      allDay: !!e.isAllDay,
      location: [e.onlineMeeting && e.onlineMeeting.joinUrl, e.location && e.location.displayName].filter(Boolean).join(' '),
      description: e.bodyPreview || ''
    }));
}

/**
 * Read every connected account that still has a live token and store its
 * meetings. Accounts whose hour is up are listed so Settings can offer Refresh.
 * @param {import('data/store').Store} store
 * @param {Date} [now]
 * @returns {Promise<{ changed: number, needSignIn: string[] }>}
 */
export async function syncWebMeetings(store, now = new Date()) {
  const settings = await store.getSettings();
  /** @type {WebCalendarAccount[]} */
  const accounts = (settings && settings.webCalendars) || [];
  const titles = !(settings && settings.meetingTitles === false);
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - MEETING_DAYS_BACK);
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + MEETING_DAYS);
  let changed = 0;
  const needSignIn = [];
  for (const a of accounts) {
    const token = tokenFor(a.provider, a.account, now.getTime());
    if (!token) {
      needSignIn.push(a.account);
      continue;
    }
    const events = [];
    for (const c of a.calendars) events.push(...(await readEvents(a.provider, token, c.id, from, to)));
    const fresh = meetingsFromEvents(events, a.provider, { titles, account: a.account });
    changed += await replaceMeetings(store, a.provider, fresh, dateKey(from), dateKey(new Date(to.getTime() - 1)),
      (m) => m.account === a.account);
  }
  return { changed, needSignIn };
}

/**
 * Stop reading an account: its meetings go from every device, past ones too (RT-36).
 * @param {import('data/store').Store} store
 * @param {Provider} provider
 * @param {string} account
 */
export async function removeAccountMeetings(store, provider, account) {
  forgetToken(provider, account);
  for (const m of await store.listMeetings('0000-01-01', '9999-12-31')) {
    if (m.source === provider && m.account === account) await store.remove('meetings', m.id);
  }
}
