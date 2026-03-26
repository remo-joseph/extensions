// Google Workspace content script - injects Wayground button on Docs, Slides, and Forms

import { debugLog, errorLog } from '../shared/debug.js';

debugLog('Google Workspace content script loaded');

let waygroundButton = null;
let navigationObserver = null; // Track MutationObserver for cleanup
let retryTimeoutId = null; // Track retry timeout for cleanup
let isInjecting = false; // Lock to prevent concurrent injection attempts

/**
 * Detect which Google Workspace app we're on
 */
function isSpecificGoogleFormPage(pathname) {
  // Match real form URLs only, e.g.:
  // /forms/d/<id>/edit
  // /forms/u/0/d/<id>/edit
  // /forms/d/e/<id>/viewform
  return /^\/forms\/(?:u\/\d+\/)?d\/.+/.test(pathname);
}

function detectApp() {
  const hostname = window.location.hostname;
  const pathname = window.location.pathname;
  
  if (hostname === 'docs.google.com') {
    if (pathname.startsWith('/document/')) return 'docs';
    if (pathname.startsWith('/presentation/')) return 'slides';
    if (pathname.startsWith('/spreadsheets/')) return 'sheets';
    if (pathname.startsWith('/forms/') && isSpecificGoogleFormPage(pathname)) {
      if (pathname.includes('/viewform') || pathname.includes('/formResponse')) {
        return 'forms-responder';
      }
      return 'forms-edit';
    }
  }
  
  if (hostname === 'forms.google.com') {
    if (isSpecificGoogleFormPage(pathname)) {
      return 'forms-responder';
    }
    return null;
  }
  
  return null;
}

/**
 * Find the insertion point based on app type
 * Button should appear in the titlebar area, after presence container (like Kami does)
 * 
 * SELECTOR STABILITY NOTES (from DOM analysis):
 * - STABLE IDs: #docs-presence-container, #docs-docos-commentsbutton, #docs-titlebar-share-client-button
 * - STABLE classes: .docs-titlebar-buttons, .onegoogle-material-minibar
 * - SEMI-STABLE: .docs-revisions-appbarbutton-container (can be rebuilt on interaction)
 * - FRAGILE (avoid): Obfuscated classes like .ZyDrYd, .ahS2Le
 * 
 * KEY INSIGHT: Kami extension inserts AFTER #docs-presence-container which is very stable
 * and doesn't get rebuilt when clicking on the document canvas.
 */
