/**
 * Shared E2E test helpers.
 * 
 * Provides utilities for:
 * - Environment-aware base URLs and authentication
 * - Iframe frame detachment recovery during long-running operations
 */

// ── Environment helpers ─────────────────────────────────────────────────────

/**
 * Get the test base URL (set by setup.js from config.js).
 * @returns {string} e.g. 'https://wayground.com' or 'https://dev.quizizz.com'
 */
function getTestBaseUrl() {
  return process.env.TEST_BASE_URL || 'https://wayground.com';
}

/**
 * Get the cookie domain for the current test environment.
 * @returns {string} e.g. '.wayground.com' or '.dev.quizizz.com'
 */
function getTestCookieDomain() {
  try {
    const hostname = new URL(getTestBaseUrl()).hostname;
    return '.' + hostname;
  } catch {
    return '.wayground.com';
  }
}

/**
 * Get a regex pattern that matches resource URLs on the current environment.
 * Matches quiz/flashcard URLs with a 24-char hex ID.
 * @returns {RegExp}
 */
function getResourceUrlPattern() {
  const hostname = new URL(getTestBaseUrl()).hostname.replace(/\./g, '\\.');
  return new RegExp(`${hostname}.*(admin\\/quiz|quiz|flashcard)\\/[a-f0-9]{24}`, 'i');
}

// ── Authentication ──────────────────────────────────────────────────────────

/**
 * Get authentication cookies via the Wayground login API.
 * Automatically uses the correct base URL from config.js.
 * 
 * @returns {Promise<Array>} Puppeteer-format cookies
 */
async function getAuthCookies() {
  const baseUrl = getTestBaseUrl();
  const domain = getTestCookieDomain();
  const email = process.env.TEST_EMAIL;
  const password = process.env.TEST_PASSWORD;

  console.log('🔑 Authenticating via API...');

  const initResponse = await fetch(`${baseUrl}/admin`, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
    }
  });

  const initCookies = initResponse.headers.getSetCookie?.() || [];
  let csrfToken = '';

  const cookieMap = {};
  initCookies.forEach(cookie => {
    const [nameValue] = cookie.split(';');
    const [name, value] = nameValue.split('=');
    cookieMap[name.trim()] = value;
    if (name.trim() === 'x-csrf-token' || name.trim() === '_csrf') {
      csrfToken = value;
    }
  });

  if (!csrfToken) {
    csrfToken = 'test-csrf-' + Math.random().toString(36).substring(7);
  }

  let cookieHeader = Object.entries(cookieMap).map(([k, v]) => `${k}=${v}`).join('; ');
  if (!cookieHeader.includes('x-csrf-token')) {
    cookieHeader += `; x-csrf-token=${csrfToken}; _csrf=${csrfToken}`;
  }

  console.log('   ✓ Got initial cookies');

  const loginResponse = await fetch(`${baseUrl}/_authserver/public/public/v1/auth/login/local`, {
    method: 'POST',
    headers: {
      'Accept': 'application/json, text/plain, */*',
      'Content-Type': 'application/json',
      'Cookie': cookieHeader,
      'Origin': baseUrl,
      'Referer': `${baseUrl}/login`,
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'x-csrf-token': csrfToken
    },
    body: JSON.stringify({
      username: email,
      password: password,
      requestId: ''
    })
  });

  if (!loginResponse.ok) {
    const errorText = await loginResponse.text();
    throw new Error(`Login failed: ${loginResponse.status} - ${errorText}`);
  }

  console.log('   ✓ Login API successful');

  const loginCookies = loginResponse.headers.getSetCookie?.() || [];
  loginCookies.forEach(cookie => {
    const [nameValue] = cookie.split(';');
    const [name, value] = nameValue.split('=');
    cookieMap[name.trim()] = value;
  });

  const puppeteerCookies = Object.entries(cookieMap).map(([name, value]) => ({
    name,
    value,
    domain,
    path: '/',
    httpOnly: false,
    secure: true,
    sameSite: 'Lax'
  }));

  console.log(`   ✓ Got ${puppeteerCookies.length} cookies for browser`);

  return puppeteerCookies;
}

/**
 * Authenticate a Puppeteer page with the test Wayground account.
 * Sets cookies and verifies login state.
 * 
 * @param {import('puppeteer').Page} page
 * @param {Array} authCookies - Cookies from getAuthCookies()
 * @param {number} [timeout=30000]
 */
