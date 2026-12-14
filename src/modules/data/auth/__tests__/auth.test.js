import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signInWithPopup, signOut as webSignOut } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { isConfigured } from 'data/firebase';
import { createFirestoreStore } from 'data/firestoreStore';
import { createLocalStore, getStore, setStore } from 'data/store';
import { SEED } from 'data/seed';
import { signIn, signOut, watchUser } from 'data/auth';

// Only our own logic runs here: Firebase, Capacitor and the plugin are fakes.
jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: Object.assign(jest.fn(), { credential: jest.fn((idToken) => ({ idToken })) }),
  onAuthStateChanged: jest.fn(),
  signInWithCredential: jest.fn(),
  signInWithPopup: jest.fn(),
  signOut: jest.fn()
}));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: jest.fn() } }));
jest.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: { signInWithGoogle: jest.fn(), signOut: jest.fn() }
}));
jest.mock('data/firebase', () => ({ firebaseAuth: () => 'AUTH', firestore: () => 'DB', isConfigured: jest.fn() }));
jest.mock('data/firestoreStore', () => ({ createFirestoreStore: jest.fn() }));
jest.mock('data/files', () => ({ deleteAllFiles: jest.fn() }));

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** The account's store: a local store under another key, standing in for Firestore. */
let account;
/** What onAuthStateChanged was given: call it as Firebase would. */
let report;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  setStore(null);
  isConfigured.mockReturnValue(true);
  account = createLocalStore('account');
  createFirestoreStore.mockReturnValue(account);
  onAuthStateChanged.mockImplementation((auth, cb) => { report = cb; return () => {}; });
});

describe('watchUser', () => {
  it('points the store at the signed-in account before telling the app', async () => {
    const cb = jest.fn();
    watchUser(cb);
    expect(onAuthStateChanged).toHaveBeenCalledWith('AUTH', expect.any(Function));

    report({ uid: 'u1', displayName: 'Me', email: 'me@example.com' });
    await flush();
    expect(createFirestoreStore).toHaveBeenCalledWith('DB', 'u1');
    expect(cb).toHaveBeenCalledWith({ uid: 'u1', name: 'Me', email: 'me@example.com' });
    expect(getStore()).toBe(account);
  });

  it('moves the data saved on this device into a new account', async () => {
    const local = await createLocalStore().ensureSchedule('2026-12-14', SEED);
    watchUser(jest.fn());
    report({ uid: 'u1', displayName: '', email: '' });
    await flush();
    expect((await account.getSchedule('2026-12-14')).id).toBe(local.id);
  });

  it('goes back to the local store when signed out', async () => {
    const cb = jest.fn();
    watchUser(cb);
    report({ uid: 'u1' });
    await flush();
    report(null);
    await flush();
    expect(cb).toHaveBeenLastCalledWith(null);
    expect(getStore()).not.toBe(account);
  });

  it('ignores a sign-in that a sign-out overtook', async () => {
    const cb = jest.fn();
    watchUser(cb);
    report({ uid: 'u1' }); // still moving data when...
    report(null); // ...the user signs out
    await flush();
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenCalledWith(null);
    expect(getStore()).not.toBe(account);
  });

  it('reports signed out at once when the build has no Firebase config', () => {
    isConfigured.mockReturnValue(false);
    const cb = jest.fn();
    watchUser(cb);
    expect(cb).toHaveBeenCalledWith(null);
    expect(onAuthStateChanged).not.toHaveBeenCalled();
  });
});

describe('signIn', () => {
  it('on Android, signs Firebase in with the token from the native Google picker', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    FirebaseAuthentication.signInWithGoogle.mockResolvedValue({ credential: { idToken: 'tok' } });
    await signIn();
    expect(FirebaseAuthentication.signInWithGoogle).toHaveBeenCalledWith({ skipNativeAuth: true });
    expect(GoogleAuthProvider.credential).toHaveBeenCalledWith('tok');
    expect(signInWithCredential).toHaveBeenCalledWith('AUTH', { idToken: 'tok' });
    expect(signInWithPopup).not.toHaveBeenCalled();
  });

  it('fails if the picker returns no token', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    FirebaseAuthentication.signInWithGoogle.mockResolvedValue({ credential: null });
    await expect(signIn()).rejects.toThrow('no ID token');
    expect(signInWithCredential).not.toHaveBeenCalled();
  });

  it('in a browser, uses the Google popup', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    await signIn();
    expect(signInWithPopup).toHaveBeenCalledWith('AUTH', expect.any(GoogleAuthProvider));
    expect(FirebaseAuthentication.signInWithGoogle).not.toHaveBeenCalled();
  });
});

describe('signOut', () => {
  it('on Android, also forgets the Google account', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    await signOut();
    expect(FirebaseAuthentication.signOut).toHaveBeenCalled();
    expect(webSignOut).toHaveBeenCalledWith('AUTH');
  });

  it('in a browser, signs out of Firebase only', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    await signOut();
    expect(FirebaseAuthentication.signOut).not.toHaveBeenCalled();
    expect(webSignOut).toHaveBeenCalledWith('AUTH');
  });
});
