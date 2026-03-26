// Jest configuration for E2E tests
// Uses real Chrome with Puppeteer - no mocking

const path = require('path');

module.exports = {
  rootDir: path.resolve(__dirname, '../..'),
  testEnvironment: 'node',
  testMatch: ['**/test/e2e/**/*.test.js'],
  testTimeout: 180000, // 3 minutes max per test
  verbose: true,
  setupFiles: [path.resolve(__dirname, 'setup.js')],
};