async function authenticatePage(page, authCookies, timeout = 30000) {
  const baseUrl = getTestBaseUrl();

  await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded', timeout });

  for (const cookie of authCookies) {
    try {
      await page.setCookie(cookie);
    } catch (e) {}
  }

  await page.reload({ waitUntil: 'networkidle2' });

  const isLoggedIn = await page.evaluate(() => {
    return document.cookie.includes('x-csrf-token');
  });

  if (isLoggedIn) {
    console.log('✅ Browser authenticated successfully');
  } else {
    console.log('⚠️  Cookie authentication may not have worked fully');
  }
}

// ── Extension helpers ───────────────────────────────────────────────────────

/**
 * Get the extension ID from browser targets.
 * @param {import('puppeteer').Browser} browser
 * @returns {Promise<string|null>}
 */
async function getExtensionId(browser) {
  await new Promise(r => setTimeout(r, 2000));

  const targets = await browser.targets();

  for (const target of targets) {
    const url = target.url();
    if (url.startsWith('chrome-extension://') && url.includes('background')) {
      const match = url.match(/chrome-extension:\/\/([^\/]+)/);
      if (match) return match[1];
    }
  }

  for (const target of targets) {
    const url = target.url();
    if (url.startsWith('chrome-extension://')) {
      const match = url.match(/chrome-extension:\/\/([^\/]+)/);
      if (match) return match[1];
    }
  }

  return null;
}

// ── Frame helpers ───────────────────────────────────────────────────────────

/**
 * Re-acquire a fresh reference to the popup iframe's contentFrame.
 * Use this after any long-running operation (generation, auto-save) where
 * the iframe may have been detached and recreated by the extension.
 * 
 * @param {import('puppeteer').Page} page - The Puppeteer page containing the iframe
 * @returns {Promise<import('puppeteer').Frame>} Fresh frame reference
 */
async function getPopupFrame(page) {
  const iframeElement = await page.$('iframe[src*="popup.html"]');
  if (!iframeElement) throw new Error('Could not find popup iframe');
  const frame = await iframeElement.contentFrame();
  if (!frame) throw new Error('Could not access popup iframe content');
  return frame;
}

/**
 * Wait for a condition inside the popup frame, resilient to frame detachment.
 * Polls the frame periodically, re-acquiring the frame reference each time.
 * This prevents "Attempted to use detached Frame" errors during long waits.
 * 
 * @param {import('puppeteer').Page} page - The Puppeteer page
 * @param {Function} conditionFn - Function to evaluate in frame context (must return truthy when done)
 * @param {number} timeout - Max wait time in ms
 * @param {number} [pollInterval=2000] - Poll interval in ms
 * @returns {Promise<{done: boolean, frame: import('puppeteer').Frame|null}>}
 */
async function waitForConditionInFrame(page, conditionFn, timeout, pollInterval = 2000) {
  const startTime = Date.now();
  let frame = null;

  while (Date.now() - startTime < timeout) {
    try {
      frame = await getPopupFrame(page);
      const isDone = await frame.evaluate(conditionFn);
      if (isDone) {
        return { done: true, frame };
      }
    } catch (e) {
      // Frame detached or other transient error — will retry with fresh frame
    }
    await new Promise(r => setTimeout(r, pollInterval));
  }

  // Final attempt to get a valid frame reference
  try {
    frame = await getPopupFrame(page);
  } catch (e) {
    // Frame may still be detached
  }

  return { done: false, frame };
}

// ── Wayground tab helpers ───────────────────────────────────────────────────

/**
 * Wait for a Wayground resource tab to open (quiz/flashcard page).
 * 
 * @param {import('puppeteer').Browser} browser
 * @param {number} timeout
 * @returns {Promise<import('puppeteer').Page|null>}
 */
async function waitForWaygroundTab(browser, timeout) {
  const pattern = getResourceUrlPattern();
  const startTime = Date.now();

  while (Date.now() - startTime < timeout) {
    await new Promise(r => setTimeout(r, 1000));

    const pages = await browser.pages();
    const match = pages.find(p => {
      try {
        return pattern.test(p.url());
      } catch (e) {
        return false;
      }
    });

    if (match) return match;
  }

  return null;
}

module.exports = {
  // Environment
  getTestBaseUrl,
  getTestCookieDomain,
  getResourceUrlPattern,
  // Auth
  getAuthCookies,
  authenticatePage,
  // Extension
  getExtensionId,
  // Frame
  getPopupFrame,
  waitForConditionInFrame,
  // Wayground tab
  waitForWaygroundTab,
};
