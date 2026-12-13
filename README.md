# Routine — Step 1: project skeleton

Mobile-first routine tracker. Stack: **LWC (open source)** for UI, **Capacitor** for Android/iOS, **Firebase** for data (step 2).

## Folder map

```
public/index.html            HTML shell + design tokens (colours, radius, font)
src/main.js                  Mounts <app-shell> into the page
src/modules/app/shell/       The app frame: header, Today view, bottom tabs
src/modules/data/model/      Types (JSDoc) + pure helpers: time maths, current/next block
src/modules/data/seed/       Your timetable as the first ScheduleVersion
src/modules/data/store/      Store interface + localStorage adapter (Firestore in step 2)
rollup.config.js             Build: LWC compile -> dist/
```

`src/modules/<namespace>/<name>/<name>.js` is importable as `'<namespace>/<name>'`, and a component in it is used as `<namespace-name>`. Same rule as `c-` on the platform, with your own namespaces.

## Setup (run on your laptop)

1. Install **Node 24 LTS**, **VS Code** and **Android Studio**. Turn on USB debugging on your phone.
2. Unzip this folder, then from inside it:

```bash
npm i -D rollup lwc @lwc/rollup-plugin @rollup/plugin-node-resolve @rollup/plugin-replace rollup-plugin-serve rollup-plugin-livereload @capacitor/cli
npm i @capacitor/core @capacitor/android
```

3. Run it in the browser:

```bash
npm run dev
```

Open http://localhost:3001. On your phone (same Wi-Fi), open `http://<laptop-ip>:3001`.

4. Run it as an Android app. The app id is `in.leanobs.routine` (leanobs.in reversed); it can't change once the app is on the Play Store. Google sign-in needs `android/app/google-services.json` from the Firebase console (Project settings, the Android app); it stays out of git.

```bash
npm run android
```

## If something fails

Send me the full error. These configs were written without a network to install packages, so the first run may need a small fix.
