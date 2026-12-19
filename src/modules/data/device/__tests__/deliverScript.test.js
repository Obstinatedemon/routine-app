import { parseAdbDevices, parseAvds, sdkTools } from '../../../../../scripts/deliver-env.js';

describe('npm run deliver helpers (RT-106)', () => {
  it('reads phones and emulators from adb devices', () => {
    const out = 'List of devices attached\nR58N12ABCDE\tdevice\nemulator-5554\tdevice\nXYZ\tunauthorized\n\n';
    expect(parseAdbDevices(out)).toEqual([
      { serial: 'R58N12ABCDE', state: 'device', emulator: false },
      { serial: 'emulator-5554', state: 'device', emulator: true },
      { serial: 'XYZ', state: 'unauthorized', emulator: false }
    ]);
    expect(parseAdbDevices('List of devices attached\n')).toEqual([]);
    expect(parseAdbDevices('')).toEqual([]);
  });

  it('reads emulator names and skips log lines', () => {
    expect(parseAvds('INFO    | Storing crashdata\nMedium_Phone_API_36\r\nPixel_8\n')).toEqual(['Medium_Phone_API_36', 'Pixel_8']);
  });

  it('finds adb and the emulator in the SDK', () => {
    const t = sdkTools('/sdk', 'linux');
    expect(t.adb.replace(/\\/g, '/')).toBe('/sdk/platform-tools/adb');
    expect(sdkTools('C:/sdk', 'win32').emulator.replace(/\\/g, '/')).toBe('C:/sdk/emulator/emulator.exe');
  });
});