function findInsertionPoint(appType) {
  // Google Docs - insert after presence container (like Kami does for stability)
  if (appType === 'docs') {
    // Priority 1: After the presence container (most stable - doesn't rebuild on canvas click)
    // This is how Kami does it and their button never disappears
    const presenceContainer = document.getElementById('docs-presence-container');
    if (presenceContainer?.parentNode) {
      return { container: presenceContainer, insertMethod: 'after' };
    }
    
    // Priority 2: Insert into .docs-titlebar-buttons at a stable position
    // Find the titlebar and insert after presence-related elements
    const titlebarButtons = document.querySelector('.docs-titlebar-buttons');
    if (titlebarButtons) {
      // Look for the first non-presence element to insert before
      const firstButton = titlebarButtons.querySelector('.docs-revisions-appbarbutton-container') ||
                          titlebarButtons.querySelector('[id*="commentsbutton"]') ||
                          titlebarButtons.querySelector('.onegoogle-material-minibar');
      if (firstButton) {
        return { container: firstButton, insertMethod: 'before' };
      }
      // Fallback: just append to titlebar
      return { container: titlebarButtons, insertMethod: 'append' };
    }
    
    // Priority 3: Before the profile/account minibar (stable class)
    const profileMinibar = document.querySelector('.onegoogle-material-minibar');
    if (profileMinibar?.parentNode) {
      return { container: profileMinibar, insertMethod: 'before' };
    }
    
    return null;
  }
  
  // Google Slides - same stable pattern as Docs
  if (appType === 'slides') {
    // Priority 1: After the presence container (most stable)
    const presenceContainer = document.getElementById('docs-presence-container');
    if (presenceContainer?.parentNode) {
      return { container: presenceContainer, insertMethod: 'after' };
    }
    
    // Priority 2: Insert into .docs-titlebar-buttons
    const titlebarButtons = document.querySelector('.docs-titlebar-buttons');
    if (titlebarButtons) {
      const firstButton = titlebarButtons.querySelector('.docs-revisions-appbarbutton-container') ||
                          titlebarButtons.querySelector('.onegoogle-material-minibar');
      if (firstButton) {
        return { container: firstButton, insertMethod: 'before' };
      }
      return { container: titlebarButtons, insertMethod: 'append' };
    }
    
    // Priority 3: Before profile minibar
    const profileMinibar = document.querySelector('.onegoogle-material-minibar');
    if (profileMinibar?.parentNode) {
      return { container: profileMinibar, insertMethod: 'before' };
    }
    
    return null;
  }
  
  // Google Forms (edit mode) - insert to the LEFT of the extensions menu icon
  if (appType === 'forms-edit') {
    // Priority 1: Before the Extensions/Add-ons button (stable data attribute)
    // This is the puzzle piece icon - user wants button to the LEFT of this
    const extensionsButton = document.querySelector('[data-menu-action-id="freebird-extension-menu"]');
    if (extensionsButton?.parentNode) {
      return { container: extensionsButton, insertMethod: 'before' };
    }
    
    // Priority 2: Before the "Published" button or share button area
    const publishButton = document.querySelector('[data-action-id="publish"]') ||
                          document.querySelector('[aria-label*="Publish"]') ||
                          document.querySelector('[aria-label*="Share"]');
    if (publishButton?.parentNode) {
      return { container: publishButton, insertMethod: 'before' };
    }
    
    // Priority 3: Look for the main toolbar/header area
    const toolbar = document.querySelector('[role="toolbar"]') ||
                    document.querySelector('[role="banner"]') ||
                    document.querySelector('header');
    if (toolbar) {
      return { container: toolbar, insertMethod: 'append' };
    }
    
    return null;
  }
  
  // Google Forms (responder/preview mode)
  if (appType === 'forms-responder') {
    // Priority 1: After the main heading (role-based, stable)
    const heading = document.querySelector('[role="heading"][aria-level="1"]');
    if (heading?.parentNode) {
      return { container: heading.parentNode, insertMethod: 'after' };
    }
    
    // Priority 2: After any h1 element in the form
    const h1 = document.querySelector('form h1') || document.querySelector('h1');
    if (h1?.parentNode) {
      return { container: h1.parentNode, insertMethod: 'after' };
    }
    
    // Priority 3: After the form title (look for form element first)
    const form = document.querySelector('form');
    if (form) {
      const firstSection = form.querySelector('div[class]');
      if (firstSection) {
        return { container: firstSection, insertMethod: 'after' };
      }
    }
    
    return null;
  }
  
  return null;
}

/**
 * Get button HTML based on app type
 */
function getButtonTextHTML(appType) {
  if (appType === 'slides') {
    // For slides, "Create " is static, only "questions/flashcards" flips
    return '<span class="wg-btn-static">Create </span><span class="wg-btn-flip">questions</span>';
  }
  return '<span class="wg-btn-text">Import to Wayground</span>';
}

/**
 * Create the Wayground button
 */
function createWaygroundButton(appType) {
  const isSlides = appType === 'slides';
  const isDocs = appType === 'docs';
  const isFormsResponder = appType === 'forms-responder';
  
  // For Slides, create pill button with flipping text
  if (isSlides) {
    return createSlidesButton();
  }
  
  // For Docs, create pill button with "Import to Wayground" text
  if (isDocs) {
    return createDocsButton();
  }
  
  // For Forms edit, create pill button with "Import to Wayground" text
  if (appType === 'forms-edit') {
    return createFormsButton();
  }
  
  // For Forms responder, create pill button
  if (isFormsResponder) {
    return createFormsResponderButton();
  }
  
  // For other apps, create a regular button
  const button = document.createElement('button');
  button.id = 'wg-workspace-btn';
  
  const buttonTextHTML = getButtonTextHTML(appType);
  
  // Get icon URL
  let iconUrl = '';
  try {
    iconUrl = chrome.runtime.getURL('wg-icon.png');
  } catch (e) {
    debugLog('[WG Extension] Could not get icon URL');
  }
  
  const iconHTML = iconUrl 
    ? `<img src="${iconUrl}" alt="W" onerror="this.style.display='none'">` 
    : `<span style="font-weight:bold;">W</span>`;
  
  button.innerHTML = `
    <style>
      #wg-workspace-btn {
        display: inline-flex !important;
        visibility: visible !important;
        opacity: 1 !important;
        align-items: center;
        gap: 6px;
        background: #3B142A !important;
        border: none !important;
        border-radius: 8px;
        padding: 6px 12px;
        margin-left: 8px;
        font-family: 'Google Sans', Roboto, sans-serif;
        font-size: 13px;
        font-weight: 500;
        color: #ffffff !important;
        cursor: pointer;
        transition: background 0.2s ease, transform 0.1s ease;
        vertical-align: middle;
        white-space: nowrap;
        height: 28px;
        box-sizing: border-box;
        position: relative;
        z-index: 100;
        flex-shrink: 0;
      }
      #wg-workspace-btn:hover {
        background: #4d1a38 !important;
      }
      #wg-workspace-btn:active {
        transform: scale(0.98);
      }
      #wg-workspace-btn img {
        width: 16px;
        height: 16px;
        border-radius: 3px;
        flex-shrink: 0;
      }
      /* Forms responder specific styles */
      #wg-workspace-btn.wg-forms-responder {
        margin: 12px auto 0;
        display: flex !important;
      }
    </style>
    ${iconHTML}
    ${buttonTextHTML}
  `;
  
  if (isFormsResponder) {
    button.classList.add('wg-forms-responder');
  }
  
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openExtensionPopup();
  });
  
  return button;
}

