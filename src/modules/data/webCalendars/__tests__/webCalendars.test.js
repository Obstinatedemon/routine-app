import { createLocalStore } from 'data/store';
import {
  authUrl, forgetToken, pkcePair, readAccount, readEvents, redeemCode, removeAccountMeetings, signInProblem, syncWebMeetings, tokenFor
} from 'data/webCalendars';

const json = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
const keep = (provider, account, expiresAt = Date.now() + 3600000) =>
  sessionStorage.setItem('routine:calendarTokens', JSON.stringify({ [`${provider}|${account.toLowerCase()}`]: { token: 'tok', expiresAt } }));

let store;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  store = createLocalStore('webcal-test');
  global.fetch = jest.fn();
});

describe('web calendars (RT-34)', () => {
  it('asks only for read-only calendar access, and lets a new account choose', () => {
    const u = new URL(authUrl('google', { redirectUri: 'https://x/oauth.html', state: 's1' }));
    expect(u.origin + u.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(u.searchParams.get('scope')).toBe('openid email https://www.googleapis.com/auth/calendar.readonly');
    expect(u.searchParams.get('response_type')).toBe('token');
    expect(u.searchParams.get('prompt')).toBe('select_account');
    const m = new URL(authUrl('microsoft', { redirectUri: 'https://x/oauth.html', state: 's2', hint: 'me@work.com' }));
    expect(m.searchParams.get('scope')).toBe('openid email User.Read Calendars.Read');
    expect(m.searchParams.get('login_hint')).toBe('me@work.com');
    expect(m.searchParams.get('prompt')).toBeNull();
  });

  it('signs in to Microsoft with a code and PKCE, not the implicit flow (RT-101)', async () => {
    const m = new URL(authUrl('microsoft', { redirectUri: 'https://x/oauth.html', state: 's3', challenge: 'abc' }));
    expect(m.searchParams.get('response_type')).toBe('code');
    expect(m.searchParams.get('response_mode')).toBe('fragment');
    expect(m.searchParams.get('code_challenge')).toBe('abc');
    expect(m.searchParams.get('code_challenge_method')).toBe('S256');
    expect(m.searchParams.get('prompt')).toBe('select_account');
    const node = require('crypto');
    if (!global.crypto.subtle) Object.defineProperty(global.crypto, 'subtle', { value: node.webcrypto.subtle, configurable: true });
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(node.createHash('sha256').update(verifier).digest('base64url'));
  });

  it('swaps the code for a token, and shows Microsoft’s error code when that fails', async () => {
    fetch.mockReturnValueOnce(json({ access_token: 'at', expires_in: 3599 }));
    expect(await redeemCode({ code: 'c1', verifier: 'v1', redirectUri: 'https://x/oauth.html' })).toEqual({ token: 'at', expiresIn: 3599 });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://login.microsoftonline.com/common/oauth2/v2.0/token');
    const body = new URLSearchParams(init.body);
    expect([body.get('grant_type'), body.get('code'), body.get('code_verifier'), body.get('redirect_uri')]).toEqual(['authorization_code', 'c1', 'v1', 'https://x/oauth.html']);
    fetch.mockReturnValueOnce(json({ error: 'invalid_request', error_description: 'AADSTS9002326: Cross-origin token redemption is permitted only for the Single-Page Application client-type.' }, 400));
    await expect(redeemCode({ code: 'c2', verifier: 'v2', redirectUri: 'https://x/oauth.html' })).rejects.toThrow('Couldn’t sign in to that account (AADSTS9002326). Try again.');
  });

  it('explains an organisation block in plain words', () => {
    expect(signInProblem('access_denied', 'AADSTS65001: The user or administrator has not consented').code).toBe('admin');
    expect(signInProblem('access_denied', 'The user cancelled').code).toBe('cancelled');
    expect(signInProblem('server_error').code).toBe('failed');
    expect(signInProblem('server_error').message).toBe('Couldn’t sign in to that account (server_error). Try again.');
  });

  it('keeps tokens in this tab only, and treats an almost-expired one as gone', () => {
    keep('google', 'Me@Gmail.com');
    expect(tokenFor('google', 'me@gmail.com')).toBe('tok');
    keep('google', 'me@gmail.com', Date.now() + 30000);
    expect(tokenFor('google', 'me@gmail.com')).toBe('');
    keep('google', 'me@gmail.com');
    forgetToken('google', 'me@gmail.com');
    expect(tokenFor('google', 'me@gmail.com')).toBe('');
    expect(localStorage.getItem('routine:calendarTokens')).toBeNull();
  });

  it('reads the account and its calendars from Google and Microsoft', async () => {
    fetch.mockReturnValueOnce(json({ email: 'me@gmail.com' }))
      .mockReturnValueOnce(json({ items: [{ id: 'p', summary: 'Me', backgroundColor: '#123456', primary: true }] }));
    expect(await readAccount('google', 'tok')).toEqual({ account: 'me@gmail.com', calendars: [{ id: 'p', name: 'Me', color: '#123456', primary: true }] });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
    fetch.mockReturnValueOnce(json({ userPrincipalName: 'me@work.com' }))
      .mockReturnValueOnce(json({ value: [{ id: 'c', name: 'Calendar', isDefaultCalendar: true }] }));
    expect(await readAccount('microsoft', 'tok')).toEqual({ account: 'me@work.com', calendars: [{ id: 'c', name: 'Calendar', color: '#888888', primary: true }] });
  });

  it('turns Google events into the shared shape, leaving out cancelled and declined ones', async () => {
    fetch.mockReturnValueOnce(json({ items: [
      { id: 'a', summary: 'Stand-up', start: { dateTime: '2026-12-14T09:30:00+05:30' }, end: { dateTime: '2026-12-14T10:00:00+05:30' }, hangoutLink: 'https://meet.google.com/a-b-c' },
      { id: 'b', summary: 'Holiday', start: { date: '2026-12-25' }, end: { date: '2026-12-26' } },
      { id: 'c', status: 'cancelled', start: { date: '2026-12-25' }, end: { date: '2026-12-26' } },
      { id: 'd', summary: 'No', start: { dateTime: '2026-12-14T11:00:00Z' }, end: { dateTime: '2026-12-14T12:00:00Z' }, attendees: [{ self: true, responseStatus: 'declined' }] }
    ] }));
    const events = await readEvents('google', 'tok', 'p@x', new Date(2026, 11, 14), new Date(2026, 11, 28));
    expect(fetch.mock.calls[0][0]).toMatch(/^https:\/\/www\.googleapis\.com\/calendar\/v3\/calendars\/p%40x\/events\?timeMin=/);
    expect(events.map((e) => e.eventId)).toEqual(['a', 'b']);
    expect(events[0]).toMatchObject({ start: Date.parse('2026-12-14T04:00:00Z'), allDay: false, location: 'https://meet.google.com/a-b-c' });
    expect(events[1]).toMatchObject({ start: Date.UTC(2026, 11, 25), allDay: true });
  });

  it('turns Microsoft events into the shared shape, with the Teams link', async () => {
    fetch.mockReturnValueOnce(json({ value: [
      { id: 't', subject: 'Review', start: { dateTime: '2026-12-14T04:00:00.0000000' }, end: { dateTime: '2026-12-14T04:30:00.0000000' },
        onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/xyz' }, location: { displayName: 'Room 2' } },
      { id: 'x', subject: 'Gone', isCancelled: true, start: { dateTime: '2026-12-14T04:00:00' }, end: { dateTime: '2026-12-14T05:00:00' } }
    ] }));
    const events = await readEvents('microsoft', 'tok', 'c', new Date(2026, 11, 14), new Date(2026, 11, 28));
    expect(fetch.mock.calls[0][1].headers.Prefer).toBe('outlook.timezone="UTC"');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ title: 'Review', start: Date.parse('2026-12-14T04:00:00Z'), location: 'https://teams.microsoft.com/l/meetup-join/xyz Room 2' });
  });

  it('says to sign in again on 401, and that IT must allow it on 403', async () => {
    fetch.mockReturnValueOnce(json({}, 401));
    await expect(readEvents('google', 'tok', 'p', new Date(), new Date())).rejects.toMatchObject({ code: 'expired' });
    fetch.mockReturnValueOnce(json({}, 403));
    await expect(readEvents('microsoft', 'tok', 'p', new Date(), new Date())).rejects.toMatchObject({ code: 'admin' });
  });

  it('stores meetings of accounts with a live sign-in, lists the others, and removes an account’s meetings', async () => {
    await store.saveSettings({ id: 's', updatedAt: 1, deleted: false, webCalendars: [
      { provider: 'microsoft', account: 'me@work.com', calendars: [{ id: 'c', name: 'Calendar' }] },
      { provider: 'google', account: 'me@gmail.com', calendars: [{ id: 'p', name: 'Me' }] }
    ] });
    keep('microsoft', 'me@work.com');
    fetch.mockReturnValueOnce(json({ value: [
      { id: 't', subject: 'Review', start: { dateTime: '2026-12-14T04:00:00' }, end: { dateTime: '2026-12-14T04:30:00' } }] }));
    const r = await syncWebMeetings(store, new Date(2026, 11, 14, 8));
    expect(r).toEqual({ changed: 1, needSignIn: ['me@gmail.com'] });
    const [m] = await store.listMeetings('2026-12-14', '2026-12-14');
    expect(m).toMatchObject({ source: 'microsoft', account: 'me@work.com', title: 'Review', start: '09:30', end: '10:00' });
    await removeAccountMeetings(store, 'microsoft', 'me@work.com');
    expect(await store.listMeetings('2026-12-14', '2026-12-14')).toEqual([]);
    expect(tokenFor('microsoft', 'me@work.com')).toBe('');
  });
});
