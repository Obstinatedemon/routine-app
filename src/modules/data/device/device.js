import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Clipboard } from '@capacitor/clipboard';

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

/**
 * In a browser, registers the service worker that makes the web app
 * installable on Windows and opens it offline (RT-30). The phone app needs none.
 * @returns {Promise<boolean>} whether it was registered
 */
export async function registerWebApp() {
  if (Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return false;
  try {
    await navigator.serviceWorker.register('/sw.js');
    return true;
  } catch (e) {
    console.error('Service worker', e);
    return false;
  }
}

/**
 * The text on the clipboard, for pasting an API key (RT-122): the native
 * clipboard on the phone, the browser's on the web. '' if it can't be read.
 * @returns {Promise<string>}
 */
export async function readClipboard() {
  try {
    if (Capacitor.isNativePlatform()) return ((await Clipboard.read()).value || '').trim();
    return ((await navigator.clipboard.readText()) || '').trim();
  } catch {
    return '';
  }
}
