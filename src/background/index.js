// Main entry point for background service worker
// Refactored modular architecture

// Config is loaded as a global via webpack copy plugin
// The config.js file defines CONFIG as a global variable

import { debugLog, errorLog } from '../shared/debug.js';
import { TIMEOUTS, STORAGE_KEYS, PDF_ORIGINS } from '../shared/constants.js';
import { getWaygroundBase, getWaygroundDomain } from '../shared/config.js';
import { trackEvent } from '../shared/analytics.js';
import { checkAuthentication, checkAuthenticationWithUserId } from './auth.js';
import {
  getGoogleAccessToken,
  validateGoogleToken,
  getGoogleContent,
  extractGoogleFileId,
  getGoogleDocType
} from './google-integration.js';
import {
  getGoogleAccessTokenWithOAuth,
  initiateGoogleOAuth
} from './google-oauth.js';
import {
  generateQuestionsStreaming,
  generateQuestionsFromContentStreaming,
  generateFlashcardsStreaming
} from './generation/streaming.js';
import { exportToWayground, saveToWayground } from './exports/quiz.js';
import { exportAsInteractiveVideo, saveAsInteractiveVideo } from './exports/video.js';
import { exportPassageToWayground, savePassageToWayground } from './exports/passage.js';
import { exportFlashcardsToWayground, saveFlashcardsToWayground } from './exports/flashcards.js';
import { publishQuizById } from './exports/helpers.js';
import { importPresentationFromSlides } from './exports/presentation.js';

// =============================================================================
// Dynamic PDF Content Script Registration
// =============================================================================

const PDF_CONTENT_SCRIPT_ID = 'wg-pdf-content';

/**
 * Register the PDF content script dynamically.
 * Called after user grants optional PDF host permissions.
 */
async function registerPdfContentScript() {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [PDF_CONTENT_SCRIPT_ID] });
    if (existing.length > 0) {
      debugLog('PDF content script already registered');
      return;
    }
    await chrome.scripting.registerContentScripts([{
      id: PDF_CONTENT_SCRIPT_ID,
      matches: PDF_ORIGINS,
      js: ['pdf-content.js'],
      runAt: 'document_idle'
    }]);
    debugLog('PDF content script registered dynamically');
  } catch (error) {
    errorLog('Failed to register PDF content script:', error);
  }
}

/**
 * Unregister the PDF content script (e.g. when permission is revoked).
 */
async function unregisterPdfContentScript() {
  try {
    await chrome.scripting.unregisterContentScripts({ ids: [PDF_CONTENT_SCRIPT_ID] });
    debugLog('PDF content script unregistered');
  } catch {
    // May not be registered — safe to ignore
  }
}

/**
 * Check if PDF host permissions are granted and register/unregister content script accordingly.
 */
async function syncPdfContentScript() {
  try {
    const granted = await chrome.permissions.contains({ origins: PDF_ORIGINS });
    if (granted) {
      await registerPdfContentScript();
    } else {
      await unregisterPdfContentScript();
    }
  } catch (error) {
    errorLog('Error syncing PDF content script:', error);
  }
}

// Listen for permission changes (e.g. user grants via popup or revokes via chrome://extensions)
chrome.permissions.onAdded.addListener((permissions) => {
  if (permissions.origins?.some(o => o.includes('.pdf') || o.includes('.PDF'))) {
    debugLog('PDF permissions added, registering content script');
    registerPdfContentScript();
  }
});

chrome.permissions.onRemoved.addListener((permissions) => {
  if (permissions.origins?.some(o => o.includes('.pdf') || o.includes('.PDF'))) {
    debugLog('PDF permissions removed, unregistering content script');
    unregisterPdfContentScript();
  }
});

// =============================================================================
// Parameter Validation Helper
// =============================================================================

/**
 * Validate required message parameters
 * @param {Object} message - The message object
 * @param {string[]} requiredFields - Array of required field names
 * @returns {string|null} - Error message if validation fails, null if valid
 */
function validateMessageParams(message, requiredFields) {
  for (const field of requiredFields) {
    if (message[field] === undefined || message[field] === null) {
      return `Missing required parameter: ${field}`;
    }
  }
  return null;
}

// =============================================================================
// Sign-In Tab Monitoring
// =============================================================================

// Active sign-in monitor state (only one at a time)
let activeSignInMonitor = null;

