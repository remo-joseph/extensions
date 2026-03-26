# Test Suite Documentation

This document provides guidance for writing and maintaining E2E tests for the Wayground Chrome Extension.

---

## First Time Setup

Before running tests for the first time:

```bash
# 1. Install dependencies
npm install

# 2. Build the extension
npm run build

# 3. Set up test credentials
cp test/.env.example test/.env
# Edit test/.env and add your Wayground test account credentials
```

---

## Quick Reference

```bash
# Run all E2E tests
npm run test:e2e

# Run specific test file
npx jest --config test/e2e/jest.config.js test/e2e/youtube-assessment.test.js
npx jest --config test/e2e/jest.config.js test/e2e/googledoc-assessment.test.js

# Run by name pattern
npm run test:e2e -- --testNamePattern="Assessment"
npm run test:e2e -- --testNamePattern="Flashcard"
npm run test:e2e -- --testNamePattern="Passage"

# Run by content source
npm run test:e2e -- --testNamePattern="YouTube"
npm run test:e2e -- --testNamePattern="Google Doc"
npm run test:e2e -- --testNamePattern="Google Slide"
npm run test:e2e -- --testNamePattern="Google Form"
npm run test:e2e -- --testNamePattern="Webpage"

# Run specific combinations
npm run test:e2e -- --testNamePattern="YouTube.*Assessment"
npm run test:e2e -- --testNamePattern="Google Doc.*Flashcard"
npm run test:e2e -- --testNamePattern="Google Doc.*Passage"
npm run test:e2e -- --testNamePattern="Google Slide.*Assessment"
npm run test:e2e -- --testNamePattern="Google Slide.*Passage"
npm run test:e2e -- --testNamePattern="Webpage.*Assessment"
npm run test:e2e -- --testNamePattern="Webpage.*Passage"

# Prerequisites (before each test run)
npm run build  # Rebuild if you changed source code
```

---

## Test Structure

```
test/
├── .env                              # Your test credentials (gitignored)
├── .env.example                      # Template for credentials
├── TEST-CLAUDE.md                    # This documentation
└── e2e/
    ├── setup.js                      # Loads .env, validates credentials
    ├── jest.config.js                # Jest configuration
    ├── youtube-assessment.test.js    # YouTube → Assessment → Publish
    ├── youtube-flashcards.test.js    # YouTube → Flashcards → Publish
    ├── googledoc-assessment.test.js  # Google Doc → Assessment → Publish
    ├── googledoc-flashcards.test.js  # Google Doc → Flashcards → Publish
    ├── googledoc-passage.test.js     # Google Doc → Passage (PDF attach) → Publish
    ├── googleslide-assessment.test.js # Google Slide → Assessment → Publish
    ├── googleslide-flashcards.test.js # Google Slide → Flashcards → Publish
    ├── googleslide-passage.test.js   # Google Slide → Passage (PDF attach) → Publish
    ├── googleform-import.test.js     # Google Form → Auto-Import → Publish
    ├── webpage-assessment.test.js    # Webpage (Readability) → Assessment → Publish
    ├── webpage-flashcards.test.js    # Webpage (Readability) → Flashcards → Publish
    └── webpage-passage.test.js       # Webpage (Readability) → Passage (URL embed) → Publish
```

---

## Test Results (Latest Run)

| Test | Duration | Result |
|------|----------|--------|
| YouTube → Assessment | ~45s | ✅ 10 questions |
| YouTube → Flashcards | ~22s | ✅ 10 flashcards |
| Google Doc → Assessment | ~62s | ✅ 10 questions |
| Google Doc → Flashcards | ~33s | ✅ 15 flashcards |
| Google Doc → Passage | - | ⬜ Not yet run |
| Google Slide → Assessment | ~77s | ✅ 10 questions |
| Google Slide → Flashcards | ~38s | ✅ 16 flashcards |
| Google Slide → Passage | - | ⬜ Not yet run |
| Google Form → Auto-Import | ~30s | ✅ Imports questions as-is |
| Webpage → Assessment | - | ⬜ Not yet run |
| Webpage → Flashcards | ~26s | ✅ 14 flashcards |
| Webpage → Passage | - | ⬜ Not yet run |

---

## Test Architecture

### How E2E Tests Work

1. **Environment Setup**: `setup.js` loads credentials from `test/.env`
2. **Authentication**: Tests authenticate via Wayground's login API to get session cookies
3. **Browser Launch**: Puppeteer launches Chrome with the extension loaded from `dist/`
4. **Cookie Injection**: Auth cookies are set in the browser
5. **User Flow Simulation**: Tests click buttons, fill forms, and wait for results
6. **Verification**: Tests assert that content was generated and published

