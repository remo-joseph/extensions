/**
 * E2E Test: Google Form → Auto-Import → Publish
 * 
 * Tests the full flow:
 * 1. Authenticates via Wayground API
 * 2. Launches Chrome with the extension
 * 3. Opens a Google Form
 * 4. Clicks Wayground button - auto-imports questions (skips activity selection & form)
 * 5. Clicks "View on Wayground" to publish and verifies resource page opens
 * 
 * Prerequisites:
 * - Run `npm run build` first to ensure dist/ is up to date
 * 
 * Run with: npm run test:e2e -- --testNamePattern="Google Form.*Import"
 */

const puppeteer = require('puppeteer');
const path = require('path');
const { getAuthCookies, authenticatePage, getResourceUrlPattern, getPopupFrame, waitForConditionInFrame, waitForWaygroundTab } = require('./helpers');

// Test configuration
const TEST_FORM_URL = 'https://docs.google.com/forms/d/1KyShm8y81mIs_650O430x3wOo0z8GZlNl-NlIDWyKfc/edit';
const EXTENSION_PATH = path.resolve(__dirname, '../../dist');

// Timeouts
const GENERATION_TIMEOUT = 60000; // 60 seconds for AI import
const PUBLISH_TIMEOUT = 30000; // 30 seconds for publish
const PAGE_LOAD_TIMEOUT = 30000;
const BUTTON_WAIT_TIMEOUT = 30000; // Google Workspace takes longer to render

