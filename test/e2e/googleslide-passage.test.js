/**
 * E2E Test: Google Slide → Passage Export → Publish
 * 
 * Tests the full flow:
 * 1. Authenticates via Wayground API
 * 2. Launches Chrome with the extension
 * 3. Opens a Google Slides presentation
 * 4. Generates passage (reading comprehension) questions with PDF attachment
 * 5. Clicks "View on Wayground" to publish and verifies resource page opens
 * 
 * Prerequisites:
 * - Run `npm run build` first to ensure dist/ is up to date
 * 
 * Run with: npm run test:e2e -- --testNamePattern="Google Slide.*Passage"
 */

const puppeteer = require('puppeteer');
const path = require('path');
const { getAuthCookies, authenticatePage, getResourceUrlPattern, getPopupFrame, waitForConditionInFrame, waitForWaygroundTab } = require('./helpers');

// Test configuration
const TEST_SLIDE_URL = 'https://docs.google.com/presentation/d/1Y1veHfFMxmi9eBLopLLzng8UK4rgPJVnJ3lM5pXmFdY/edit?slide=id.p4#slide=id.p4';
const EXTENSION_PATH = path.resolve(__dirname, '../../dist');

// Timeouts
const GENERATION_TIMEOUT = 60000; // 60 seconds for AI generation
const PUBLISH_TIMEOUT = 30000; // 30 seconds for publish
const PAGE_LOAD_TIMEOUT = 30000;
const BUTTON_WAIT_TIMEOUT = 30000;

