// Presentation import from Google Slides
// Orchestrates: create quiz → import slides → poll → update question drafts → return edit URL

import { getWaygroundTab } from '../utils/wayground-tab.js';
import { createWaygroundQuiz, generateObjectId } from './helpers.js';
import { getGoogleSlidesPageIds } from '../google-integration.js';
import { getGoogleAccessTokenWithOAuth } from '../google-oauth.js';
import { getWaygroundBase } from '../../shared/config.js';
import { TIMEOUTS } from '../../shared/constants.js';
import { debugLog, errorLog } from '../../shared/debug.js';
import { trackEvent, categorizeError } from '../../shared/analytics.js';

const IMPORT_POLL_INTERVAL = TIMEOUTS.IMPORT_POLL;      // 5s
const IMPORT_MAX_WAIT = TIMEOUTS.IMPORT_MAX_WAIT;        // 3 min
const EXPORT_TIMEOUT_MS = TIMEOUTS.EXPORT_OPERATION;      // 30s

// =============================================================================
// Main orchestration
// =============================================================================

/**
 * Import a Google Slides presentation into Wayground
 * @param {Object} config
 * @param {string} config.presentationId - Google Slides file ID
 * @param {string} config.userId - Wayground user ID (for Google token)
 * @param {string} config.subject - Selected subject
 * @param {string} config.gradeLevel - Selected grade level
 * @param {boolean} config.generateQuestions - Whether to auto-generate questions
 * @param {string} config.lessonType - Intent: 'teach' | 'review' | 'practice' | 'other'
 * @returns {Promise<{success: boolean, lessonUrl?: string, lessonId?: string, error?: string}>}
 */
export async function importPresentationFromSlides(config) {
  const {
    presentationId,
    userId,
    subject = 'Science',
    gradeLevel = 'Middle School',
    generateQuestions = true,
    lessonType = 'teach'
  } = config;

  const baseUrl = getWaygroundBase();
  const importStartTime = Date.now();

  trackEvent('presentation_import_started', {
    generate_questions: generateQuestions,
    lesson_type: lessonType,
    subject,
    grade_level: gradeLevel
  });

  try {
    // Step 1: Get Google access token
    debugLog('[Presentation] Getting Google access token...');
    const tokenResult = await getGoogleAccessTokenWithOAuth(userId);

    if (!tokenResult.success) {
      throw new Error(tokenResult.error || 'Failed to get Google access token');
    }

    const accessToken = typeof tokenResult.data?.data === 'string'
      ? tokenResult.data.data
      : (tokenResult.data?.data?.accessToken || tokenResult.data?.accessToken);

    if (!accessToken) {
      throw new Error('No Google access token found in response');
    }

    // Step 2: Fetch slide page IDs from Google Slides API
    debugLog('[Presentation] Fetching slide page IDs...');
    const slidesResult = await getGoogleSlidesPageIds(accessToken, presentationId);

    if (!slidesResult.success) {
      throw new Error(slidesResult.error || 'Failed to fetch presentation data from Google');
    }

    const { title: presTitle, pageIds } = slidesResult;

    if (!pageIds || pageIds.length === 0) {
      throw new Error('The presentation has no slides to import');
    }

    debugLog(`[Presentation] Found ${pageIds.length} slides in "${presTitle}"`);

    // Step 3: Get authenticated Wayground tab
    const { tabId, created } = await getWaygroundTab({ needsLoad: true });

    try {
      // Step 4: Create empty presentation quiz
      debugLog('[Presentation] Creating presentation quiz...');
      const { quizId, versionId } = await createWaygroundQuiz({
        title: presTitle,
        subject,
        gradeLevel,
        type: 'presentation'
      }, tabId);

      debugLog(`[Presentation] Quiz created: ${quizId}, version: ${versionId}`);

      // Step 5: Trigger Google Slides import
      debugLog('[Presentation] Starting slides import...');
      await triggerSlidesImport(tabId, quizId, presentationId, accessToken, pageIds);

      // Step 6: Poll until import completes
      debugLog('[Presentation] Polling import status...');
      const importResult = await pollImportStatus(tabId, quizId);

      // Step 7: Build question drafts from import results
      debugLog('[Presentation] Building question drafts...');
      const pageBackgroundMapping = importResult.mapping?.pageBackgroundMapping || [];
      const questionDrafts = buildAllQuestionDrafts(pageBackgroundMapping);

      if (questionDrafts.length === 0) {
        throw new Error('Import completed but no slide images were generated');
      }

      // Step 8: Update question drafts
      debugLog(`[Presentation] Updating ${questionDrafts.length} question drafts...`);
      await updateQuestionDrafts(tabId, versionId, questionDrafts, quizId);

      // Step 9: Build lesson URL
      let lessonUrl = `${baseUrl}/presentation/${quizId}/edit`;
      if (generateQuestions) {
        lessonUrl += `?review-ai-q-gen=true&generate-questions=true&source=unified-byoc&lessonType=${lessonType}`;
      } else {
        lessonUrl += `?source=unified-byoc`;
      }

      debugLog(`[Presentation] Import complete! URL: ${lessonUrl}`);
      trackEvent('presentation_import_completed', {
        slide_count: pageIds.length,
        import_time_ms: Date.now() - importStartTime
      });

      return { success: true, lessonUrl, lessonId: quizId };
    } finally {
      // Clean up temporary tab
      if (created) {
        try { await chrome.tabs.remove(tabId); } catch (e) { /* tab may already be closed */ }
      }
    }
  } catch (error) {
    errorLog('[Presentation] Import failed:', error);
    trackEvent('presentation_import_failed', { error_type: categorizeError(error.message) });
    return { success: false, error: error.message || 'Failed to import presentation' };
  }
}

