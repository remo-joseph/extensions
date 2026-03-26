// Load environment variables from test/.env
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// ── Auto-detect environment from config.js ──────────────────────────────────
const configPath = path.resolve(__dirname, '../../config.js');

if (!fs.existsSync(configPath)) {
  console.error('\n❌ config.js not found. Copy config.example.js → config.js first.\n');
  process.exit(1);
}

const configContent = fs.readFileSync(configPath, 'utf-8');
const baseMatch = configContent.match(/WAYGROUND_BASE\s*:\s*['"]([^'"]+)['"]/);

if (!baseMatch) {
  console.error('\n❌ Could not read WAYGROUND_BASE from config.js\n');
  process.exit(1);
}

const waygroundBase = baseMatch[1].replace(/\/+$/, ''); // strip trailing slash
const isDev = waygroundBase.includes('dev.quizizz.com');

// Export the base URL for tests to use
process.env.TEST_BASE_URL = waygroundBase;

// ── Pick the right credentials based on environment ─────────────────────────
if (isDev) {
  process.env.TEST_EMAIL = process.env.DEV_TEST_EMAIL;
  process.env.TEST_PASSWORD = process.env.DEV_TEST_PASSWORD;
  console.log(`\n🔧 Environment: DEV (${waygroundBase})`);
} else {
  process.env.TEST_EMAIL = process.env.PROD_TEST_EMAIL;
  process.env.TEST_PASSWORD = process.env.PROD_TEST_PASSWORD;
  console.log(`\n🚀 Environment: PROD (${waygroundBase})`);
}

// ── Validate ────────────────────────────────────────────────────────────────
const envLabel = isDev ? 'DEV' : 'PROD';

if (!process.env.TEST_EMAIL || !process.env.TEST_PASSWORD) {
  console.error(`\n❌ Missing ${envLabel} test credentials in test/.env`);
  console.error(`   Fill in ${envLabel}_TEST_EMAIL and ${envLabel}_TEST_PASSWORD.\n`);
  process.exit(1);
}