/**
 * Check if a URL is on the configured Wayground domain
 */
function isWaygroundUrl(url) {
  if (!url) return false;
  try {
    const hostname = new URL(url).hostname;
    const domain = getWaygroundDomain();
    return hostname === domain || hostname === `www.${domain}`;
  } catch {
    return false;
  }
}

/**
 * Check if a URL is a sign-in/sign-up page (not yet authenticated)
 */
function isAuthPage(url) {
  if (!url) return true;
  try {
    const pathname = new URL(url).pathname;
    return pathname.startsWith('/login') || pathname.startsWith('/signup');
  } catch {
    return true;
  }
}

/**
 * Monitor a sign-in tab and auto-return user when login completes.
 * - Watches for URL change from /login or /signup to any other Wayground page
 * - Confirms authentication via checkAuthentication()
 * - Closes the sign-in tab and re-injects the overlay on the original tab
 */
function monitorSignInTab(signInTabId, originalTabId) {
  // Cancel any existing monitor
  cleanupSignInMonitor();

  let timeoutId = null;
  const monitorStartTime = Date.now();

  const cleanup = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    chrome.tabs.onUpdated.removeListener(onUpdated);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    activeSignInMonitor = null;
  };

  const onRemoved = (tabId) => {
    if (tabId === signInTabId) {
      debugLog('Sign-in tab was closed by user, stopping monitor');
      cleanup();
    }
  };

  const onUpdated = async (tabId, changeInfo, tab) => {
    // Only care about the sign-in tab and URL changes
    if (tabId !== signInTabId || !changeInfo.url) return;

    const newUrl = changeInfo.url;

    // If the URL is still on Wayground but no longer on an auth page, login likely completed
    if (isWaygroundUrl(newUrl) && !isAuthPage(newUrl)) {
      debugLog('Sign-in tab navigated away from auth page:', newUrl);

      // Confirm the user is actually authenticated before acting
      try {
        const authResult = await checkAuthentication();
        if (!authResult.authenticated) {
          debugLog('URL changed but user not yet authenticated, continuing to watch');
          return;
        }

        debugLog('User authenticated after sign-in, returning to original tab');
        trackEvent('sign_in_completed', { time_to_complete_ms: Date.now() - monitorStartTime });
        cleanup();

        // Close the sign-in tab
        try {
          await chrome.tabs.remove(signInTabId);
        } catch (e) {
          // Tab may already be closed
        }

        // Activate the original tab and re-inject the overlay
        try {
          await chrome.tabs.update(originalTabId, { active: true });

          // Remove existing overlay first (so fresh iframe is created with new auth state)
          await chrome.scripting.executeScript({
            target: { tabId: originalTabId },
            func: () => {
              const existing = document.getElementById('wg-extension-overlay');
              if (existing) existing.remove();
            }
          });

          // Inject a fresh overlay (popup will re-check auth on load)
          await chrome.scripting.executeScript({
            target: { tabId: originalTabId },
            func: injectExtensionOverlay,
            args: [chrome.runtime.getURL('popup.html'), chrome.runtime.getURL('wg-icon.png')]
          });
        } catch (e) {
          errorLog('Failed to return to original tab:', e);
          // The sign-in tab is already closed, so the user can still click the extension icon
        }
      } catch (e) {
        errorLog('Auth check failed during sign-in monitor:', e);
        // Don't cleanup — keep watching in case of transient error
      }
    }
  };

  chrome.tabs.onUpdated.addListener(onUpdated);
  chrome.tabs.onRemoved.addListener(onRemoved);

  // Safety timeout — stop watching after 5 minutes
  timeoutId = setTimeout(() => {
    debugLog('Sign-in monitor timed out after 5 minutes');
    trackEvent('sign_in_timeout');
    cleanup();
  }, TIMEOUTS.SIGN_IN_MONITOR);

  activeSignInMonitor = { cleanup, signInTabId };
}

/**
 * Cancel any active sign-in monitor
 */
function cleanupSignInMonitor() {
  if (activeSignInMonitor) {
    debugLog('Cancelling previous sign-in monitor');
    activeSignInMonitor.cleanup();
    activeSignInMonitor = null;
  }
}