describe('Google Slide → Passage Export', () => {
  let browser;
  let page;
  let authCookies = [];

  beforeAll(async () => {
    console.log('\n🚀 Starting E2E test: Google Slide → Passage...');
    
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

  test('creates passage from Google Slide with PDF attachment and publishes to Wayground', async () => {
    // Step 1: Navigate to Google Slide
    console.log(`\n📊 Opening Google Slide: ${TEST_SLIDE_URL}`);
    await page.goto(TEST_SLIDE_URL, { 
      waitUntil: 'networkidle2',
      timeout: PAGE_LOAD_TIMEOUT 
    });

    // Wait for Google Slides to load (look for the slide canvas or filmstrip)
    try {
      await page.waitForSelector('.punch-filmstrip-scroll, .punch-viewer-container, #filmstrip', { timeout: 20000 });
      console.log('✅ Google Slides page loaded');
    } catch (e) {
      // Alternative check - wait for any Google Slides specific element
      await page.waitForFunction(() => {
        return document.querySelector('[data-id]') || 
               document.querySelector('.punch-viewer-content') ||
               document.querySelector('[aria-label*="slide"]');
      }, { timeout: 20000 });
      console.log('✅ Google Slides page loaded (alternative check)');
    }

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

    // Step 4: Select Passage activity
    await new Promise(r => setTimeout(r, 2000));
    
    const hasActivityCards = await popupFrame.evaluate(() => {
      return document.querySelectorAll('.activity-card').length > 0;
    });

    if (hasActivityCards) {
      console.log('🎯 Selecting Passage activity...');
      const selected = await popupFrame.evaluate(() => {
        const cards = document.querySelectorAll('.activity-card');
        for (const card of cards) {
          if (card.textContent.includes('Passage')) {
            card.click();
            return true;
          }
        }
        return false;
      });
      if (!selected) {
        console.log('⚠️  Passage activity card not found, checking available cards...');
        const cardTexts = await popupFrame.evaluate(() => {
          return Array.from(document.querySelectorAll('.activity-card')).map(c => c.textContent.trim());
        });
        console.log('   Available cards:', cardTexts);
      }
      await new Promise(r => setTimeout(r, 1000));
    }

    // Step 5: Select all DOK levels
    console.log('📊 Selecting all DOK levels...');
    await popupFrame.evaluate(() => {
      const dokButtons = document.querySelectorAll('[data-dok], .dok-pill, .pill-btn');
      dokButtons.forEach(btn => {
        const text = btn.textContent || btn.dataset.dok || '';
        if (text.includes('DOK') || text.match(/^[1-4]$/)) {
          if (!btn.classList.contains('active') && !btn.classList.contains('selected')) {
            btn.click();
          }
        }
      });
    });
    await new Promise(r => setTimeout(r, 500));

    // Step 6: Select all question types
    console.log('📝 Selecting all question types...');
    await popupFrame.evaluate(() => {
      const typeButtons = document.querySelectorAll('[data-type], .type-pill, .question-type-btn');
      typeButtons.forEach(btn => {
        const text = (btn.textContent || '').toLowerCase();
        if (text.includes('multiple') || text.includes('mcq') || 
            text.includes('fill') || text.includes('blank') || text.includes('fib') ||
            text.includes('open') || text.includes('ended')) {
          if (!btn.classList.contains('active') && !btn.classList.contains('selected')) {
            btn.click();
          }
        }
      });
    });
    await new Promise(r => setTimeout(r, 500));

    // Step 7: Click generate button
    console.log('🚀 Starting passage generation...');
    
    await popupFrame.evaluate(() => {
      const btn = document.querySelector('#create-btn') || 
                  document.querySelector('[data-action="create"]') ||
                  document.querySelector('button.btn-primary');
      if (btn && !btn.disabled) btn.click();
    });

    // Step 8: Wait for generation to complete (resilient to frame detachment)
    console.log(`⏳ Waiting for AI generation (up to ${GENERATION_TIMEOUT / 1000}s)...`);
    
    const genWait = await waitForConditionInFrame(page, () => {
      const questions = document.querySelectorAll('.question-flashcard, .question-card');
      const footer = document.querySelector('#streamingFooter');
      const errorMsg = document.querySelector('.error-message, [data-error]');
      const footerVisible = footer && footer.style.display !== 'none' && footer.style.display !== '';
      return (questions.length > 0 && footerVisible) || !!errorMsg;
    }, GENERATION_TIMEOUT);

    if (!genWait.done) {
      console.log('⚠️  Timeout waiting for generation - checking current state...');
    }

    // Re-acquire frame reference
    popupFrame = genWait.frame || await getPopupFrame(page);

    // Step 9: Check generation results
    const genResults = await popupFrame.evaluate(() => {
      const questions = document.querySelectorAll('.question-flashcard, .question-card');
      const title = document.querySelector('.format-title')?.textContent || '';
      const errorMsg = document.querySelector('.error-message')?.textContent || null;
      const bodyText = document.body.innerText.substring(0, 500);
      const hasLoader = !!document.querySelector('.calm-loader');
      return { 
        questionCount: questions.length, 
        title, 
        error: errorMsg,
        bodyPreview: bodyText,
        hasLoader
      };
    });
    
    // Debug output
    if (genResults.questionCount === 0) {
      console.log('   Debug - Body preview:', genResults.bodyPreview.substring(0, 200));
      console.log('   Debug - Has loader:', genResults.hasLoader);
    }

    console.log(`\n📊 Generated ${genResults.questionCount} questions`);
    console.log(`   Title: ${genResults.title || '(no title)'}`);
    
    if (genResults.error) {
      throw new Error(`Generation failed: ${genResults.error}`);
    }
    
    expect(genResults.questionCount).toBeGreaterThan(0);

    // Step 10: Wait for auto-save to complete, then click View on Wayground
    console.log('\n⏳ Waiting for auto-save to complete...');
    
    // Passage export with PDF upload takes longer (download PDF + upload to S3)
    await new Promise(r => setTimeout(r, 10000));
    
    // Re-acquire frame reference before interacting
    popupFrame = await getPopupFrame(page);
    
    // Check save status (may include PDF warning for large files)
    const saveStatus = await popupFrame.evaluate(() => {
      const statusLabel = document.querySelector('.status-label');
      const hasWarning = document.querySelector('.cta-status-text.has-warning');
      return {
        text: statusLabel?.textContent || '',
        hasWarning: !!hasWarning,
        warningTitle: hasWarning?.querySelector('.status-label')?.title || ''
      };
    });
    
    console.log(`   Save status: ${saveStatus.text}`);
    if (saveStatus.hasWarning) {
      console.log(`   ⚠️  PDF warning: ${saveStatus.warningTitle}`);
    }
    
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

    // Step 11: Wait for Wayground tab to open
    console.log(`⏳ Waiting for Wayground tab to open (up to ${PUBLISH_TIMEOUT / 1000}s)...`);
    
    const waygroundPage = await waitForWaygroundTab(browser, PUBLISH_TIMEOUT);

    if (!waygroundPage) {
      throw new Error('Wayground tab did not open after clicking View on Wayground');
    }

    // Step 12: Verify the resource page loaded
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
    
    console.log('\n✅ Test passed! Passage created from Google Slide (with PDF attachment) and published successfully.');

    await new Promise(r => setTimeout(r, 3000));

  }, GENERATION_TIMEOUT + PUBLISH_TIMEOUT + 120000);
});