/**
 * Create the Slides-specific button (matches Quizizz button styling)
 */
function createSlidesButton() {
  // Create a div wrapper that matches the badges container structure
  const wrapper = document.createElement('div');
  wrapper.id = 'wg-workspace-btn';
  wrapper.className = 'docs-titlebar-badge-container goog-inline-block';
  
  // Use Wayground icon from extension assets
  const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');
  
  wrapper.innerHTML = `
    <style>
      #wg-workspace-btn {
        display: inline-block !important;
        vertical-align: middle;
        margin-right: 12px;
      }
      #wg-workspace-btn .wg-widget-wrapper {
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
      #wg-workspace-btn .wg-widget-wrapper:hover {
        background: #4d1a38;
      }
      #wg-workspace-btn .wg-widget-heading {
        color: #FFFFFF;
        font-size: 12px;
        font-style: normal;
        font-weight: 600;
        line-height: 16px;
        letter-spacing: -0.06px;
        white-space: nowrap;
        margin: 0;
      }
      #wg-workspace-btn .wg-widget-logo {
        height: 12px;
        width: auto;
      }
    </style>
    <div class="wg-widget-wrapper">
      <img class="wg-widget-logo" src="${logoUrl}" alt="Wayground">
      <p class="wg-widget-heading">Create activity</p>
    </div>
  `;
  
  wrapper.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openExtensionPopup();
  });
  
  return wrapper;
}

/**
 * Create the Docs-specific button (same pill style as Slides)
 */
function createDocsButton() {
  // Create a div wrapper that matches the badges container structure
  const wrapper = document.createElement('div');
  wrapper.id = 'wg-workspace-btn';
  wrapper.className = 'docs-titlebar-badge-container goog-inline-block';
  
  // Use Wayground icon from extension assets
  const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');
  
  wrapper.innerHTML = `
    <style>
      #wg-workspace-btn {
        display: inline-block !important;
        vertical-align: middle;
        margin-right: 12px;
      }
      #wg-workspace-btn .wg-widget-wrapper {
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
      #wg-workspace-btn .wg-widget-wrapper:hover {
        background: #4d1a38;
      }
      #wg-workspace-btn .wg-widget-heading {
        color: #FFFFFF;
        font-size: 12px;
        font-style: normal;
        font-weight: 600;
        line-height: 16px;
        letter-spacing: -0.06px;
        white-space: nowrap;
        margin: 0;
      }
      #wg-workspace-btn .wg-widget-logo {
        height: 12px;
        width: auto;
      }
    </style>
    <div class="wg-widget-wrapper">
      <img class="wg-widget-logo" src="${logoUrl}" alt="Wayground">
      <p class="wg-widget-heading">Create activity</p>
    </div>
  `;
  
  wrapper.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openExtensionPopup();
  });
  
  return wrapper;
}

/**
 * Create the Forms-specific button (styled to match Google Forms toolbar)
 * Appears left of the extensions menu icon
 */
