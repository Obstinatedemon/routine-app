// @ts-check
// Sign-in with Google, and switching the store to the signed-in account.
// Components call these functions and never touch Firebase themselves.
//
// Android: the Capacitor plugin shows the native Google account picker and
// returns an ID token; the Firebase web SDK signs in with it, so Firestore
// (also the web SDK) runs as that user. Browser: a Google popup.
import {
  GoogleAuthProvider, deleteUser, onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup, signInWithCredential,
  signInWithPopup, signOut as webSignOut
} from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { firebaseAuth, firestore, isConfigured } from 'data/firebase';
import { createFirestoreStore } from 'data/firestoreStore';
import { createLocalStore, getStore, moveLocalInto, setStore } from 'data/store';
import { deleteAllFiles } from 'data/files';

/** @typedef {{ uid: string, name: string, email: string }} User */

/**
 * Calls back with the signed-in user, or null, now and on every change.
 * Before calling back it points getStore() at that user's data (moving this
 * device's data into the account on first sign-in), or back to the local
 * store when signed out.
 * @param {(user: User | null) => void} cb
 * @returns {() => void} stop listening
 */
export function watchUser(cb) {
  if (!isConfigured()) {
    cb(null);
    return () => {};
  }
  let latest = 0;
  return onAuthStateChanged(firebaseAuth(), async (u) => {
    const turn = ++latest;
    if (u) {
      const store = createFirestoreStore(firestore(), u.uid);
      try {
        await moveLocalInto(store);
      } catch (error) {
        console.error('Could not move this device’s data into the account', error);
      }
      if (turn !== latest) return; // signed out (or in again) meanwhile
      setStore(store);
      cb({ uid: u.uid, name: u.displayName || '', email: u.email || '' });
    } else {
      setStore(null);
      cb(null);
    }
  });
}

/** Rejects if the user closes the picker or there is no network. */
export async function signIn() {
  const auth = firebaseAuth();
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
    const idToken = result.credential && result.credential.idToken;
    if (!idToken) throw new Error('Google sign-in returned no ID token');
    await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
  } else {
    await signInWithPopup(auth, new GoogleAuthProvider());
  }
}

export async function signOut() {
  // Also forget the Google account on Android, so the picker shows next time.
  if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut();
  await webSignOut(firebaseAuth());
}

/**
 * Deletes the account and all its data (RT-28, FR-22). Google asks the owner
 * to confirm who they are first, so nothing is deleted if that is cancelled.
 * Then the account's records on the server, this device's copy and files,
 * and finally the sign-in itself go. Other devices lose the data at once and
 * are signed out when their sign-in next refreshes.
 */
export async function deleteAccount() {
  const auth = firebaseAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  if (Capacitor.isNativePlatform()) {
    const result = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true });
    const idToken = result.credential && result.credential.idToken;
    if (!idToken) throw new Error('Google sign-in returned no ID token');
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken));
  } else {
    await reauthenticateWithPopup(user, new GoogleAuthProvider());
  }
  await getStore().deleteAll();
  await createLocalStore().deleteAll();
  await deleteAllFiles();
  await deleteUser(user);
  if (Capacitor.isNativePlatform()) await FirebaseAuthentication.signOut();
}

export const canSignIn = isConfigured;