### Key Components

| Component | Purpose |
|-----------|---------|
| `puppeteer` | Controls Chrome browser |
| `jest` | Test runner and assertions |
| `dotenv` | Loads credentials from .env file |
| `dist/` | Built extension (must exist) |
| Wayground API | Authentication |

---

## Test Configuration

### Credentials Setup

Tests load credentials from environment variables. **Setup before first run:**

```bash
# Copy the example env file
cp test/.env.example test/.env

# Edit test/.env and add your test account credentials
```

The `.env` file format:
```
TEST_EMAIL=your-test-email@example.com
TEST_PASSWORD=your-test-password
```

**Note**: `test/.env` is gitignored - your credentials won't be committed.

If credentials are missing, you'll see:
```
❌ Missing required environment variables: TEST_EMAIL, TEST_PASSWORD
   Copy test/.env.example to test/.env and fill in your credentials.
```

### Timeouts

| Constant | YouTube | Google Workspace | Purpose |
|----------|---------|------------------|---------|
| `GENERATION_TIMEOUT` | 30000ms | 60000ms | Wait for AI to generate content |
| `PUBLISH_TIMEOUT` | 30000ms | 30000ms | Wait for Wayground tab to open |
| `PAGE_LOAD_TIMEOUT` | 30000ms | 30000ms | Wait for pages to load |
| `BUTTON_WAIT_TIMEOUT` | 15000ms | 30000ms | Wait for Wayground button to appear |

### Test URLs

| Source | URL |
|--------|-----|
| YouTube | `https://www.youtube.com/watch?v=vSQjk9jKarg` |
| Google Doc | `https://docs.google.com/document/d/1rKTDU4OTTnMZZdEPjtzBshZ_8e_gve_Gy93g0BmcRbY/edit` |
| Google Slide | `https://docs.google.com/presentation/d/1Y1veHfFMxmi9eBLopLLzng8UK4rgPJVnJ3lM5pXmFdY/edit` |
| Google Form | `https://docs.google.com/forms/d/1KyShm8y81mIs_650O430x3wOo0z8GZlNl-NlIDWyKfc/edit` |
| Webpage | `https://education.nationalgeographic.org/resource/photosynthesis/` |

---

## Writing New Tests

### Template Structure

```javascript
const puppeteer = require('puppeteer');
const path = require('path');

// Configuration
const TEST_URL = 'https://example.com/content';
const EXTENSION_PATH = path.resolve(__dirname, '../../dist');

// Test credentials (loaded from test/.env by setup.js)
const TEST_EMAIL = process.env.TEST_EMAIL;
const TEST_PASSWORD = process.env.TEST_PASSWORD;

// Timeouts
const GENERATION_TIMEOUT = 60000; // 60s for Google Workspace, 30s for YouTube
const PUBLISH_TIMEOUT = 30000;
const PAGE_LOAD_TIMEOUT = 30000;

describe('Test Suite Name', () => {
  let browser;
  let page;
  let authCookies = [];

  // Authentication helper
  async function getAuthCookies() {
    // ... login API call using TEST_EMAIL and TEST_PASSWORD ...
  }

  beforeAll(async () => {
    // 1. Get auth cookies
    authCookies = await getAuthCookies();
    
    // 2. Launch browser with extension
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
      ],
    });
    
    // 3. Set cookies
    page = await browser.newPage();
    await page.goto('https://wayground.com');
    for (const cookie of authCookies) {
      await page.setCookie(cookie);
    }
  }, 120000);

  afterAll(async () => {
    if (browser) await browser.close();
  });

  test('test case name', async () => {
    // Test steps here
  }, TOTAL_TIMEOUT);
});
```

---

## Common Patterns

### 1. Interacting with the Extension Popup

The extension popup is injected as an iframe on YouTube and Google Workspace pages.

**YouTube:**
```javascript
await page.click('#wg-title-btn');
```

**Google Docs/Slides:**
```javascript
await page.click('#wg-workspace-btn');
```

Then wait for the popup iframe:

```javascript
// Wait for popup iframe
await page.waitForSelector('iframe[src*="popup.html"]');

// Get iframe content
const iframeElement = await page.$('iframe[src*="popup.html"]');
const popupFrame = await iframeElement.contentFrame();

// Now interact with popup content via popupFrame
await popupFrame.waitForSelector('.card');
await popupFrame.evaluate(() => {
  document.querySelector('#create-btn').click();
});
```

### 2. Selecting Activity Type

