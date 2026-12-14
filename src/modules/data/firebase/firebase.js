// @ts-check
// The one place that starts Firebase. Only data/* modules import it:
// components go through data/store and data/auth.
//
// The web config comes from firebase.config.json at the project root, which
// is kept out of git; Rollup's replace plugin inlines it below (null if the
// file is missing). Don't write the placeholder's name in a comment: it would
// be replaced there too.
import { initializeApp } from 'firebase/app';
import { getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { Capacitor } from '@capacitor/core';

// @ts-ignore: replaced at build time
const CONFIG = __FIREBASE_CONFIG__;

/** @type {{ app: import('firebase/app').FirebaseApp, auth: import('firebase/auth').Auth, db: import('firebase/firestore').Firestore } | null} */
let started = null;

export function isConfigured() {
  return !!CONFIG;
}

function start() {
  if (started) return started;
  if (!CONFIG) throw new Error('Firebase is not configured: add firebase.config.json and rebuild.');
  // appCheckSiteKey (optional) is Routine's own key, not a Firebase option.
  const { appCheckSiteKey, ...options } = CONFIG;
  const app = initializeApp(options);
  // App Check (RT-44) proves requests come from Routine's website, guarding the
  // Gemini quota. Web only for now; it starts once a reCAPTCHA Enterprise key is set.
  if (appCheckSiteKey && !Capacitor.isNativePlatform()) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  }
  started = {
    app,
    // In the Android WebView there are no popups or redirects: sign-in runs in
    // the native plugin, so skip the popup helper and keep the session in IndexedDB.
    auth: Capacitor.isNativePlatform() ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app),
    // Offline cache: the app reads and writes with no network and syncs later.
    db: initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
  };
  return started;
}

export const firebaseApp = () => start().app;
export const firebaseAuth = () => start().auth;
export const firestore = () => start().db;