// =============================================================================
// Step functions (all run in Wayground tab context)
// =============================================================================

/**
 * Trigger the Google Slides import on Wayground backend
 */
async function triggerSlidesImport(tabId, quizId, presentationId, googleOAuthToken, selectedPages) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (lessonId, presId, token, pages, timeoutMs, baseUrl) => {
      try {
        const getCsrfToken = () => {
          const match = document.cookie.match(/x-csrf-token=([^;]+)/);
          return match ? match[1] : null;
        };
        const csrfToken = getCsrfToken();

        const headers = {
          'Content-Type': 'application/json',
          'Accept': 'application/json, text/plain, */*',
          'x-component-type': 'adminv3'
        };
        if (csrfToken) headers['x-csrf-token'] = csrfToken;

        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await fetch(
            `${baseUrl}/_quizserver/main/v2/lesson/${lessonId}/import/GOOGLE_SLIDES`,
            {
              method: 'POST',
              headers,
              credentials: 'include',
              signal: controller.signal,
              body: JSON.stringify({
                presentationId: presId,
                googleOAuthToken: token,
                selectedPages: pages
              })
            }
          );

          clearTimeout(tid);

          if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Import trigger failed: ${response.status} - ${errText}`);
          }

          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(tid);
          if (fetchErr.name === 'AbortError') throw new Error('Import trigger timed out');
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [quizId, presentationId, googleOAuthToken, selectedPages, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });

  const importResult = result[0]?.result;
  if (!importResult?.success) {
    throw new Error(importResult?.error || 'Failed to trigger slides import');
  }

  return importResult.data;
}

/**
 * Poll the import status until COMPLETE or timeout
 */
async function pollImportStatus(tabId, quizId) {
  const startTime = Date.now();

  while (Date.now() - startTime < IMPORT_MAX_WAIT) {
    // Wait before polling (first iteration also waits)
    await new Promise(resolve => setTimeout(resolve, IMPORT_POLL_INTERVAL));

    const result = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (lessonId, timeoutMs, baseUrl) => {
        try {
          const getCsrfToken = () => {
            const match = document.cookie.match(/x-csrf-token=([^;]+)/);
            return match ? match[1] : null;
          };
          const csrfToken = getCsrfToken();

          const headers = {
            'Accept': 'application/json, text/plain, */*',
            'x-component-type': 'adminv3'
          };
          if (csrfToken) headers['x-csrf-token'] = csrfToken;

          const controller = new AbortController();
          const tid = setTimeout(() => controller.abort(), timeoutMs);

          try {
            const response = await fetch(
              `${baseUrl}/_quizserver/main/v2/lesson/${lessonId}/import`,
              {
                method: 'GET',
                headers,
                credentials: 'include',
                signal: controller.signal
              }
            );

            clearTimeout(tid);

            if (!response.ok) {
              const errText = await response.text();
              throw new Error(`Import poll failed: ${response.status} - ${errText}`);
            }

            const data = await response.json();
            return { success: true, data };
          } catch (fetchErr) {
            clearTimeout(tid);
            if (fetchErr.name === 'AbortError') throw new Error('Import poll timed out');
            throw fetchErr;
          }
        } catch (err) {
          return { success: false, error: err.message };
        }
      },
      args: [quizId, EXPORT_TIMEOUT_MS, getWaygroundBase()]
    });

    const pollResult = result[0]?.result;
    if (!pollResult?.success) {
      throw new Error(pollResult?.error || 'Failed to poll import status');
    }

    const importStatus = pollResult.data?.data?.job?.importStatus;
    debugLog(`[Presentation] Poll status: ${importStatus}`);

    if (importStatus === 'COMPLETE') {
      return pollResult.data.data;
    }

    if (importStatus === 'FAILED') {
      throw new Error('Slide import failed on the server. Please try again.');
    }
  }

  throw new Error('Import timed out after 3 minutes. The presentation may be too large.');
}

/**
 * Update question drafts with slide image data
 */
async function updateQuestionDrafts(tabId, versionId, questionDrafts, quizId) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (verIdArg, draftsArg, qIdArg, timeoutMs, baseUrl) => {
      try {
        const getCsrfToken = () => {
          const match = document.cookie.match(/x-csrf-token=([^;]+)/);
          return match ? match[1] : null;
        };
        const csrfToken = getCsrfToken();

        const headers = {
          'Content-Type': 'application/json',
          'Accept': 'application/json, text/plain, */*',
          'x-component-type': 'adminv3'
        };
        if (csrfToken) headers['x-csrf-token'] = csrfToken;

        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await fetch(
            `${baseUrl}/_quizserver/main/v2/version/${verIdArg}/question-drafts`,
            {
              method: 'PUT',
              headers,
              credentials: 'include',
              signal: controller.signal,
              body: JSON.stringify({
                questionDrafts: draftsArg,
                quizId: qIdArg
              })
            }
          );

          clearTimeout(tid);

          if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Question drafts update failed: ${response.status} - ${errText}`);
          }

          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(tid);
          if (fetchErr.name === 'AbortError') throw new Error('Question drafts update timed out');
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [versionId, questionDrafts, quizId, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });

  const updateResult = result[0]?.result;
  if (!updateResult?.success) {
    throw new Error(updateResult?.error || 'Failed to update question drafts');
  }

  return updateResult.data;
}