function createFormsButton() {
  // Create a div wrapper
  const wrapper = document.createElement('div');
  wrapper.id = 'wg-workspace-btn';
  
  // Use Wayground icon from extension assets
  const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');
  
  wrapper.innerHTML = `
    <style>
      #wg-workspace-btn {
        display: inline-flex !important;
        align-items: center;
        vertical-align: middle;
        margin-right: 8px;
      }
      #wg-workspace-btn .wg-widget-wrapper {
        display: inline-flex;
        height: 36px;
        padding: 0 16px;
        justify-content: center;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
        border: none;
        border-radius: 18px;
        background: #3B142A;
        cursor: pointer;
        transition: background 0.2s ease, box-shadow 0.2s ease;
        vertical-align: middle;
      }
      #wg-workspace-btn .wg-widget-wrapper:hover {
        background: #4d1a38;
        box-shadow: 0 1px 3px rgba(0,0,0,0.2);
      }
      #wg-workspace-btn .wg-widget-heading {
        color: #FFFFFF;
        font-family: 'Google Sans', Roboto, sans-serif;
        font-size: 14px;
        font-style: normal;
        font-weight: 500;
        line-height: 20px;
        white-space: nowrap;
        margin: 0;
      }
      #wg-workspace-btn .wg-widget-logo {
        height: 16px;
        width: auto;
      }
    </style>
    <div class="wg-widget-wrapper">
      <img class="wg-widget-logo" src="${logoUrl}" alt="Wayground">
      <p class="wg-widget-heading">Create activity</p>
    </div>
  `;
  
  wrapper.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openExtensionPopup();
  });
  
  return wrapper;
}

/**
 * Create the Forms Responder button (displayed inline next to title)
 */
function createFormsResponderButton() {
  // Create a div wrapper
  const wrapper = document.createElement('div');
  wrapper.id = 'wg-workspace-btn';
  
  // Use Wayground icon from extension assets
  const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');
  
  wrapper.innerHTML = `
    <style>
      #wg-workspace-btn {
        display: inline-block !important;
        vertical-align: middle;
        margin-left: 16px;
        margin-top: 8px;
      }
      #wg-workspace-btn .wg-widget-wrapper {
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
      #wg-workspace-btn .wg-widget-wrapper:hover {
        background: #4d1a38;
      }
      #wg-workspace-btn .wg-widget-heading {
        color: #FFFFFF;
        font-size: 12px;
        font-style: normal;
        font-weight: 600;
        line-height: 16px;
        letter-spacing: -0.06px;
        white-space: nowrap;
        margin: 0;
      }
      #wg-workspace-btn .wg-widget-logo {
        height: 12px;
        width: auto;
      }
    </style>
    <div class="wg-widget-wrapper">
      <img class="wg-widget-logo" src="${logoUrl}" alt="Wayground">
      <p class="wg-widget-heading">Import to Wayground</p>
    </div>
  `;
  
  wrapper.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    openExtensionPopup();
  });
  
  return wrapper;
}

/**
 * Open the extension popup
 */
