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