// =============================================================================
// Message Handlers
// =============================================================================

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  debugLog('Received message:', message.action);
  
  // Analytics tracking (from content scripts)
  if (message.action === 'trackAnalytics') {
    trackEvent(message.event, message.params || {});
    sendResponse({ success: true });
    return false;
  }

  // Sign-in tab management
  if (message.action === 'openSignInTab') {
    const originalTabId = message.originalTabId;
    const path = message.path || '/login';
    const url = `${getWaygroundBase()}${path}`;
    trackEvent('sign_in_started', { path });

    chrome.tabs.create({ url }).then(tab => {
      debugLog('Created sign-in tab:', tab.id, 'original tab:', originalTabId);
      if (originalTabId) {
        monitorSignInTab(tab.id, originalTabId);
      }
      sendResponse({ success: true, tabId: tab.id });
    }).catch(error => {
      errorLog('Failed to create sign-in tab:', error);
      sendResponse({ success: false, error: error.message });
    });
    return true;
  }
  
  // Authentication
  if (message.action === 'checkAuthentication') {
    checkAuthentication()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ authenticated: false, error: error.message }));
    return true;
  }
  
  if (message.action === 'checkAuthenticationWithUserId') {
    checkAuthenticationWithUserId()
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ authenticated: false, error: error.message }));
    return true;
  }
  
  // Google integration
  if (message.action === 'getGoogleAccessToken') {
    getGoogleAccessToken(message.userId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  // Google token with OAuth fallback (triggers OAuth flow if needed)
  if (message.action === 'getGoogleAccessTokenWithOAuth') {
    getGoogleAccessTokenWithOAuth(message.userId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  // Direct OAuth initiation
  if (message.action === 'initiateGoogleOAuth') {
    initiateGoogleOAuth(message.userId)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  if (message.action === 'validateGoogleToken') {
    const validationError = validateMessageParams(message, ['accessToken']);
    if (validationError) {
      sendResponse({ valid: false, error: validationError });
      return true;
    }
    validateGoogleToken(message.accessToken)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ valid: false, error: error.message }));
    return true;
  }
  
  if (message.action === 'getGoogleDocContent') {
    const validationError = validateMessageParams(message, ['accessToken', 'fileId', 'docType']);
    if (validationError) {
      sendResponse({ success: false, error: validationError });
      return true;
    }
    getGoogleContent(message.accessToken, message.fileId, message.docType)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // Export to Wayground
  if (message.action === 'exportToWayground') {
    const validationError = validateMessageParams(message, ['questions', 'quizTitle']);
    if (validationError) {
      sendResponse({ error: validationError });
      return true;
    }
    const hasVideoInfo = !!message.videoInfo;
    const hasTimestamps = message.questions?.some(q => q.timestamp);
    // Only export as interactive video if activityType is 'video' (not 'assessment')
    const isVideoExport = message.activityType === 'video' && hasVideoInfo && hasTimestamps;
    const isPassageExport = message.activityType === 'passage' && message.contentInfo;
    
    debugLog('Export decision:', {
      hasVideoInfo,
      hasTimestamps,
      isVideoExport,
      isPassageExport,
      questionCount: message.questions?.length
    });
    
    let exportFn;
    if (isPassageExport) {
      exportFn = exportPassageToWayground(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.contentInfo, 
        message.subject, 
        message.gradeLevel,
        message.passageText || null
      );
    } else if (isVideoExport) {
      exportFn = exportAsInteractiveVideo(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.videoInfo, 
        message.subject, 
        message.gradeLevel
      );
    } else {
      exportFn = exportToWayground(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.subject, 
        message.gradeLevel
      );
    }
    
    exportFn
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Export error:', error);
        sendResponse({ error: error.message || 'Failed to export to Wayground' });
      });
    return true;
  }
  
  if (message.action === 'exportFlashcardsToWayground') {
    const validationError = validateMessageParams(message, ['flashcards']);
    if (validationError) {
      sendResponse({ error: validationError });
      return true;
    }
    exportFlashcardsToWayground(
      message.flashcards,
      message.setTitle,
      message.subject,
      message.gradeLevel
    )
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Flashcard export error:', error);
        sendResponse({ error: error.message || 'Failed to export flashcards to Wayground' });
      });
    return true;
  }
  
  // Save to Wayground (no publish - for Edit button)
  if (message.action === 'saveToWayground') {
    const validationError = validateMessageParams(message, ['questions', 'quizTitle']);
    if (validationError) {
      sendResponse({ error: validationError });
      return true;
    }
    const hasVideoInfo = !!message.videoInfo;
    const hasTimestamps = message.questions?.some(q => q.timestamp);
    // Only save as interactive video if activityType is 'video' (not 'assessment')
    const isVideoSave = message.activityType === 'video' && hasVideoInfo && hasTimestamps;
    const isPassageSave = message.activityType === 'passage' && message.contentInfo;
    
    debugLog('Save decision:', {
      hasVideoInfo,
      hasTimestamps,
      isVideoSave,
      isPassageSave,
      questionCount: message.questions?.length
    });
    
    let saveFn;
    if (isPassageSave) {
      saveFn = savePassageToWayground(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.contentInfo, 
        message.subject, 
        message.gradeLevel,
        message.passageText || null
      );
    } else if (isVideoSave) {
      saveFn = saveAsInteractiveVideo(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.videoInfo, 
        message.subject, 
        message.gradeLevel
      );
    } else {
      saveFn = saveToWayground(
        message.questions, 
        message.questionType, 
        message.quizTitle, 
        message.subject, 
        message.gradeLevel
      );
    }
    
    saveFn
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Save error:', error);
        sendResponse({ error: error.message || 'Failed to save to Wayground' });
      });
    return true;
  }
  
  // Save flashcards to Wayground (no publish - for Edit button)
  if (message.action === 'saveFlashcardsToWayground') {
    const validationError = validateMessageParams(message, ['flashcards']);
    if (validationError) {
      sendResponse({ error: validationError });
      return true;
    }
    saveFlashcardsToWayground(
      message.flashcards,
      message.setTitle,
      message.subject,
      message.gradeLevel
    )
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Flashcard save error:', error);
        sendResponse({ error: error.message || 'Failed to save flashcards to Wayground' });
      });
    return true;
  }
  
  // Publish an already-saved quiz by ID
  if (message.action === 'publishQuiz') {
    const validationError = validateMessageParams(message, ['quizId', 'versionId']);
    if (validationError) {
      sendResponse({ error: validationError });
      return true;
    }
    publishQuizById(message.quizId, message.versionId)
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Publish error:', error);
        sendResponse({ error: error.message || 'Failed to publish quiz' });
      });
    return true;
  }

  // Import Google Slides as a Wayground presentation
  if (message.action === 'importPresentation') {
    const validationError = validateMessageParams(message, ['presentationId']);
    if (validationError) {
      sendResponse({ success: false, error: validationError });
      return true;
    }
    importPresentationFromSlides({
      presentationId: message.presentationId,
      userId: message.userId,
      subject: message.subject,
      gradeLevel: message.gradeLevel,
      generateQuestions: message.generateQuestions,
      lessonType: message.lessonType
    })
      .then(result => sendResponse(result))
      .catch(error => {
        errorLog('Presentation import error:', error);
        sendResponse({ success: false, error: error.message || 'Failed to import presentation' });
      });
    return true;
  }

  // Register PDF content script after permission grant (from popup)
  if (message.action === 'registerPdfContentScript') {
    registerPdfContentScript()
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  // Open popup from content script (ChatGPT, selection, etc.)
  if (message.action === 'openPopup') {
    (async () => {
      try {
        // Get the current active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.id) {
          trackEvent('popup_opened', { page_type: getPageTypeFromUrl(tab.url), source: 'content_script' });
          // Inject the overlay on the current tab
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: injectExtensionOverlay,
            args: [chrome.runtime.getURL('popup.html'), chrome.runtime.getURL('wg-icon.png')]
          });
        }
        sendResponse({ success: true });
      } catch (error) {
        errorLog('Failed to open popup:', error);
        sendResponse({ success: false, error: error.message });
      }
    })();
    return true;
  }
  
  // Default handler for unknown actions - prevents sender from hanging
  debugLog('Unknown message action:', message.action);
  sendResponse({ error: `Unknown action: ${message.action}` });
  return false;
});

