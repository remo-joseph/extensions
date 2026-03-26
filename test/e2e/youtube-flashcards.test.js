/**
 * E2E Test: YouTube → Flashcards Creation → Publish
 * 
 * Tests the full flow:
 * 1. Authenticates via Wayground API
 * 2. Launches Chrome with the extension
 * 3. Opens a YouTube video
 * 4. Generates flashcards
 * 5. Clicks "View on Wayground" to publish and verifies resource page opens
 * 
 * Prerequisites:
 * - Run `npm run build` first to ensure dist/ is up to date
 * 
 * Run with: npm run test:e2e
 */

const puppeteer = require('puppeteer');
const path = require('path');
const { getAuthCookies, authenticatePage, getResourceUrlPattern, getPopupFrame, waitForConditionInFrame, waitForWaygroundTab } = require('./helpers');

// Test configuration
const TEST_VIDEO_URL = 'https://www.youtube.com/watch?v=vSQjk9jKarg';
const EXTENSION_PATH = path.resolve(__dirname, '../../dist');

// Timeouts
const GENERATION_TIMEOUT = 60000; // 60 seconds for AI generation
const PUBLISH_TIMEOUT = 30000; // 30 seconds for publish
const PAGE_LOAD_TIMEOUT = 30000;

describe('YouTube → Flashcards Creation', () => {
  let browser;
  let page;
  let authCookies = [];

  beforeAll(async () => {
    console.log('\n🚀 Starting E2E test: YouTube → Flashcards...');
    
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
    
    await authenticatePage(page, authCookies, PAGE_LOAD_TIMEOUT);
    
  }, 120000);

  afterAll(async () => {
    if (browser) {
      console.log('\n🛑 Closing browser...');
      await browser.close();
    }
  });

  test('creates flashcards and publishes to Wayground', async () => {
    // Step 1: Navigate to YouTube video
    console.log(`\n📺 Opening YouTube video: ${TEST_VIDEO_URL}`);
    await page.goto(TEST_VIDEO_URL, { 
      waitUntil: 'networkidle2',
      timeout: PAGE_LOAD_TIMEOUT 
    });

    await page.waitForSelector('#above-the-fold #title h1', { timeout: 15000 });
    console.log('✅ YouTube video page loaded');

    // Step 2: Wait for and click Wayground button
    console.log('⏳ Waiting for Wayground button...');
    await page.waitForSelector('#wg-title-btn', { timeout: 15000 });
    console.log('✅ Wayground button found');

    console.log('🖱️  Clicking Wayground button...');
    await page.click('#wg-title-btn');
    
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

    // Step 4: Select Flashcards activity
    await new Promise(r => setTimeout(r, 2000));
    
    const hasActivityCards = await popupFrame.evaluate(() => {
      return document.querySelectorAll('.activity-card').length > 0;
    });

    if (hasActivityCards) {
      console.log('🎯 Selecting Flashcards activity...');
      await popupFrame.evaluate(() => {
        const cards = document.querySelectorAll('.activity-card');
        for (const card of cards) {
          if (card.textContent.includes('Flashcard')) {
            card.click();
            break;
          }
        }
      });
      await new Promise(r => setTimeout(r, 1000));
    }

    // Step 5: Click generate button
    console.log('🚀 Starting flashcard generation...');
    
    await popupFrame.evaluate(() => {
      const btn = document.querySelector('#create-btn') || 
                  document.querySelector('[data-action="create"]') ||
                  document.querySelector('button.btn-primary');
      if (btn && !btn.disabled) btn.click();
    });

    // Step 6: Wait for generation to complete (resilient to frame detachment)
    console.log(`⏳ Waiting for AI generation (up to ${GENERATION_TIMEOUT / 1000}s)...`);
    
    const genWait = await waitForConditionInFrame(page, () => {
      const flashcards = document.querySelectorAll('.flashcard-flip-container, .flashcard-card, .question-flashcard');
      const formatHeader = document.querySelector('.format-header-row');
      const errorMsg = document.querySelector('.error-message, [data-error]');
      const loader = document.querySelector('.calm-loader');
      return (flashcards.length > 0 || formatHeader || !!errorMsg) && !loader;
    }, GENERATION_TIMEOUT);

    if (!genWait.done) {
      console.log('⚠️  Timeout waiting for generation');
    }

    // Re-acquire frame reference
    popupFrame = genWait.frame || await getPopupFrame(page);

    // Step 7: Check generation results
    const genResults = await popupFrame.evaluate(() => {
      const flashcards = document.querySelectorAll('.flashcard-flip-container, .flashcard-card, .question-flashcard');
      const title = document.querySelector('.format-title')?.textContent || '';
      const errorMsg = document.querySelector('.error-message')?.textContent || null;
      const count = document.querySelector('.format-source')?.textContent || '';
      return { 
        flashcardCount: flashcards.length, 
        title, 
        error: errorMsg,
        countText: count
      };
    });

    console.log(`\n📊 Generated flashcards`);
    console.log(`   Title: ${genResults.title || '(no title)'}`);
    console.log(`   Count: ${genResults.countText || genResults.flashcardCount}`);
    
    if (genResults.error) {
      throw new Error(`Generation failed: ${genResults.error}`);
    }
    
    // For flashcards, we check for any indication of success
    const hasContent = genResults.flashcardCount > 0 || genResults.title.length > 0;
    expect(hasContent).toBe(true);

    // Step 8: Wait for auto-save to complete, then click View on Wayground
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

    // Step 9: Wait for Wayground tab to open
    console.log(`⏳ Waiting for Wayground tab to open (up to ${PUBLISH_TIMEOUT / 1000}s)...`);
    
    const waygroundPage = await waitForWaygroundTab(browser, PUBLISH_TIMEOUT);

    if (!waygroundPage) {
      throw new Error('Wayground tab did not open after clicking View on Wayground');
    }

    // Step 10: Verify the resource page loaded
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
    
    console.log('\n✅ Test passed! Flashcards created and published successfully.');

    await new Promise(r => setTimeout(r, 3000));

  }, GENERATION_TIMEOUT + PUBLISH_TIMEOUT + 120000);
});