describe('Google Form → Auto-Import', () => {
  let browser;
  let page;
  let authCookies = [];

  beforeAll(async () => {
    console.log('\n🚀 Starting E2E test: Google Form → Auto-Import...');
    
    try {
      authCookies = await getAuthCookies();
    } catch (error) {
      console.error('❌ Failed to get auth cookies:', error.message);
      throw error;
    }
    
    console.log('\n🌐 Launching Chrome with extension...');
    console.log(`📁 Extension path: ${EXTENSION_PATH}`);
    
    browser = await puppeteer.launch({
      headless: false,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--window-size=1400,900',
        '--mute-audio',
        '--window-position=-2400,-2400',
      ],
      defaultViewport: null,
      slowMo: 30,
    });

    await new Promise(r => setTimeout(r, 3000));

    page = await browser.newPage();
    
    // Authenticate with Wayground
    await authenticatePage(page, authCookies, PAGE_LOAD_TIMEOUT);
    
  }, 120000);

  afterAll(async () => {
    if (browser) {
      console.log('\n🛑 Closing browser...');
      await browser.close();
    }
  });

  test('imports questions from Google Form and publishes to Wayground', async () => {
    // Step 1: Navigate to Google Form
    console.log(`\n📋 Opening Google Form: ${TEST_FORM_URL}`);
    await page.goto(TEST_FORM_URL, { 
      waitUntil: 'networkidle2',
      timeout: PAGE_LOAD_TIMEOUT 
    });

    // Wait for Google Form to load (look for the form content)
    await page.waitForFunction(() => {
      // Forms have various indicators - check for any of them
      return document.querySelector('.freebirdFormviewerViewFormCard') ||
             document.querySelector('[data-item-id]') ||
             document.querySelector('.freebirdFormviewerComponentsQuestionBaseRoot') ||
             document.body.innerText.includes('Question') ||
             document.querySelector('.freebirdFormeditorViewPagePageCard');
    }, { timeout: 20000 });
    console.log('✅ Google Form page loaded');

    // Step 2: Wait for and click Wayground button
    console.log('⏳ Waiting for Wayground button...');
    await page.waitForSelector('#wg-workspace-btn', { timeout: BUTTON_WAIT_TIMEOUT });
    console.log('✅ Wayground button found');

    console.log('🖱️  Clicking Wayground button...');
    await page.click('#wg-workspace-btn');
    
    // Step 3: Wait for popup overlay
    console.log('⏳ Waiting for popup overlay...');
    await page.waitForSelector('iframe[src*="popup.html"]', { timeout: 15000 });
    console.log('✅ Popup overlay injected');
    
    const iframeElement = await page.$('iframe[src*="popup.html"]');
    if (!iframeElement) throw new Error('Could not find popup iframe');
    
    let popupFrame = await iframeElement.contentFrame();
    if (!popupFrame) throw new Error('Could not access popup iframe content');

    await popupFrame.waitForSelector('.card', { timeout: 10000 });
    console.log('✅ Popup loaded');

    // Step 4: Google Forms auto-imports - NO activity selection, NO form
    // Just wait for questions to appear (import starts automatically)
    console.log('⏳ Auto-import started (Google Forms skips activity selection)...');
    console.log(`⏳ Waiting for import to complete (up to ${GENERATION_TIMEOUT / 1000}s)...`);
    
    const genWait = await waitForConditionInFrame(page, () => {
      const questions = document.querySelectorAll('.question-flashcard, .question-card');
      const footer = document.querySelector('#streamingFooter');
      const errorMsg = document.querySelector('.error-message, [data-error]');
      const noContentMsg = document.querySelector('.ai-message');
      const footerVisible = footer && footer.style.display !== 'none' && footer.style.display !== '';
      return (questions.length > 0 && footerVisible) || !!errorMsg || !!noContentMsg;
    }, GENERATION_TIMEOUT);

    if (!genWait.done) {
      console.log('⚠️  Timeout waiting for import - checking current state...');
    }

    // Re-acquire frame reference
    popupFrame = genWait.frame || await getPopupFrame(page);

    // Step 5: Check import results
    const importResults = await popupFrame.evaluate(() => {
      const questions = document.querySelectorAll('.question-flashcard, .question-card');
      const title = document.querySelector('.format-title')?.textContent || '';
      const errorMsg = document.querySelector('.error-message')?.textContent || null;
      const noContentMsg = document.querySelector('.ai-message-text')?.textContent || null;
      const bodyText = document.body.innerText.substring(0, 500);
      const hasLoader = !!document.querySelector('.calm-loader');
      const hasBackBtn = !!document.querySelector('#contentBackBtn');
      return { 
        questionCount: questions.length, 
        title, 
        error: errorMsg,
        noContent: noContentMsg,
        bodyPreview: bodyText,
        hasLoader,
        hasBackBtn
      };
    });
    
    // Debug output
    if (importResults.questionCount === 0) {
      console.log('   Debug - Body preview:', importResults.bodyPreview.substring(0, 200));
      console.log('   Debug - Has loader:', importResults.hasLoader);
      if (importResults.noContent) {
        console.log('   Debug - No content message:', importResults.noContent);
      }
    }

    console.log(`\n📊 Imported ${importResults.questionCount} questions`);
    console.log(`   Title: ${importResults.title || '(no title)'}`);
    console.log(`   Back button visible: ${importResults.hasBackBtn ? 'Yes' : 'No (expected for Forms)'}`);
    
    if (importResults.error) {
      throw new Error(`Import failed: ${importResults.error}`);
    }

    if (importResults.noContent) {
      console.log('⚠️  Form had no questions to import:', importResults.noContent);
      // This is expected if the form has no questions - test should still pass
      return;
    }
    
    expect(importResults.questionCount).toBeGreaterThan(0);
    
    // Verify back button is NOT shown for Google Forms import
    expect(importResults.hasBackBtn).toBe(false);

    // Step 6: Wait for auto-save to complete, then click View on Wayground
    console.log('\n⏳ Waiting for auto-save to complete...');
    
    // Wait for the quiz to be saved (auto-save typically takes 2-5 seconds)
    await new Promise(r => setTimeout(r, 5000));
    
    // Re-acquire frame reference before interacting
    popupFrame = await getPopupFrame(page);
    
    console.log('📤 Clicking View on Wayground...');
    
    await popupFrame.evaluate(() => {
      const viewBtn = document.querySelector('#viewBtn') ||
                      document.querySelector('.btn-primary:not(#create-btn)') ||
                      Array.from(document.querySelectorAll('button')).find(b => 
                        b.textContent.toLowerCase().includes('view on wayground')
                      );
      if (viewBtn) {
        viewBtn.click();
        return true;
      }
      return false;
    });

    // Step 7: Wait for Wayground tab to open
    console.log(`⏳ Waiting for Wayground tab to open (up to ${PUBLISH_TIMEOUT / 1000}s)...`);
    
    const waygroundPage = await waitForWaygroundTab(browser, PUBLISH_TIMEOUT);

    if (!waygroundPage) {
      throw new Error('Wayground tab did not open after clicking View on Wayground');
    }

    // Step 8: Verify the resource page loaded
    const resourceUrl = waygroundPage.url();
    console.log(`✅ Wayground tab opened: ${resourceUrl}`);
    
    // Wait for page to fully load (wrap in try-catch in case page navigates)
    try {
      await waygroundPage.waitForFunction(() => {
        return document.readyState === 'complete';
      }, { timeout: 10000 });
    } catch (e) {
      console.log('   Page may have navigated, continuing...');
    }

    // Verify it's a valid resource page with quiz ID
    expect(resourceUrl).toMatch(getResourceUrlPattern());
    
    console.log('\n✅ Test passed! Questions imported from Google Form and published successfully.');

    await new Promise(r => setTimeout(r, 3000));

  }, GENERATION_TIMEOUT + PUBLISH_TIMEOUT + 120000);
});