// =============================================================================
// Streaming Connection Handler
// =============================================================================

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === 'questionStream') {
    debugLog('Streaming connection established');
    
    port.onMessage.addListener(async (message) => {
      if (message.action === 'createQuestionsStreaming') {
        const dokLevels = message.dokLevels || [];
        const questionTypes = message.questionTypes || ['automatic'];
        const activityType = message.activityType || 'assessment';
        const sourceContext = message.sourceContext || 'webpage';

        try {
          if (activityType === 'flashcard') {
            // Flashcards use content-based generation
            await generateFlashcardsStreaming(port, {
              contentInfo: message.contentInfo || message.videoInfo,
              cardCount: message.questionCount || 'Automatic',
              customInstructions: message.customInstructions || '',
              gradeLevel: message.gradeLevel || 'Middle School',
              sourceContext
            });
          } else if (message.videoInfo) {
            // YouTube video generation
            await generateQuestionsStreaming(port, {
              videoInfo: message.videoInfo,
              questionCount: message.questionCount || 'Automatic',
              questionTypes,
              dokLevels,
              customInstructions: message.customInstructions || '',
              gradeLevel: message.gradeLevel || 'Middle School',
              sourceContext
            });
          } else if (message.contentInfo) {
            // Content-based generation (webpage, selected text, Google Docs)
            await generateQuestionsFromContentStreaming(port, {
              contentInfo: message.contentInfo,
              questionCount: message.questionCount || 'Automatic',
              questionTypes,
              dokLevels,
              customInstructions: message.customInstructions || '',
              gradeLevel: message.gradeLevel || 'Middle School',
              activityType,
              sourceContext
            });
          }
        } catch (error) {
          errorLog('Streaming error:', error);
          port.postMessage({
            type: 'error',
            error: error.message || 'Unknown error occurred'
          });
        }
      }
    });

    port.onDisconnect.addListener(() => {
      debugLog('Streaming connection closed');
    });
  }
});

