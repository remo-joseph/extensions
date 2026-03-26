// Main entry point for popup.js - refactored with modular architecture

import { state } from './state.js';
import { renderActivitySelection, renderGenerationForm, renderSignIn, renderError, renderGoogleFormImport } from './ui/renderer.js';
import { STORAGE_KEYS, SELECTION_TTL_MS, CHATGPT_RESPONSE_TTL_MS, ACTIVITY_TYPES } from '../shared/constants.js';
import { getWaygroundDomain } from '../shared/config.js';
import { debugLog, errorLog } from '../shared/debug.js';
import { initFeedbackButton } from './feedback.js';
import { trackEvent, setUserProperties } from '../shared/analytics.js';
import lottie from 'lottie-web';

// Global reference to initial loader animation
let initialLoaderAnimation = null;

// Safety timeout ID - cleared when init completes successfully
let safetyTimeoutId = null;

/**
 * Initialize the initial Lottie loader
 */
function initInitialLoader() {
  const container = document.getElementById('initialLottieContainer');
  if (!container) return;
  
  const animationPath = chrome.runtime.getURL('wg-loader-pink.json');
  
  initialLoaderAnimation = lottie.loadAnimation({
    container: container,
    renderer: 'canvas',
    loop: true,
    autoplay: true,
    path: animationPath
  });
}

/**
 * Destroy the initial Lottie loader
 */
function destroyInitialLoader() {
  if (initialLoaderAnimation) {
    initialLoaderAnimation.stop();
    initialLoaderAnimation.destroy();
    initialLoaderAnimation = null;
  }
}

/**
 * Send height update to parent iframe container
 */
function notifyParentOfHeight() {
  // Only send if we're in an iframe
  if (window.parent !== window) {
    const height = document.body.scrollHeight;
    // Note: Using '*' because popup can be embedded on any site (YouTube, ChatGPT, etc.)
    // Security: The receiver (injectExtensionOverlay) validates event.origin === extension origin
    window.parent.postMessage({ type: 'wg-resize', height }, '*');
  }
}

// Set up ResizeObserver to automatically notify parent when content changes
let resizeObserver = null;
function setupResizeObserver() {
  // Disconnect existing observer before creating new one (prevents accumulation)
  if (resizeObserver) {
    resizeObserver.disconnect();
  }

  resizeObserver = new ResizeObserver(() => {
    notifyParentOfHeight();
  });

  resizeObserver.observe(document.body);
}

// Cleanup ResizeObserver on page unload
function cleanupResizeObserver() {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
}

// Register cleanup on beforeunload
window.addEventListener('beforeunload', cleanupResizeObserver);

// Export for use in other modules
export { notifyParentOfHeight };

/**
 * Helper function to verify tab is on Wayground domain
 */
function isWaygroundTab(url) {
  if (!url) return false;
  try {
    const urlObj = new URL(url);
    const domain = getWaygroundDomain();
    return urlObj.hostname === domain || urlObj.hostname === `www.${domain}`;
  } catch {
    return false;
  }
}

/**
 * Get selected text from page or storage
 */
async function getSelectedTextData(tab, pageType) {
  // Skip executeScript for Google Workspace pages - they block script injection
  // and content extraction uses the Drive API instead
  if (pageType === 'google-workspace' || pageType === 'pdf') {
    return null;
  }

  // Try to get selected text directly from the page
  try {
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const selection = window.getSelection();
        const text = selection.toString().trim();
        if (text && text.split(/\s+/).length >= 50) {
          const firstLine = text.split('\n')[0].trim();
          const excerpt = firstLine.length > 60 ? firstLine.substring(0, 57) + '...' : firstLine;
          return {
            text: text,
            excerpt: excerpt,
            wordCount: text.split(/\s+/).length,
            url: window.location.href
          };
        }
        return null;
      }
    });
    
    if (result[0]?.result) {
      return result[0].result;
    }
  } catch (e) {
    debugLog('Could not check for selection:', e);
  }
  
  // Fallback: check storage
  try {
    const storedData = await chrome.storage.local.get([
      STORAGE_KEYS.SELECTED_TEXT,
      STORAGE_KEYS.SELECTED_EXCERPT,
      STORAGE_KEYS.SELECTED_URL,
      STORAGE_KEYS.SELECTED_TIMESTAMP
    ]);
    
    const timestamp = storedData[STORAGE_KEYS.SELECTED_TIMESTAMP];
    const isValidTimestamp = timestamp && typeof timestamp === 'number' && !isNaN(timestamp);
    
    if (storedData[STORAGE_KEYS.SELECTED_TEXT] && 
        isValidTimestamp &&
        (Date.now() - timestamp) < SELECTION_TTL_MS) {
      const data = {
        text: storedData[STORAGE_KEYS.SELECTED_TEXT],
        excerpt: storedData[STORAGE_KEYS.SELECTED_EXCERPT],
        wordCount: storedData[STORAGE_KEYS.SELECTED_TEXT].split(/\s+/).length,
        url: storedData[STORAGE_KEYS.SELECTED_URL]
      };
      
      // Clear the stored data (fire and forget - don't block on this)
      chrome.storage.local.remove([
        STORAGE_KEYS.SELECTED_TEXT,
        STORAGE_KEYS.SELECTED_EXCERPT,
        STORAGE_KEYS.SELECTED_URL,
        STORAGE_KEYS.SELECTED_TIMESTAMP
      ]).catch(err => errorLog('[WG Extension] Failed to clear selection data:', err));
      
      return data;
    }
  } catch (error) {
    errorLog('[WG Extension] Failed to get selected text from storage:', error);
  }
  
  return null;
}

