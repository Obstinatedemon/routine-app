// Jest runs unit tests for plain modules (data/*) and LWC components (app/*, ui/*).
// @lwc/jest-preset compiles templates and styles. Its resolver does not know the
// src/modules/<namespace>/<name> layout Rollup uses, so the app's own namespaces
// are mapped here. Only these namespaces: a catch-all would capture npm imports
// such as 'firebase/app'.

// Run every test in IST, the owner's time zone, so results are the same on a
// laptop and on CI (UTC). Set before the workers start, so they inherit it.
process.env.TZ = 'Asia/Kolkata';

export default {
  preset: '@lwc/jest-preset',
  testMatch: ['<rootDir>/src/**/__tests__/**/*.test.js'],
  moduleNameMapper: {
    '^(app|data|ui)/(\\w+)$': '<rootDir>/src/modules/$1/$2/$2'
  }
};