// =============================================================================
// Question draft construction
// =============================================================================

const SLIDE_THEME = {
  titleFontFamily: 'Quicksand',
  fontFamily: 'Quicksand',
  fontColor: { text: '#5D2057' },
  background: { color: '#FFFFFF', image: '', video: '' },
  shape: { largeShapeColor: '#E9E0F3', smallShapeColor: '#9A4292' }
};

/**
 * Build all question draft objects from the pageBackgroundMapping
 * @param {Array} pageBackgroundMapping - Array of { id, url, source, sourceId }
 * @returns {Array} Array of SLIDEV2 question draft objects
 */
function buildAllQuestionDrafts(pageBackgroundMapping) {
  return pageBackgroundMapping.map((page, index) => {
    return buildSingleQuestionDraft(page.id, page.url, index);
  });
}

/**
 * Build a single SLIDEV2 question draft for one slide
 * @param {string} pageId - Slide page ID (e.g., "p4")
 * @param {string} imageUrl - S3 image URL for the slide background
 * @param {number} index - Slide index (0-based)
 * @returns {Object} Complete question draft object
 */
function buildSingleQuestionDraft(pageId, imageUrl, index) {
  const draftId = generateObjectId();
  const elementId = generateObjectId();
  const queryId = generateObjectId();

  return {
    _id: draftId,
    type: 'SLIDEV2',
    structure: {
      kind: 'SLIDEV2',
      importedPageId: pageId,
      elements: [{
        _id: elementId,
        importedPageId: pageId,
        data: {
          media: {
            type: 'image',
            video: '',
            url: imageUrl,
            isBackground: true,
            meta: { objectFit: 'contain' }
          }
        },
        type: 'MEDIA',
        transform: {
          position: { x: 0, y: 0 },
          size: { width: 1280, height: 720 },
          rotation: 0
        },
        isLocked: true,
        zIndex: 0,
        isBackground: true
      }],
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: '',
        _id: queryId
      },
      options: [],
      explain: {
        math: { latex: [], template: null },
        type: '',
        hasMath: false,
        media: [],
        text: ''
      },
      theme: SLIDE_THEME,
      settings: {
        hasCorrectAnswer: false,
        fibDataType: 'string',
        canSubmitCustomResponse: false,
        doesOptionHaveMultipleTargets: false
      },
      graphs: [],
      hints: [],
      order: 'asc',
      hasMath: false,
      queries: [],
      answer: -1,
      media: {}
    },
    index,
    startedAt: '',
    time: 30000,
    v: 0,
    clones: [],
    cloned: false,
    published: false,
    deleted: false,
    isSuperParent: false,
    metaData: {},
    topics: [],
    standards: [],
    marksUpdated: false,
    state: '',
    metadata: {}
  };
}
