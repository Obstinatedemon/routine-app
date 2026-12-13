// @ts-check
// Your current timetable as the first ScheduleVersion.
// Used once, to create your first schedule. Once editing ships, the app reads
// the version from the store and this file becomes an optional starter template.

const WEEKDAYS = [1, 2, 3, 4, 5];
const MON_SAT = [1, 2, 3, 4, 5, 6];
const ALL = [0, 1, 2, 3, 4, 5, 6];

/** @type {import('data/model').ScheduleVersion} */
export const SEED = {
  id: 'seed-v1',
  updatedAt: 0,
  deleted: false,
  effectiveFrom: '2026-12-13',
  blocks: [
    // Mornings (Mon–Sat share these)
    { key: 'wake', title: 'Wake up', detail: 'Glass of water, then ginger-salt coffee', start: '08:00', days: MON_SAT, category: 'routine' },
    { key: 'ready', title: 'Banana, washroom, get ready', detail: 'Pre-workout carbs', start: '08:10', days: MON_SAT, category: 'routine' },
    { key: 'leave', title: 'Leave for gym', detail: '10 minutes away', start: '08:20', days: MON_SAT, category: 'routine' },
    { key: 'gym', title: 'Gym', detail: 'Warm-up, lifting, abs (Tue/Thu/Sat), stretching', start: '08:30', end: '10:30', days: MON_SAT, category: 'gym' },
    { key: 'shower', title: 'Shower and morning skin care', detail: 'Cetaphil, Vitamin C, CeraVe, sunscreen; Triclenz on wash days', start: '10:40', end: '10:55', days: MON_SAT, category: 'care' },
    { key: 'temple', title: 'Temple time', detail: '20 minutes', start: '10:55', end: '11:15', days: MON_SAT, optional: true, category: 'routine' },
    { key: 'breakfast', title: 'Breakfast', detail: 'Whey isolate, oats bowl with seeds, creatine, Neurobion', start: '11:15', end: '11:35', days: MON_SAT, category: 'meal' },

    // Weekdays
    { key: 'learn1', title: 'Learning block 1 (deep work)', detail: 'New concepts and hardest coding; phone on silent', start: '11:35', end: '13:45', days: WEEKDAYS, category: 'learning' },
    { key: 'lunch', title: 'Lunch', detail: 'Rotis or rice, dal, paneer or tofu, curd, salad, fish oil (not Tue)', start: '13:45', end: '14:15', days: WEEKDAYS, category: 'meal' },
    { key: 'work1', title: 'Work block 1', detail: 'About 2.5 hours', start: '14:15', end: '16:45', days: WEEKDAYS, category: 'work' },
    { key: 'snack', title: 'Pre-run snack', detail: 'Fruit or roasted chana', start: '16:45', end: '17:00', days: WEEKDAYS, category: 'meal' },
    { key: 'run', title: 'Run', start: '17:00', end: '18:00', days: [1, 4], category: 'run' },
    { key: 'learn2', title: 'Learning block 2', detail: 'Build and practice exercises', start: '17:00', end: '18:00', days: [2, 3, 5], category: 'learning' },
    { key: 'recover', title: 'Recover', detail: 'Amul whey or curd with sprouts; quick shower', start: '18:00', end: '18:20', days: WEEKDAYS, category: 'meal' },
    { key: 'settle', title: 'Free, settle in', detail: 'Water bottle, desk ready', start: '18:20', end: '19:00', days: WEEKDAYS, category: 'routine' },
    { key: 'office', title: 'Office availability', detail: 'About 3 hours', start: '19:00', end: '22:00', days: WEEKDAYS, category: 'work' },
    { key: 'dinner', title: 'Dinner', detail: '3 whole eggs + 2 whites, 1–2 rotis, vegetables (paneer or soya on Tue)', start: '22:00', end: '22:30', days: WEEKDAYS, category: 'meal' },
    { key: 'learn3', title: 'Learning block 3 (light)', detail: "Revise the day's notes, read docs; no new hard topics", start: '22:30', end: '23:15', days: WEEKDAYS, category: 'learning' },

    // Saturday
    { key: 'learnWeekend', title: 'Learning', detail: 'Weekly review with Claude, fix feedback, then build (short lunch ~1:30)', start: '11:35', end: '15:00', days: [6], category: 'learning' },
    { key: 'satFree', title: 'Free time, errands, meal prep', start: '15:00', end: '21:00', days: [6], category: 'routine' },
    { key: 'dinner', title: 'Dinner', start: '21:00', end: '21:30', days: [6], category: 'meal' },

    // Sunday
    { key: 'wake', title: 'Slow morning', detail: 'Coffee, breakfast (gym closed)', start: '08:00', end: '09:00', days: [0], category: 'routine' },
    { key: 'temple', title: 'Temple time', detail: '20 minutes', start: '09:00', end: '09:20', days: [0], optional: true, category: 'routine' },
    { key: 'learnWeekend', title: 'Learning deep work', detail: "Project build and next week's plan", start: '09:30', end: '14:00', days: [0], category: 'learning' },
    { key: 'sunRest', title: 'Lunch, rest, family or friends', start: '14:00', end: '17:00', days: [0], category: 'routine' },
    { key: 'run', title: 'Long easy run', detail: '35–45 min, then stretch', start: '17:00', end: '18:00', days: [0], category: 'run' },
    { key: 'sunEvening', title: 'Free evening', detail: '15 minutes to review the week ahead', start: '18:00', end: '23:15', days: [0], category: 'routine' },

    // Every night
    { key: 'night', title: 'Night skin and hair care', detail: "Cetaphil, that night's active, CeraVe; Cuticapil on dry scalp", start: '23:15', end: '23:30', days: ALL, category: 'care' },
    { key: 'winddown', title: 'Magnesium glycinate, wind down', detail: 'No screens', start: '23:30', end: '24:00', days: ALL, category: 'sleep' },
    { key: 'sleep', title: 'Sleep', detail: '8 hours', start: '24:00', days: ALL, category: 'sleep' }
  ],
  dayDetails: {
    1: { gym: 'Chest + Triceps', slot5pm: 'Easy run, 30 min', nightActive: 'Kojivit', hairWash: 'Triclenz' },
    2: { gym: 'Back + Biceps + Abs', slot5pm: 'Learning', nightActive: 'Retinol', food: 'No eggs or fish oil' },
    3: { gym: 'Legs + Shoulders', slot5pm: 'Learning', nightActive: 'Kojivit', hairWash: 'Triclenz' },
    4: { gym: 'Chest + Triceps + Abs', slot5pm: 'Interval run', nightActive: 'Retinol' },
    5: { gym: 'Back + Biceps', slot5pm: 'Learning', nightActive: 'Kojivit', hairWash: 'Triclenz' },
    6: { gym: 'Legs + Shoulders + Abs', slot5pm: 'Free', nightActive: 'Retinol' },
    0: { gym: 'Gym closed', slot5pm: 'Long run, 35–45 min', nightActive: 'AHA/BHA', hairWash: 'Triclenz' }
  }
};