/**
 * Check for ChatGPT response data in storage
 */
async function getChatGPTResponseData() {
  try {
    const storedData = await chrome.storage.local.get([
      STORAGE_KEYS.CHATGPT_RESPONSE_TEXT,
      STORAGE_KEYS.CHATGPT_RESPONSE_EXCERPT,
      STORAGE_KEYS.CHATGPT_RESPONSE_URL,
      STORAGE_KEYS.CHATGPT_RESPONSE_TIMESTAMP,
      STORAGE_KEYS.CHATGPT_AUTO_ASSESSMENT
    ]);

    const timestamp = storedData[STORAGE_KEYS.CHATGPT_RESPONSE_TIMESTAMP];
    const isValidTimestamp = timestamp && typeof timestamp === 'number' && !isNaN(timestamp);

    // Check if data exists and is within TTL
    if (storedData[STORAGE_KEYS.CHATGPT_RESPONSE_TEXT] &&
        isValidTimestamp &&
        (Date.now() - timestamp) < CHATGPT_RESPONSE_TTL_MS) {

      const data = {
        text: storedData[STORAGE_KEYS.CHATGPT_RESPONSE_TEXT],
        excerpt: storedData[STORAGE_KEYS.CHATGPT_RESPONSE_EXCERPT],
        url: storedData[STORAGE_KEYS.CHATGPT_RESPONSE_URL],
        wordCount: storedData[STORAGE_KEYS.CHATGPT_RESPONSE_TEXT].split(/\s+/).length,
        source: 'chatgpt'
      };

      // Clear the stored data after reading (one-time use, fire and forget)
      chrome.storage.local.remove([
        STORAGE_KEYS.CHATGPT_RESPONSE_TEXT,
        STORAGE_KEYS.CHATGPT_RESPONSE_EXCERPT,
        STORAGE_KEYS.CHATGPT_RESPONSE_URL,
        STORAGE_KEYS.CHATGPT_RESPONSE_TIMESTAMP,
        STORAGE_KEYS.CHATGPT_AUTO_ASSESSMENT
      ]).catch(err => errorLog('[WG Extension] Failed to clear ChatGPT data:', err));

      return data;
    }
  } catch (error) {
    errorLog('[WG Extension] Failed to get ChatGPT response from storage:', error);
  }

  return null;
}

/**
 * Determine page type from URL
 */
function getPageType(url) {
  if (url?.includes('youtube.com/watch')) {
    return 'youtube';
  }
  // Edpuzzle video/assignment pages (not browse/discover)
  if (url?.includes('edpuzzle.com/media') || url?.includes('edpuzzle.com/assignments')) {
    return 'edpuzzle';
  }
  if (url?.includes('docs.google.com/document')) {
    return 'google-workspace';
  }
  if (url?.includes('docs.google.com/presentation')) {
    return 'google-workspace';
  }
  // Google Forms gets its own page type for special handling (direct import)
  if (url?.includes('docs.google.com/forms') || url?.includes('forms.google.com')) {
    return 'google-form';
  }
  if (url?.includes('chat.openai.com') || url?.includes('chatgpt.com')) {
    return 'chatgpt';
  }
  // PDF detection - check URL path extension (strip query params/hash)
  try {
    const pathname = new URL(url).pathname;
    if (pathname.toLowerCase().endsWith('.pdf')) return 'pdf';
  } catch (e) {
    // Invalid URL, skip
  }
  return 'webpage';
}

/**
 * Update header with user info
 */
function updateHeader(user) {
  const userNameEl = document.getElementById('userName');
  const userStatusEl = document.getElementById('userStatus');
  
  const displayName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || 'User';
  
  if (userNameEl) userNameEl.textContent = displayName;
  if (userStatusEl) {
    const statusDot = userStatusEl.querySelector('.user-status');
    if (statusDot) statusDot.style.background = 'hsl(142 76% 50%)';
  }
}

/**
 * Hide header for unauthenticated state
 */
function hideHeader() {
  const headerEl = document.querySelector('.extension-header');
  if (headerEl) headerEl.style.display = 'none';
}

/**
 * Initialize the popup
 */
