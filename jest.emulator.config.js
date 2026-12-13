// Tests that need the Firestore emulator: the Firestore store and the security
// rules. Run with `npm run test:rules`, which starts the emulator first.
// No LWC preset here: its setup needs a DOM, and these tests have no components.
import { createRequire } from 'node:module';
import base from './jest.config.js';

const require = createRequire(import.meta.url);

export default {
  testEnvironment: 'node',
  moduleNameMapper: base.moduleNameMapper,
  transform: { '^.+\\.js$': require.resolve('@lwc/jest-transformer') },
  testMatch: ['<rootDir>/src/**/__emulator__/**/*.test.js']
};