```javascript
// Select Assessment
await popupFrame.evaluate(() => {
  const cards = document.querySelectorAll('.activity-card');
  for (const card of cards) {
    if (card.textContent.includes('Assessment')) {
      card.click();
      break;
    }
  }
});

// Select Flashcards
await popupFrame.evaluate(() => {
  const cards = document.querySelectorAll('.activity-card');
  for (const card of cards) {
    if (card.textContent.includes('Flashcard')) {
      card.click();
      break;
    }
  }
});

// Select Passage
await popupFrame.evaluate(() => {
  const cards = document.querySelectorAll('.activity-card');
  for (const card of cards) {
    if (card.textContent.includes('Passage')) {
      card.click();
      break;
    }
  }
});
```

### 3. Selecting DOK Levels and Question Types

```javascript
// Select all DOK levels
await popupFrame.evaluate(() => {
  const dokButtons = document.querySelectorAll('[data-dok], .dok-pill, .pill-btn');
  dokButtons.forEach(btn => {
    const text = btn.textContent || '';
    if (text.includes('DOK') || text.match(/^[1-4]$/)) {
      if (!btn.classList.contains('active')) {
        btn.click();
      }
    }
  });
});

// Select all question types
await popupFrame.evaluate(() => {
  const typeButtons = document.querySelectorAll('[data-type], .type-pill');
  typeButtons.forEach(btn => {
    const text = (btn.textContent || '').toLowerCase();
    if (text.includes('multiple') || text.includes('fill') || text.includes('open')) {
      if (!btn.classList.contains('active')) {
        btn.click();
      }
    }
  });
});
```

### 4. Waiting for Generation

```javascript
try {
  await popupFrame.waitForFunction(() => {
    const questions = document.querySelectorAll('.question-flashcard, .question-card');
    const errorMsg = document.querySelector('.error-message, [data-error]');
    const loader = document.querySelector('.calm-loader');
    // Wait for actual questions OR error, and loader must be gone
    return (questions.length > 0 || errorMsg) && !loader;
  }, { timeout: GENERATION_TIMEOUT });
} catch (e) {
  console.log('⚠️  Timeout waiting for generation - checking current state...');
}

// Additional wait to ensure all content has streamed in
await new Promise(r => setTimeout(r, 2000));
```

### 5. Waiting for Generation to Complete

**For assessments**, wait for BOTH questions AND visible footer:

```javascript
await popupFrame.waitForFunction(() => {
  const questions = document.querySelectorAll('.question-flashcard, .question-card');
  const footer = document.querySelector('#streamingFooter');
  const errorMsg = document.querySelector('.error-message, [data-error]');
  // Footer visible indicates finalization is complete
  const footerVisible = footer && footer.style.display !== 'none' && footer.style.display !== '';
  return (questions.length > 0 && footerVisible) || errorMsg;
}, { timeout: GENERATION_TIMEOUT });
```

**For flashcards**, wait for the flip container (only appears after finalization):

```javascript
await popupFrame.waitForFunction(() => {
  const flashcards = document.querySelectorAll('.flashcard-flip-container, .flashcard-card, .question-flashcard');
  const formatHeader = document.querySelector('.format-header-row');
  const errorMsg = document.querySelector('.error-message, [data-error]');
  const loader = document.querySelector('.calm-loader');
  return (flashcards.length > 0 || formatHeader || errorMsg) && !loader;
}, { timeout: GENERATION_TIMEOUT });
```

### 6. Passage Tests: Checking PDF Warning Status

Passage exports from Google Workspace files attempt to attach the document as a PDF. If the PDF exceeds 5 MB, it falls back to a URL embed. Tests should check the save status for warnings:

```javascript
// Wait longer for Passage auto-save (PDF download + upload takes more time)
await new Promise(r => setTimeout(r, 10000));

// Check save status for PDF warnings
const saveStatus = await popupFrame.evaluate(() => {
  const statusLabel = document.querySelector('.status-label');
  const hasWarning = document.querySelector('.cta-status-text.has-warning');
  return {
    text: statusLabel?.textContent || '',
    hasWarning: !!hasWarning,
    warningTitle: hasWarning?.querySelector('.status-label')?.title || ''
  };
});

console.log(`Save status: ${saveStatus.text}`);
if (saveStatus.hasWarning) {
  console.log(`⚠️  PDF warning: ${saveStatus.warningTitle}`);
  // Warning means PDF was too large, URL embed was used instead - quiz still saved successfully
}
```

### 7. Waiting for Auto-Save and Clicking View on Wayground

After generation completes, the quiz is auto-saved as a draft in the background. **You must wait for the auto-save to complete** before clicking "View on Wayground".

