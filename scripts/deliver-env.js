// Pure helpers for npm run deliver (RT-106), kept apart so they can be tested.
import { join } from 'node:path';

export const APP_ID = 'in.leanobs.routine';

/**
 * Devices from `adb devices` output: serial, state, and whether it is an emulator.
 * @param {string} out
 * @returns {{ serial: string, state: string, emulator: boolean }[]}
 */
export function parseAdbDevices(out) {
  return String(out || '')
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => serial && state)
    .map(([serial, state]) => ({ serial, state, emulator: serial.startsWith('emulator-') }));
}

/**
 * Emulator names from `emulator -list-avds`, skipping log lines.
 * @param {string} out
 */
export function parseAvds(out) {
  return String(out || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(INFO|WARNING|ERROR)\b/.test(l) && !l.includes(' '));
}

/**
 * adb and emulator inside the Android SDK.
 * @param {string} sdk  ANDROID_HOME
 * @param {string} platform  process.platform
 */
export function sdkTools(sdk, platform) {
  const exe = platform === 'win32' ? '.exe' : '';
  return {
    adb: join(sdk, 'platform-tools', `adb${exe}`),
    emulator: join(sdk, 'emulator', `emulator${exe}`)
  };
}
