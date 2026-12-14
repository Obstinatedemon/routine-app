import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { leaveApp, onBackButton } from 'data/device';

jest.mock('@capacitor/app', () => {
  const remove = jest.fn();
  return { App: { addListener: jest.fn(() => Promise.resolve({ remove })), minimizeApp: jest.fn(), mockRemove: remove } };
});

afterEach(() => jest.restoreAllMocks());

describe('data/device (RT-76)', () => {
  it('does nothing on the web', () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    const stop = onBackButton(() => {});
    leaveApp();
    stop();
    expect(App.addListener).not.toHaveBeenCalled();
    expect(App.minimizeApp).not.toHaveBeenCalled();
  });

  it('on the phone, listens for Back until stopped, and leaves by minimizing', async () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    const cb = jest.fn();
    const stop = onBackButton(cb);
    expect(App.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
    App.addListener.mock.calls[0][1]();
    expect(cb).toHaveBeenCalledTimes(1);
    stop();
    await Promise.resolve();
    expect(App.mockRemove).toHaveBeenCalled();
    leaveApp();
    expect(App.minimizeApp).toHaveBeenCalled();
  });
});

describe('registerWebApp (RT-30)', () => {
  const { registerWebApp } = require('data/device');
  const { Capacitor } = require('@capacitor/core');
  afterEach(() => { delete navigator.serviceWorker; });

  it('registers the service worker in a browser only', async () => {
    const register = jest.fn().mockResolvedValue({});
    Object.defineProperty(navigator, 'serviceWorker', { value: { register }, configurable: true });
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    await expect(registerWebApp()).resolves.toBe(true);
    expect(register).toHaveBeenCalledWith('/sw.js');
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    await expect(registerWebApp()).resolves.toBe(false);
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('carries on when it cannot register, or the browser has no service workers', async () => {
    jest.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);
    await expect(registerWebApp()).resolves.toBe(false);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: jest.fn().mockRejectedValue(new Error('no')) }, configurable: true });
    await expect(registerWebApp()).resolves.toBe(false);
  });

  it('ships a manifest that Windows can install', () => {
    const manifest = JSON.parse(require('fs').readFileSync('public/manifest.webmanifest', 'utf8'));
    expect(manifest).toMatchObject({ name: 'Routine', start_url: '/', display: 'standalone' });
    expect(manifest.icons.map((i) => i.sizes)).toEqual(['192x192', 'any']);
  });
});