```javascript
// Wait for auto-save to complete (typically 2-5 seconds)
console.log('⏳ Waiting for auto-save to complete...');
await new Promise(r => setTimeout(r, 5000));

// Click View on Wayground (publishes the auto-saved quiz)
await popupFrame.evaluate(() => {
  const viewBtn = document.querySelector('#viewBtn') ||
                  document.querySelector('.btn-primary:not(#create-btn)') ||
                  Array.from(document.querySelectorAll('button')).find(b => 
                    b.textContent.toLowerCase().includes('view on wayground')
                  );
  if (viewBtn) viewBtn.click();
});

// Wait for new tab with specific quiz URL (includes quiz ID)
let waygroundPage = null;
const startTime = Date.now();

while (Date.now() - startTime < PUBLISH_TIMEOUT) {
  await new Promise(r => setTimeout(r, 1000));
  
  const pages = await browser.pages();
  waygroundPage = pages.find(p => {
    try {
      const url = p.url();
      // Look for quiz URL with ID (24 hex chars) - more specific than just /admin
      return url.match(/wayground\.com\/admin\/quiz\/[a-f0-9]{24}/i) ||
             url.match(/wayground\.com\/quiz\/[a-f0-9]{24}/i) ||
             url.match(/wayground\.com\/flashcard\/[a-f0-9]{24}/i);
    } catch (e) {
      // Page not ready yet (avoids "Requesting main frame too early!" error)
      return false;
    }
  });
  
  if (waygroundPage) break;
}

expect(waygroundPage).not.toBeNull();

// Wait for page to load (wrap in try-catch in case page navigates)
try {
  await waygroundPage.waitForFunction(() => {
    return document.readyState === 'complete';
  }, { timeout: 10000 });
} catch (e) {
  console.log('Page may have navigated, continuing...');
}

// Verify URL contains quiz ID
expect(waygroundPage.url()).toMatch(/wayground\.com.*(admin\/quiz|quiz|flashcard)\/[a-f0-9]{24}/i);
```

---

## Platform-Specific Notes

### YouTube Tests
- Button selector: `#wg-title-btn`
- Wait for page: `#above-the-fold #title h1`
- Generation timeout: 30s (shorter content)

### Google Docs Tests
- Button selector: `#wg-workspace-btn`
- Wait for page: `.kix-appview-editor`
- Generation timeout: 60s (may have more content)
- **Passage test**: Selects "Passage" activity → exports as reading-quiz with PDF attachment
- Auto-save wait: 8s for Passage (PDF upload takes longer than standard save)
- Checks for PDF size warning in save status (shown if PDF > 5 MB)

### Google Slides Tests
- Button selector: `#wg-workspace-btn`
- Wait for page: `.punch-filmstrip-scroll, .punch-viewer-container, #filmstrip`
- Generation timeout: 60s
- Note: Google Slides DOM varies; test uses multiple fallback selectors
- **Passage test**: Selects "Passage" activity → exports as reading-quiz with PDF attachment
- Auto-save wait: 8s for Passage (PDF upload takes longer than standard save)
- Checks for PDF size warning in save status (shown if PDF > 5 MB)

### Google Forms Tests (Auto-Import)
- Button selector: `#wg-workspace-btn`
- Wait for page: `.freebirdFormviewerViewFormCard` or similar form elements
- Import timeout: 60s
- **Special behavior**: Google Forms auto-imports questions directly - NO activity selection, NO generation form
- Back button is hidden on the output page (nothing to go back to)
- Questions are imported exactly as written in the form (not regenerated)
- Correct answers are determined by AI analysis if not indicated in the form

