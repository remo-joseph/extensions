/**
 * E2E Test: Google Slide -> Presentation Import
 *
 * Covers:
 * 1) Full presentation import flow with auto-generate enabled
 * 2) Presentation form behavior (toggle + lesson intent pills)
 *
 * Prerequisites:
 * - Run `npm run build` first to ensure dist/ is up to date
 *
 * Run with:
 * npm run test:e2e -- --testNamePattern="Google Slide.*Presentation Import"
 */

const puppeteer = require('puppeteer');
const path = require('path');
const {
  getAuthCookies,
  authenticatePage,
  getPopupFrame,
  waitForConditionInFrame,
  getTestBaseUrl,
} = require('./helpers');

const TEST_SLIDE_URL = 'https://docs.google.com/presentation/d/1Y1veHfFMxmi9eBLopLLzng8UK4rgPJVnJ3lM5pXmFdY/edit?slide=id.p4#slide=id.p4';
const EXTENSION_PATH = path.resolve(__dirname, '../../dist');

const PAGE_LOAD_TIMEOUT = 30000;
const BUTTON_WAIT_TIMEOUT = 30000;
const IMPORT_TIMEOUT = 210000; // up to 3.5 minutes

async function waitForSlidesPage(page) {
  try {
    await page.waitForSelector('.punch-filmstrip-scroll, .punch-viewer-container, #filmstrip', { timeout: 20000 });
  } catch (e) {
    await page.waitForFunction(() => {
      return (
        document.querySelector('[data-id]') ||
        document.querySelector('.punch-viewer-content') ||
        document.querySelector('[aria-label*="slide"]')
      );
    }, { timeout: 20000 });
  }
}

async function openPopupFromSlides(page) {
  await page.goto(TEST_SLIDE_URL, {
    waitUntil: 'networkidle2',
    timeout: PAGE_LOAD_TIMEOUT,
  });
  await waitForSlidesPage(page);

  await page.waitForSelector('#wg-workspace-btn', { timeout: BUTTON_WAIT_TIMEOUT });
  await page.click('#wg-workspace-btn');

  await page.waitForSelector('iframe[src*="popup.html"]', { timeout: 15000 });
  const popupFrame = await getPopupFrame(page);
  await popupFrame.waitForSelector('.card', { timeout: 10000 });
  return popupFrame;
}

async function selectPresentationActivityIfNeeded(popupFrame) {
  const hasActivityCards = await popupFrame.evaluate(() => document.querySelectorAll('.activity-card').length > 0);

  if (!hasActivityCards) return;

  const selected = await popupFrame.evaluate(() => {
    const card = document.querySelector('.activity-card[data-activity="presentation"]');
    if (!card) return false;
    card.click();
    return true;
  });

  if (!selected) {
    throw new Error('Presentation activity card was not found on Google Slides activity selection screen.');
  }

  await popupFrame.waitForSelector('#createResourceBtn', { timeout: 10000 });
}

async function waitForPresentationEditorTab(browser, timeoutMs, urlPredicate) {
  const start = Date.now();
  const hostname = new URL(getTestBaseUrl()).hostname;
  const pattern = new RegExp(`${hostname.replace(/\./g, '\\.')}.*\\/presentation\\/[a-f0-9]{24}\\/edit`, 'i');

  while (Date.now() - start < timeoutMs) {
    const pages = await browser.pages();
    const match = pages.find((p) => {
      const url = p.url();
      return pattern.test(url) && (!urlPredicate || urlPredicate(url));
    });

    if (match) return match;
    await new Promise((r) => setTimeout(r, 1000));
  }

  return null;
}

