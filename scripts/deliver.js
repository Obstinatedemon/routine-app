// npm run deliver (RT-106): after a change, get the new app everywhere in one go.
// 1. Build the web app and the debug APK (npm run apk, without opening the folder).
// 2. Install it on every phone connected over USB debugging, and open it.
// 3. Start the Android emulator if none is running, install the app there and open it.
// 4. Publish the website to Firebase Hosting.
// A missing phone or emulator is skipped with a note; a failed build or deploy stops it.
import { spawn, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAMED_APK, gradleEnv } from './apk-env.js';
import { APP_ID, parseAdbDevices, parseAvds, sdkTools } from './deliver-env.js';

const root = resolve(fileURLToPath(import.meta.url), '..', '..');
const env = gradleEnv(process.env, process.platform);

function run(line, opts = {}) {
  const r = spawnSync(line, { stdio: 'inherit', shell: true, cwd: root, env, ...opts });
  if (r.status !== 0) {
    console.error(`\n✗ ${line} failed.`);
    process.exit(r.status || 1);
  }
}

/** Run a tool and return its output ('' if it failed). */
function out(file, args) {
  const r = spawnSync(file, args, { encoding: 'utf8', env });
  return r.status === 0 ? r.stdout : '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function installAndOpen(adb, serial, apk) {
  const r = spawnSync(adb, ['-s', serial, 'install', '-r', apk], { stdio: 'inherit', env });
  if (r.status !== 0) {
    console.warn(`! Couldn't install on ${serial}.`);
    return false;
  }
  spawnSync(adb, ['-s', serial, 'shell', 'monkey', '-p', APP_ID, '-c', 'android.intent.category.LAUNCHER', '1'], { stdio: 'ignore', env });
  console.log(`✓ Installed and opened on ${serial}`);
  return true;
}

async function startEmulator(adb, emulator) {
  const avds = parseAvds(out(emulator, ['-list-avds']));
  if (!avds.length) {
    console.warn('! No emulator found. Create one in Android Studio › Device Manager.');
    return '';
  }
  console.log(`▶ Starting emulator ${avds[0]}…`);
  spawn(emulator, ['-avd', avds[0]], { detached: true, stdio: 'ignore', env }).unref();
  for (let waited = 0; waited < 240000; waited += 3000) {
    await sleep(3000);
    const emu = parseAdbDevices(out(adb, ['devices'])).find((d) => d.emulator && d.state === 'device');
    if (emu && out(adb, ['-s', emu.serial, 'shell', 'getprop', 'sys.boot_completed']).trim() === '1') return emu.serial;
  }
  console.warn('! The emulator took too long to start.');
  return '';
}

async function main() {
  if (!env.JAVA_HOME || !env.ANDROID_HOME) {
    console.error('✗ Java or the Android SDK not found. Install Android Studio, or set JAVA_HOME and ANDROID_HOME.');
    process.exit(1);
  }
  run('node scripts/apk.js', { env: { ...env, ROUTINE_NO_OPEN: '1' } });
  const apk = join(root, NAMED_APK);
  const { adb, emulator } = sdkTools(env.ANDROID_HOME, process.platform);

  const devices = parseAdbDevices(out(adb, ['devices'])).filter((d) => d.state === 'device');
  const phones = devices.filter((d) => !d.emulator);
  if (!phones.length) console.log('• No phone connected over USB debugging; skipped.');
  for (const p of phones) installAndOpen(adb, p.serial, apk);

  let emu = devices.find((d) => d.emulator);
  const serial = emu ? emu.serial : await startEmulator(adb, emulator);
  if (serial) installAndOpen(adb, serial, apk);

  run('npx -y firebase-tools@latest deploy --only hosting');
  console.log('\n✓ Delivered: phone, emulator and https://routine-app-1bc61.web.app');
}

main();
