// YouTube content script - injects button next to video title

import { debugLog, errorLog } from '../shared/debug.js';

debugLog('YouTube content script loaded');

let titleButton = null;
let retryTimeoutId = null; // Track retry timeout to prevent duplicate buttons
let navigationObserver = null; // Track MutationObserver for cleanup
let isInjecting = false; // Injection lock to prevent race conditions

/**
 * Find the title container using multiple fallback selectors
 * Ordered by stability (most stable first)
 * 
 * SELECTOR STABILITY NOTES:
 * - STABLE IDs: #above-the-fold, #title (YouTube's main structure)
 * - STABLE elements: h1, ytd-watch-metadata (custom element tag)
 * - STABLE attributes: yt-formatted-string[title] (has video title)
 */
function findTitleContainer() {
  // Priority 1: The exact path we know works (most common)
  const primary = document.querySelector('#above-the-fold #title h1');
  if (primary) return primary;
  
  // Priority 2: Try with ytd-watch-metadata custom element (very stable tag name)
  const viaMetadata = document.querySelector('ytd-watch-metadata #title h1');
  if (viaMetadata) return viaMetadata;
  
  // Priority 3: Just find h1 inside #title (in case #above-the-fold changes)
  const viaTitle = document.querySelector('#title h1');
  if (viaTitle) return viaTitle;
  
  // Priority 4: Find h1 that contains yt-formatted-string with a title attribute
  // This is very stable because it's tied to the actual video title element
  const h1Elements = document.querySelectorAll('h1');
  for (const h1 of h1Elements) {
    const formattedString = h1.querySelector('yt-formatted-string[title]');
    if (formattedString && formattedString.getAttribute('title')) {
      return h1;
    }
  }
  
  // Priority 5: Find h1 inside ytd-watch-metadata (most generic)
  const viaWatchMetadata = document.querySelector('ytd-watch-metadata h1');
  if (viaWatchMetadata) return viaWatchMetadata;
  
  return null;
}

/**
 * Create the button next to the video title
 */
function createTitleButton() {
  // Prevent concurrent injection attempts
  if (titleButton || isInjecting) return;
  
  // Check if button already exists in DOM
  if (document.querySelector('#wg-title-btn')) return;
  
  // Find the title container using fallback chain
  const titleContainer = findTitleContainer();
  if (!titleContainer) {
    // Title not loaded yet, retry (clear previous timeout first)
    if (retryTimeoutId) {
      clearTimeout(retryTimeoutId);
    }
    retryTimeoutId = setTimeout(createTitleButton, 500);
    return;
  }
  
  // Set injection lock
  isInjecting = true;
  
  // Clear retry timeout since we found the container
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }
  
  try {
    // Use Wayground icon from extension assets
    const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');
    
    titleButton = document.createElement('div');
    titleButton.id = 'wg-title-btn';
    titleButton.innerHTML = `
      <style>
        #wg-title-btn {
          display: inline-block !important;
          vertical-align: middle;
          margin-left: 12px;
        }
        #wg-title-btn .wg-widget-wrapper {
          display: inline-flex;
          height: 32px;
          padding: 0 14px;
          justify-content: center;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 90px;
          background: #3B142A;
          cursor: pointer;
          transition: background 0.2s ease;
          vertical-align: middle;
        }
        #wg-title-btn .wg-widget-wrapper:hover {
          background: #4d1a38;
        }
        #wg-title-btn .wg-widget-heading {
          color: #FFFFFF;
          font-size: 12px;
          font-style: normal;
          font-weight: 600;
          line-height: 16px;
          letter-spacing: -0.06px;
          white-space: nowrap;
          margin: 0;
        }
        #wg-title-btn .wg-widget-logo {
          height: 12px;
          width: auto;
        }
      </style>
      <div class="wg-widget-wrapper">
        <img class="wg-widget-logo" src="${logoUrl}" alt="Wayground">
        <p class="wg-widget-heading">Make it interactive</p>
      </div>
    `;
    
    titleButton.addEventListener('click', (e) => {
      e.stopPropagation();
      try {
        const videoId = new URLSearchParams(window.location.search).get('v') || 'unknown';
        chrome.runtime.sendMessage({ action: 'trackAnalytics', event: 'content_button_clicked', params: { source: 'youtube', video_id: videoId } });
      } catch { /* ignore */ }
      openExtensionPopup();
    });
    
    // Insert button inside the h1 element (next to title text)
    titleContainer.appendChild(titleButton);
    
    debugLog('[WG Extension] YouTube button injected successfully');
  } catch (err) {
    errorLog('[WG Extension] Error injecting YouTube button:', err);
    titleButton = null;
  } finally {
    // Always release injection lock
    isInjecting = false;
  }
}

/**
 * Open the extension popup (same approach as ChatGPT integration)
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
 * Check if we're on a YouTube watch page
 */
function isYouTubeWatchPage() {
  return window.location.href.includes('youtube.com/watch');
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
  
  if (!isYouTubeWatchPage()) {
    // Clean up if we navigate away from a watch page
    if (titleButton) {
      titleButton.remove();
      titleButton = null;
    }
    return;
  }
  
  // Wait a bit for YouTube to finish loading the title
  retryTimeoutId = setTimeout(() => {
    retryTimeoutId = null;
    createTitleButton();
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
      // Remove existing button since title will change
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

