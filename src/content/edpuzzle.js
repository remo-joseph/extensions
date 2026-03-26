// Edpuzzle content script - injects button for converting videos to Wayground

import { debugLog, errorLog } from '../shared/debug.js';

debugLog('Edpuzzle content script loaded');

let titleButton = null;
let retryTimeoutId = null; // Track retry timeout to prevent duplicate buttons
let navigationObserver = null; // Track MutationObserver for cleanup
let isInjecting = false; // Injection lock to prevent race conditions

/**
 * Check if we're on an Edpuzzle video/assignment page (not browse/discover)
 */
function isEdpuzzleVideoPage() {
  // Check for Edpuzzle React app container
  if (!document.querySelector('.edp-react-app')) {
    return false;
  }

  const pathname = window.location.pathname;

  // Include video and assignment pages
  if (pathname.includes('/media/') || pathname.includes('/assignments/')) {
    return true;
  }

  // Exclude browse/discover pages
  if (pathname.includes('/discover') || pathname.includes('/browse')) {
    return false;
  }

  return false;
}

/**
 * Create the button to convert Edpuzzle video to Wayground
 */
function createButton() {
  // Prevent concurrent injection attempts
  if (titleButton || isInjecting) return;

  // Check if button already exists in DOM
  if (document.querySelector('#wg-edpuzzle-btn')) return;

  // Check if we're on a video page
  if (!isEdpuzzleVideoPage()) {
    debugLog('[WG Extension] Not on Edpuzzle video page, skipping button injection');
    return;
  }

  // Set injection lock
  isInjecting = true;

  try {
    titleButton = document.createElement('div');
    titleButton.id = 'wg-edpuzzle-btn';
    titleButton.innerHTML = `
      <style>
        #wg-edpuzzle-btn {
          position: fixed;
          top: 20px;
          right: 20px;
          z-index: 10000;
        }
        #wg-edpuzzle-btn .wg-widget-wrapper {
          display: inline-flex;
          height: 32px;
          padding: 0 14px;
          justify-content: center;
          align-items: center;
          flex-shrink: 0;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 90px;
          background: #3B142A;
          cursor: pointer;
          transition: background 0.2s ease;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
        }
        #wg-edpuzzle-btn .wg-widget-wrapper:hover {
          background: #4d1a38;
        }
        #wg-edpuzzle-btn .wg-widget-heading {
          color: #FFFFFF;
          font-size: 12px;
          font-style: normal;
          font-weight: 600;
          line-height: 16px;
          letter-spacing: -0.06px;
          white-space: nowrap;
          margin: 0;
        }
      </style>
      <div class="wg-widget-wrapper">
        <p class="wg-widget-heading">Convert to WG</p>
      </div>
    `;

    titleButton.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        // Track analytics
        chrome.runtime.sendMessage({
          action: 'trackAnalytics',
          event: 'content_button_clicked',
          params: { source: 'edpuzzle' }
        });
      } catch { /* ignore */ }
      openExtensionPopup();
    });

    // Append button to body (fixed position doesn't need specific container)
    document.body.appendChild(titleButton);

    debugLog('[WG Extension] Edpuzzle button injected successfully');
  } catch (err) {
    errorLog('[WG Extension] Error injecting Edpuzzle button:', err);
    titleButton = null;
  } finally {
    // Always release injection lock
    isInjecting = false;
  }
}

/**
 * Open the extension popup (same approach as YouTube integration)
 */
function openExtensionPopup() {
  try {
    // Try to open popup via background script
    chrome.runtime.sendMessage({ action: 'openPopup' });
  } catch (err) {
    // Fallback: open popup.html in new tab
    try {
      const popupUrl = chrome.runtime.getURL('popup.html');
      window.open(popupUrl, '_blank', 'width=420,height=600');
    } catch (e2) {
      errorLog('[WG Extension] Could not open popup:', e2);
    }
  }
}

/**
 * Initialize the content script
 */
function init() {
  // Clear any pending retry timeout when re-initializing
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }

  // Reset injection lock
  isInjecting = false;

  if (!isEdpuzzleVideoPage()) {
    // Clean up if we navigate away from a video page
    if (titleButton) {
      titleButton.remove();
      titleButton = null;
    }
    return;
  }

  // Wait a bit for Edpuzzle to finish loading
  retryTimeoutId = setTimeout(() => {
    retryTimeoutId = null;
    createButton();
  }, 1000);
}

/**
 * Clean up all resources (observers, timers, DOM elements)
 */
function cleanup() {
  // Clear retry timeout
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }

  // Reset injection lock
  isInjecting = false;

  // Disconnect observer
  if (navigationObserver) {
    navigationObserver.disconnect();
    navigationObserver = null;
  }

  // Remove button
  if (titleButton) {
    titleButton.remove();
    titleButton = null;
  }
}

/**
 * Set up navigation observer for SPA changes
 */
function setupNavigationObserver() {
  // Disconnect existing observer if any
  if (navigationObserver) {
    navigationObserver.disconnect();
  }

  let lastUrl = window.location.href;

  navigationObserver = new MutationObserver(() => {
    if (lastUrl !== window.location.href) {
      lastUrl = window.location.href;
      debugLog('[WG Extension] Edpuzzle navigation detected:', lastUrl);
      // Remove existing button since we may have navigated to a different page type
      if (titleButton) {
        titleButton.remove();
        titleButton = null;
      }
      init();
    }
  });

  navigationObserver.observe(document.body, { childList: true, subtree: true });
}

// Initialize on page load
init();
setupNavigationObserver();

// Clean up on page unload to prevent memory leaks
window.addEventListener('beforeunload', cleanup);