// =============================================================================
// Extension Icon Click Handler - Injects Persistent Overlay
// =============================================================================

// Function to inject the extension overlay (runs in page context)
function injectExtensionOverlay(popupUrl, iconUrl) {
  // Check if overlay already exists
  const existingOverlay = document.getElementById('wg-extension-overlay');
  if (existingOverlay) {
    existingOverlay.style.display = 'flex';
    // Reload the iframe so the popup starts a fresh session every time
    const iframe = document.getElementById('wg-extension-iframe');
    if (iframe) {
      iframe.src = popupUrl;
      iframe.onload = () => iframe.focus();
    }
    return;
  }
  
  // Create overlay container (transparent, no backdrop - extension floats on top)
  const overlay = document.createElement('div');
  overlay.id = 'wg-extension-overlay';
  overlay.style.cssText = `
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2147483647;
    pointer-events: none;
  `;
  
  // Create modal container with close button wrapper
  const modalWrapper = document.createElement('div');
  modalWrapper.id = 'wg-extension-modal-wrapper';
  modalWrapper.style.cssText = `
    position: relative;
    pointer-events: auto;
  `;
  
  // Create close button OUTSIDE the modal (top right corner)
  const closeBtn = document.createElement('button');
  closeBtn.id = 'wg-extension-close';
  closeBtn.title = 'Close (Esc)';
  closeBtn.innerHTML = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"></line>
      <line x1="6" y1="6" x2="18" y2="18"></line>
    </svg>
  `;
  closeBtn.style.cssText = `
    position: absolute;
    top: -8px;
    right: -8px;
    width: 24px;
    height: 24px;
    border: none;
    background: #333;
    border-radius: 50%;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10;
    transition: all 0.15s ease;
    box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    color: white;
  `;
  closeBtn.onmouseover = () => {
    closeBtn.style.background = '#555';
    closeBtn.style.transform = 'scale(1.1)';
  };
  closeBtn.onmouseout = () => {
    closeBtn.style.background = '#333';
    closeBtn.style.transform = 'scale(1)';
  };
  
  const closeOverlay = () => {
    overlay.style.display = 'none';
  };
  
  closeBtn.onclick = closeOverlay;
  
  // Handle Escape key to close
  const handleKeydown = (e) => {
    if (e.key === 'Escape' && overlay.style.display !== 'none') {
      closeOverlay();
    }
  };
  document.addEventListener('keydown', handleKeydown);
  
  // Create modal container
  const modal = document.createElement('div');
  modal.id = 'wg-extension-modal';
  modal.style.cssText = `
    width: 380px;
    background: white;
    border-radius: 12px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25);
    overflow: hidden;
    transition: height 0.2s ease;
  `;

  // Create iframe
  const iframe = document.createElement('iframe');
  iframe.id = 'wg-extension-iframe';
  iframe.src = popupUrl;
  iframe.allow = 'clipboard-write';
  iframe.style.cssText = `
    width: 380px;
    min-height: 200px;
    max-height: 60vh;
    border: none;
    border-radius: 12px;
    display: block;
    transition: height 0.2s ease;
  `;

  modal.appendChild(iframe);
  modalWrapper.appendChild(modal);
  modalWrapper.appendChild(closeBtn);
  overlay.appendChild(modalWrapper);
  document.body.appendChild(overlay);

  // Listen for height updates from the popup iframe
  // Extract extension origin from popupUrl for security validation
  const extensionOrigin = new URL(popupUrl).origin;
  window.addEventListener('message', (event) => {
    // Security: Only accept messages from the extension's origin
    if (event.origin !== extensionOrigin) return;
    
    if (event.data && event.data.type === 'wg-resize') {
      const targetIframe = document.getElementById('wg-extension-iframe');
      if (targetIframe && event.data.height) {
        targetIframe.style.height = `${event.data.height}px`;
      }
    }
  });

  // Focus the iframe for keyboard interactions
  iframe.onload = () => iframe.focus();
}

/**
 * Determine page type from URL for analytics
 */
function getPageTypeFromUrl(url) {
  if (!url) return 'unknown';
  if (url.includes('youtube.com/watch')) return 'youtube';
  if (url.includes('docs.google.com/document')) return 'google_doc';
  if (url.includes('docs.google.com/presentation')) return 'google_slides';
  if (url.includes('docs.google.com/forms') || url.includes('forms.google.com')) return 'google_form';
  if (url.includes('chat.openai.com') || url.includes('chatgpt.com')) return 'chatgpt';
  try {
    if (new URL(url).pathname.toLowerCase().endsWith('.pdf')) return 'pdf';
  } catch { /* ignore */ }
  return 'webpage';
}

// Handle extension icon click
chrome.action.onClicked.addListener(async (tab) => {
  debugLog('Extension icon clicked on tab:', tab.id);
  trackEvent('popup_opened', { page_type: getPageTypeFromUrl(tab.url), source: 'icon_click' });

  // Don't inject on chrome:// pages or other restricted URLs
  if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url.startsWith('about:')) {
    debugLog('Cannot inject on this page, opening in new tab');
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
    return;
  }

  try {
    // Inject the overlay script
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectExtensionOverlay,
      args: [chrome.runtime.getURL('popup.html'), chrome.runtime.getURL('wg-icon.png')]
    });
  } catch (error) {
    errorLog('Failed to inject overlay:', error);
    // Fallback: open in new tab
    chrome.tabs.create({ url: chrome.runtime.getURL('popup.html') });
  }
});

// =============================================================================
// First-Install Onboarding
// =============================================================================

chrome.runtime.onInstalled.addListener(async (details) => {
  const version = chrome.runtime.getManifest().version;
  if (details.reason === 'install') {
    trackEvent('extension_installed', { extension_version: version });
  } else if (details.reason === 'update') {
    trackEvent('extension_updated', { extension_version: version, previous_version: details.previousVersion });
  }

  // Sync PDF content script registration based on current permission state
  // (handles both fresh installs and updates where permission was previously granted)
  await syncPdfContentScript();

  if (details.reason !== 'install') return;

  try {
    const data = await chrome.storage.local.get([STORAGE_KEYS.ONBOARDING_COMPLETE]);
    if (data[STORAGE_KEYS.ONBOARDING_COMPLETE]) return;

    const welcomeUrl = chrome.runtime.getURL('welcome.html');
    await chrome.tabs.create({ url: welcomeUrl, active: true });

    await chrome.storage.local.set({ [STORAGE_KEYS.ONBOARDING_COMPLETE]: true });
    debugLog('First-install welcome tab opened');
  } catch (error) {
    errorLog('Failed to open welcome tab:', error);
  }
});

debugLog('Background service worker initialized');

// Global error handlers for unhandled exceptions
self.addEventListener('error', (event) => {
  trackEvent('extension_error', {
    error_message: (event.message || 'unknown').substring(0, 100),
    error_type: 'uncaught'
  });
});

self.addEventListener('unhandledrejection', (event) => {
  trackEvent('extension_error', {
    error_message: (event.reason?.message || 'unhandled_promise_rejection').substring(0, 100),
    error_type: 'promise_rejection'
  });
});