function openExtensionPopup() {
  try {
    // Track button click
    const url = window.location.href;
    let docType = 'unknown';
    if (url.includes('docs.google.com/document')) docType = 'document';
    else if (url.includes('docs.google.com/presentation')) docType = 'presentation';
    else if (url.includes('docs.google.com/forms') || url.includes('forms.google.com')) docType = 'form';
    chrome.runtime.sendMessage({ action: 'trackAnalytics', event: 'content_button_clicked', params: { source: 'google_workspace', doc_type: docType } });
  } catch { /* ignore */ }
  try {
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
 * Inject the button into the page
 */
function injectButton() {
  // Don't inject if already exists or currently injecting (prevents race condition)
  if (document.getElementById('wg-workspace-btn') || isInjecting) return;
  
  // Set injection lock
  isInjecting = true;
  
  const appType = detectApp();
  if (!appType) {
    isInjecting = false;
    return;
  }
  
  // Skip sheets for now (not mentioned in requirements)
  if (appType === 'sheets') {
    isInjecting = false;
    return;
  }
  
  const result = findInsertionPoint(appType);
  if (!result) {
    debugLog('[WG Extension] No insertion point found');
    isInjecting = false;
    return;
  }
  
  const { container, insertMethod } = result;
  debugLog(`[WG Extension] Found container:`, container, 'method:', insertMethod);
  
  waygroundButton = createWaygroundButton(appType);
  
  try {
    if (insertMethod === 'before') {
      if (container.parentNode) {
        container.parentNode.insertBefore(waygroundButton, container);
      } else {
        debugLog('[WG Extension] Container has no parent, appending to body');
        document.body.appendChild(waygroundButton);
      }
    } else if (insertMethod === 'after') {
      if (container.parentNode) {
        container.parentNode.insertBefore(waygroundButton, container.nextSibling);
      } else {
        debugLog('[WG Extension] Container has no parent, appending to body');
        document.body.appendChild(waygroundButton);
      }
    } else if (insertMethod === 'prepend') {
      container.insertBefore(waygroundButton, container.firstChild);
    } else {
      container.appendChild(waygroundButton);
    }
    
    debugLog(`[WG Extension] Wayground button injected for ${appType}`);
    
    // Release injection lock after successful injection
    isInjecting = false;
    
    // Verify it's in the DOM
    setTimeout(() => {
      const btn = document.getElementById('wg-workspace-btn');
      if (btn) {
        const rect = btn.getBoundingClientRect();
        debugLog(`[WG Extension] Button position: top=${rect.top}, left=${rect.left}, width=${rect.width}, height=${rect.height}`);
        if (rect.width === 0 || rect.height === 0) {
          debugLog('[WG Extension] Button has zero dimensions - might be hidden');
        }
      } else {
        debugLog('[WG Extension] Button not found in DOM after injection');
      }
    }, 100);
  } catch (err) {
    errorLog('[WG Extension] Error injecting button:', err);
    isInjecting = false; // Release lock on error
  }
}

/**
 * Clean up button and timers
 */
function cleanup() {
  // Clear retry timeout
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }
  
  // Reset injection lock
  isInjecting = false;
  
  // Remove button
  if (waygroundButton) {
    waygroundButton.remove();
    waygroundButton = null;
  }
}

/**
 * Full cleanup including observer (for page unload)
 */
function fullCleanup() {
  cleanup();
  
  // Disconnect observer
  if (navigationObserver) {
    navigationObserver.disconnect();
    navigationObserver = null;
  }
}

/**
 * Initialize the content script
 */
function init() {
  const appType = detectApp();
  if (!appType) {
    debugLog('[WG Extension] Not on a supported Google Workspace page');
    return;
  }
  
  debugLog(`[WG Extension] Detected Google ${appType}`);
  
  // Wait for the page to fully load - Google apps can be slow
  // Try multiple times with increasing delays
  tryInjectButton(0);
}

/**
 * Try to inject button with retries
 */
function tryInjectButton(attempt) {
  const maxAttempts = 10;
  const delay = attempt === 0 ? 1500 : 1000;
  
  // Clear any existing retry timeout
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
  }
  
  retryTimeoutId = setTimeout(() => {
    retryTimeoutId = null;
    
    if (document.getElementById('wg-workspace-btn')) return; // Already injected
    
    const appType = detectApp();
    const result = findInsertionPoint(appType);
    
    if (result) {
      injectButton();
    } else if (attempt < maxAttempts) {
      debugLog(`[WG Extension] Container not found, retry ${attempt + 1}/${maxAttempts}`);
      tryInjectButton(attempt + 1);
    } else {
      debugLog('[WG Extension] Could not find insertion point after max retries');
    }
  }, delay);
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/**
 * Set up navigation observer for SPA changes and DOM rebuilds
 * 
 * OPTIMIZATION: Only watch for URL changes and button removal, with debouncing
 * to prevent flicker when Google rebuilds parts of the UI.
 */
function setupNavigationObserver() {
  // Disconnect existing observer if any
  if (navigationObserver) {
    navigationObserver.disconnect();
  }
  
  let lastUrl = window.location.href;
  let reinjectionScheduled = false;
  
  navigationObserver = new MutationObserver((mutations) => {
    // Check for URL changes (SPA navigation)
    if (lastUrl !== window.location.href) {
      lastUrl = window.location.href;
      cleanup();
      setTimeout(init, 1000);
      return;
    }
    
    // Only check for button removal if we have a button reference
    // and we haven't already scheduled a re-injection
    if (waygroundButton && !reinjectionScheduled) {
      // Use requestAnimationFrame to batch DOM checks and avoid layout thrashing
      requestAnimationFrame(() => {
        if (waygroundButton && !document.contains(waygroundButton)) {
          reinjectionScheduled = true;
          waygroundButton = null;
          // Longer delay to let Google finish its DOM updates
          setTimeout(() => {
            reinjectionScheduled = false;
            injectButton();
          }, 800);
        }
      });
    }
  });

  // Watch only the titlebar area if possible, otherwise fall back to body
  const titlebar = document.querySelector('.docs-titlebar-buttons') || 
                   document.querySelector('.docs-titlebar') ||
                   document.body;
  
  navigationObserver.observe(titlebar, { childList: true, subtree: true });
  
  // Also watch body for URL changes (but with less overhead)
  if (titlebar !== document.body) {
    const urlObserver = new MutationObserver(() => {
      if (lastUrl !== window.location.href) {
        lastUrl = window.location.href;
        cleanup();
        setTimeout(init, 1000);
      }
    });
    urlObserver.observe(document.body, { childList: true, subtree: false });
  }
}

// Set up navigation observer
setupNavigationObserver();

// Clean up on page unload to prevent memory leaks
window.addEventListener('beforeunload', fullCleanup);
