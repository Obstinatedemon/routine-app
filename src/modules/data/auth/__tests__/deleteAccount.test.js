import { deleteUser, reauthenticateWithCredential, reauthenticateWithPopup } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { createLocalStore, setStore } from 'data/store';
import { deleteAllFiles } from 'data/files';
import { deleteAccount } from 'data/auth';

const mockAuth = { currentUser: { uid: 'u1' } };
jest.mock('firebase/auth', () => ({
  GoogleAuthProvider: Object.assign(jest.fn(), { credential: jest.fn((idToken) => ({ idToken })) }),
  deleteUser: jest.fn(),
  onAuthStateChanged: jest.fn(),
  reauthenticateWithCredential: jest.fn(),
  reauthenticateWithPopup: jest.fn(),
  signInWithCredential: jest.fn(),
  signInWithPopup: jest.fn(),
  signOut: jest.fn()
}));
jest.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: jest.fn() } }));
jest.mock('@capacitor-firebase/authentication', () => ({
  FirebaseAuthentication: { signInWithGoogle: jest.fn(), signOut: jest.fn() }
}));
jest.mock('data/firebase', () => ({ firebaseAuth: () => mockAuth, firestore: () => 'DB', isConfigured: () => true }));
jest.mock('data/firestoreStore', () => ({ createFirestoreStore: jest.fn() }));
jest.mock('data/files', () => ({ deleteAllFiles: jest.fn() }));

const base = { updatedAt: 1, deleted: false };
let account;
let order;

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockAuth.currentUser = { uid: 'u1' };
  account = createLocalStore('account');
  setStore(account);
  order = [];
  const track = (name) => () => { order.push(name); };
  reauthenticateWithPopup.mockImplementation(async () => track('confirm')());
  reauthenticateWithCredential.mockImplementation(async () => track('confirm')());
  deleteAllFiles.mockImplementation(async () => track('files')());
  deleteUser.mockImplementation(async () => track('user')());
});

describe('deleteAccount (RT-28)', () => {
  it('confirms with Google, then deletes the account’s data, this device’s copy and files, then the account', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    await account.saveSettings({ ...base, id: 's', profile: { name: 'Asha' } });
    const local = createLocalStore();
    await local.saveGoal({ ...base, id: 'g', horizon: 'year', text: 'Run' });
    await deleteAccount();
    expect(reauthenticateWithPopup).toHaveBeenCalledWith(mockAuth.currentUser, expect.anything());
    expect(order).toEqual(['confirm', 'files', 'user']);
    expect(await account.getSettings()).toBeNull();
    expect(await local.listGoals('year')).toEqual([]);
    expect(deleteUser).toHaveBeenCalledWith(mockAuth.currentUser);
  });

  it('on Android confirms with the Google account picker and signs out of it after', async () => {
    Capacitor.isNativePlatform.mockReturnValue(true);
    FirebaseAuthentication.signInWithGoogle.mockResolvedValue({ credential: { idToken: 'tok' } });
    await deleteAccount();
    expect(FirebaseAuthentication.signInWithGoogle).toHaveBeenCalledWith({ skipNativeAuth: true });
    expect(reauthenticateWithCredential).toHaveBeenCalledWith(mockAuth.currentUser, { idToken: 'tok' });
    expect(FirebaseAuthentication.signOut).toHaveBeenCalled();
  });

  it('deletes nothing when the Google check is cancelled or returns no token', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    await account.saveSettings({ ...base, id: 's' });
    reauthenticateWithPopup.mockRejectedValueOnce(new Error('popup closed'));
    await expect(deleteAccount()).rejects.toThrow('popup closed');
    Capacitor.isNativePlatform.mockReturnValue(true);
    FirebaseAuthentication.signInWithGoogle.mockResolvedValue({ credential: null });
    await expect(deleteAccount()).rejects.toThrow('no ID token');
    expect(await account.getSettings()).not.toBeNull();
    expect(deleteAllFiles).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('refuses when nobody is signed in', async () => {
    mockAuth.currentUser = null;
    await expect(deleteAccount()).rejects.toThrow('Not signed in');
  });

  it('keeps the account when its data could not be deleted', async () => {
    Capacitor.isNativePlatform.mockReturnValue(false);
    account.deleteAll = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(deleteAccount()).rejects.toThrow('offline');
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