describe('Google Slide -> Presentation Import', () => {
  let browser;
  let page;
  let authCookies = [];

  beforeAll(async () => {
    authCookies = await getAuthCookies();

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

    await new Promise((r) => setTimeout(r, 3000));
    page = await browser.newPage();
    await authenticatePage(page, authCookies, PAGE_LOAD_TIMEOUT);
  }, 120000);

  afterAll(async () => {
    if (browser) await browser.close();
  });

  test('imports slides as a presentation and auto-opens editor with generation params', async () => {
    let popupFrame = await openPopupFromSlides(page);
    await selectPresentationActivityIfNeeded(popupFrame);

    // Ensure auto-generate is ON and set lesson intent to "Review"
    const formState = await popupFrame.evaluate(() => {
      const toggle = document.getElementById('generateQuestionsToggle');
      const reviewPill = document.querySelector('#intentPills .pill[data-intent="review"]');
      if (reviewPill) reviewPill.click();
      const selectedIntent = document.querySelector('#intentPills .pill.selected')?.getAttribute('data-intent') || null;
      return { toggleChecked: !!toggle?.checked, selectedIntent };
    });

    expect(formState.toggleChecked).toBe(true);
    expect(formState.selectedIntent).toBe('review');

    await popupFrame.evaluate(() => {
      const btn = document.getElementById('createResourceBtn');
      if (!btn || btn.disabled) throw new Error('Create resource button is unavailable');
      btn.click();
    });

    // Import completion UI OR error
    const importWait = await waitForConditionInFrame(page, () => {
      const successCta = document.getElementById('presOpenBtn');
      const errorMsg = document.querySelector('.error-message, [data-error]');
      return !!successCta || !!errorMsg;
    }, IMPORT_TIMEOUT);

    popupFrame = importWait.frame || await getPopupFrame(page);

    const importResult = await popupFrame.evaluate(() => ({
      successVisible: !!document.getElementById('presOpenBtn'),
      errorText: document.querySelector('.error-message')?.textContent || null,
      successTitle: document.body.innerText.includes('Presentation created!'),
    }));

    if (importResult.errorText) {
      throw new Error(`Presentation import failed: ${importResult.errorText}`);
    }

    expect(importResult.successVisible).toBe(true);
    expect(importResult.successTitle).toBe(true);

    // The import flow auto-opens an editor tab; verify expected query params for generate ON + review.
    const editorPage = await waitForPresentationEditorTab(browser, 45000, (url) =>
      url.includes('review-ai-q-gen=true') &&
      url.includes('generate-questions=true') &&
      url.includes('source=unified-byoc') &&
      url.includes('lessonType=review')
    );

    if (!editorPage) {
      throw new Error('Auto-opened presentation editor tab was not found with expected query params.');
    }

    const editorUrl = editorPage.url();
    expect(editorUrl).toContain('/presentation/');
    expect(editorUrl).toContain('/edit');
    expect(editorUrl).toContain('lessonType=review');
  }, IMPORT_TIMEOUT + 90000);

  test('shows expected presentation form behavior for toggle and intent pills', async () => {
    const popupFrame = await openPopupFromSlides(page);
    await selectPresentationActivityIfNeeded(popupFrame);

    const initial = await popupFrame.evaluate(() => {
      const toggle = document.getElementById('generateQuestionsToggle');
      const intentSection = document.getElementById('intentSection');
      const selectedIntent = document.querySelector('#intentPills .pill.selected')?.getAttribute('data-intent');
      return {
        toggleChecked: !!toggle?.checked,
        intentHidden: intentSection?.classList.contains('hidden') || false,
        selectedIntent,
      };
    });

    expect(initial.toggleChecked).toBe(true);
    expect(initial.intentHidden).toBe(false);
    expect(initial.selectedIntent).toBe('teach');

    const toggled = await popupFrame.evaluate(() => {
      const toggle = document.getElementById('generateQuestionsToggle');
      const intentSection = document.getElementById('intentSection');
      const practicePill = document.querySelector('#intentPills .pill[data-intent="practice"]');

      // Turn OFF -> section hidden
      toggle.click();
      const hiddenAfterOff = intentSection?.classList.contains('hidden') || false;

      // Turn ON again -> section visible
      toggle.click();
      const hiddenAfterOn = intentSection?.classList.contains('hidden') || false;

      // Select "Practice"
      if (practicePill) practicePill.click();
      const selectedIntent = document.querySelector('#intentPills .pill.selected')?.getAttribute('data-intent');

      return { hiddenAfterOff, hiddenAfterOn, selectedIntent };
    });

    expect(toggled.hiddenAfterOff).toBe(true);
    expect(toggled.hiddenAfterOn).toBe(false);
    expect(toggled.selectedIntent).toBe('practice');
  }, 120000);
});

