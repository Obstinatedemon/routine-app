import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';

/**
 * The phone's own buttons (RT-76). Android's Back button closes the app unless
 * something listens for it; the web app has no such button, so this does nothing there.
 */

/**
 * Calls cb on every press of Android's Back button. Returns a function that stops listening.
 * @param {() => void} cb
 */
export function onBackButton(cb) {
  if (!Capacitor.isNativePlatform()) return () => {};
  const handle = App.addListener('backButton', () => cb());
  return () => { handle.then((h) => h.remove()); };
}

/** Leaves the app, as Back does on an app's first screen. It keeps running in the background. */
export function leaveApp() {
  if (Capacitor.isNativePlatform()) App.minimizeApp();
}