### Webpage Tests (Readability)
- No injected button - test manually creates popup overlay
- Uses extension ID to construct `chrome-extension://` popup URL
- Wait for page: `document.body.innerText.length > 500`
- Generation timeout: 60s
- Content extracted via Mozilla Readability library
- **Assessment test**: Selects "Assessment" activity → standard quiz export
- **Passage test**: Selects "Passage" activity → reading-quiz with URL embed (no PDF since it's not a Google file)
- **Flashcards test**: Selects "Flashcards" activity → flashcard set export

---

## Debugging Tests

### View Browser During Test

Tests run with `headless: false` so you can see the browser. Add delays to pause:

```javascript
await new Promise(r => setTimeout(r, 5000)); // Pause 5 seconds
```

### Console Logging

Tests output detailed logs:
```
🚀 Starting E2E test: YouTube → Assessment...
🔑 Authenticating via API...
   ✓ Got initial cookies
   ✓ Login API successful
🌐 Launching Chrome with extension...
📺 Opening YouTube video...
✅ YouTube video page loaded
🖱️  Clicking Wayground button...
✅ Popup overlay injected
🎯 Selecting Assessment activity...
🚀 Starting question generation...
⏳ Waiting for AI generation (up to 30s)...
📊 Generated 10 questions
⏳ Waiting for auto-save to complete...
📤 Clicking View on Wayground...
✅ Wayground tab opened: https://wayground.com/admin/quiz/69820c2cce9fd3faf1773a9b
✅ Test passed!
```

### Common Issues

| Issue | Error Message | Solution |
|-------|---------------|----------|
| Missing credentials | `Missing required environment variables: TEST_EMAIL, TEST_PASSWORD` | Run `cp test/.env.example test/.env` and fill in credentials |
| Extension not loading | Extension button not found | Run `npm run build` first |
| Auth fails | `Login failed: 401` | Check test credentials are valid in `test/.env` |
| Timeout on generation | `Timeout waiting for generation` | Increase `GENERATION_TIMEOUT` |
| Quiz not saved yet | Alert: `Quiz not saved yet. Please wait a moment and try again.` | Increase auto-save wait time (currently 5 seconds) |
| Requesting main frame too early | `Requesting main frame too early!` | Wrap `p.url()` in try-catch when checking pages |
| Wrong tab detected | Opens `/admin` instead of `/admin/quiz/{id}` | Use specific URL pattern with quiz ID: `/admin/quiz/[a-f0-9]{24}` |
| Page closed during wait | `Session closed. Most likely the page has been closed.` | Wrap `waitForFunction` in try-catch |
| 0 questions generated | `expect(received).toBeGreaterThan(expected)` with `Received: 0` | Wait for BOTH questions AND visible footer |
| Popup iframe not found | `Could not find popup iframe` | Button click may have failed; add retry |
| Wayground tab doesn't open | `Wayground tab did not open after clicking View on Wayground` | Check `#viewBtn` selector and auto-save completion |
| Google Workspace button not found | Timeout on `#wg-workspace-btn` | Google apps load slowly; increase `BUTTON_WAIT_TIMEOUT` |

---

## Adding New Test Flows

### For New Content Sources

1. Copy an existing test file as template
2. Update the URL and navigation logic
3. Update the button selector (YouTube: `#wg-title-btn`, Google Workspace: `#wg-workspace-btn`)
4. Adjust page load selectors for the content source
5. Test the popup interaction flow

### For New Activity Types

1. Copy an existing test file for the same content source as a template
2. Change the activity selection:
   ```javascript
   // For Passage
   if (card.textContent.includes('Passage')) { card.click(); }
   // For Video Quiz (future)
   if (card.textContent.includes('Video')) { card.click(); }
   ```
3. For Passage tests from Google Workspace:
   - Increase auto-save wait to 8s (PDF upload takes longer)
   - Add PDF warning status check (see pattern #6 above)
4. Adjust result verification for the activity type

---

## CI/CD Integration

Tests can be run in CI but require:
1. Chrome/Chromium installed
2. `headless: false` (extensions require headed mode)
3. Display server (Xvfb on Linux)
4. Environment variables set for `TEST_EMAIL` and `TEST_PASSWORD`

Example GitHub Actions setup:
```yaml
- name: Run E2E Tests
  uses: coactions/setup-xvfb@v1
  env:
    TEST_EMAIL: ${{ secrets.TEST_EMAIL }}
    TEST_PASSWORD: ${{ secrets.TEST_PASSWORD }}
  with:
    run: npm run test:e2e
```

---

## File Naming Convention

```
test/e2e/{source}-{activity}.test.js
```

Examples:
- `youtube-assessment.test.js` - YouTube → Assessment
- `youtube-flashcards.test.js` - YouTube → Flashcards
- `googledoc-assessment.test.js` - Google Doc → Assessment
- `googledoc-flashcards.test.js` - Google Doc → Flashcards
- `googledoc-passage.test.js` - Google Doc → Passage (PDF attachment)
- `googleslide-assessment.test.js` - Google Slide → Assessment
- `googleslide-flashcards.test.js` - Google Slide → Flashcards
- `googleslide-passage.test.js` - Google Slide → Passage (PDF attachment)
- `googleform-import.test.js` - Google Form → Auto-Import (special flow)
- `webpage-assessment.test.js` - Webpage → Assessment
- `webpage-flashcards.test.js` - Webpage → Flashcards
- `webpage-passage.test.js` - Webpage → Passage (URL embed)
- `chatgpt-flashcards.test.js` - ChatGPT → Flashcards (future)