async function init() {
  const contentEl = document.getElementById('content');

  // Clear safety timeout since init has started
  if (safetyTimeoutId) {
    clearTimeout(safetyTimeoutId);
    safetyTimeoutId = null;
  }

  try {
    // Get current tab
    const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Handle edge case where no active tab exists
    if (!currentTab) {
      destroyInitialLoader();
      hideHeader();
      renderError(contentEl, 'No active tab found. Please open a webpage and try again.');
      return;
    }
    
    state.setCurrentTab(currentTab);

    // Determine page type
    const pageType = getPageType(currentTab.url);
    state.setPageType(pageType);

    // PRIORITY 1: Check for ChatGPT auto-assessment data first
    const chatGPTData = await getChatGPTResponseData();

    // PRIORITY 2: Check for selected text (if no ChatGPT data)
    let selectedTextData = null;
    if (!chatGPTData) {
      selectedTextData = await getSelectedTextData(currentTab, pageType);
      if (selectedTextData) {
        state.setSelectedTextData(selectedTextData);
      }
    }

    // Check authentication
    const authResult = await chrome.runtime.sendMessage({ action: 'checkAuthentication' });

    // Track auth result
    trackEvent('auth_check', {
      result: authResult.authenticated ? 'authenticated' : 'unauthenticated',
      page_type: pageType
    });

    // Destroy the initial loader before rendering any UI
    destroyInitialLoader();

    if (authResult.authenticated) {
      // Store user info
      const user = authResult.user;
      state.setUser(user);

      // Set analytics user properties
      setUserProperties({
        wayground_user_id: user.id,
        user_occupation: user.occupation,
        extension_version: chrome.runtime.getManifest().version
      });

      // Initialize form defaults from saved prefs or user profile
      await state.initializeFormDefaults();

      // Update header
      updateHeader(user);

      // Initialize feedback button
      initFeedbackButton();

      // Handle ChatGPT response data
      if (chatGPTData) {
        // Store ChatGPT data as selected text data
        state.setSelectedTextData({
          text: chatGPTData.text,
          excerpt: chatGPTData.excerpt,
          url: chatGPTData.url,
          wordCount: chatGPTData.wordCount,
          source: 'chatgpt'
        });
      }

      if (pageType === 'google-form') {
        // GOOGLE FORMS AUTO-IMPORT: Skip activity selection and form, go directly to import
        // This imports the form questions as-is without modification
        renderGoogleFormImport(contentEl);
      } else if (chatGPTData || selectedTextData) {
        // Selected text / ChatGPT — show activity selection with excerpt context
        const sourceTitle = chatGPTData ? 'ChatGPT Response' : 'Selected Text';
        const excerpt = chatGPTData ? chatGPTData.excerpt : selectedTextData.excerpt;
        renderActivitySelection(contentEl, 'selection', {
          title: sourceTitle,
          excerpt
        });
      } else {
        // All other page types — show activity selection
        renderActivitySelection(contentEl, pageType);
      }
    } else {
      // Hide header and show sign in
      hideHeader();
      renderSignIn(contentEl);
    }
  } catch (error) {
    errorLog('Error:', error);
    // Destroy loader on error too
    destroyInitialLoader();
    hideHeader();
    renderSignIn(contentEl, error.message);
  }
}

// Initialize when DOM is ready
function onDOMReady() {
  debugLog('[WG Extension] onDOMReady called, readyState:', document.readyState);

  try {
    // Set up close button
    const closeBtn = document.getElementById('closeBtn');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        window.close();
      });
    }

    // Set up resize observer for adaptive height
    setupResizeObserver();

    // Start the initial loader animation
    initInitialLoader();

    // Initialize the app
    init().catch(error => {
      errorLog('[WG Extension] init() failed:', error);
      // Fallback: show error UI if init fails
      const contentEl = document.getElementById('content');
      if (contentEl) {
        destroyInitialLoader();
        hideHeader();
        renderSignIn(contentEl, 'Something went wrong. Please try again.');
      }
    });
  } catch (error) {
    errorLog('[WG Extension] onDOMReady error:', error);
    // Last resort fallback
    const contentEl = document.getElementById('content');
    if (contentEl) {
      contentEl.innerHTML = `
        <div style="padding: 40px; text-align: center;">
          <p style="color: #666; margin-bottom: 16px;">Something went wrong</p>
          <button onclick="location.reload()" style="padding: 8px 16px; cursor: pointer;">Retry</button>
        </div>
      `;
    }
  }
}

// Handle case where DOMContentLoaded already fired (can happen in iframes)
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', onDOMReady);
} else {
  // DOM already loaded, run immediately
  onDOMReady();
}

// Safety net: if nothing renders within 5 seconds, show fallback
safetyTimeoutId = setTimeout(() => {
  const contentEl = document.getElementById('content');
  const initialLoader = document.getElementById('initialLoader');
  // If the initial loader is still there after 5s, something went wrong
  if (contentEl && initialLoader && contentEl.contains(initialLoader)) {
    errorLog('[WG Extension] Init timeout - forcing error state');
    contentEl.innerHTML = `
      <div style="padding: 40px; text-align: center;">
        <p style="color: #666; margin-bottom: 16px;">Loading took too long</p>
        <button onclick="location.reload()" style="padding: 8px 16px; cursor: pointer; border-radius: 6px; border: 1px solid #ddd; background: white;">Retry</button>
      </div>
    `;
  }
}, 5000);

