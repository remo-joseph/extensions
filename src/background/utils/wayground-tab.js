// Wayground tab management utilities

import { getWaygroundDomain } from '../../shared/config.js';
import { debugLog } from '../../shared/debug.js';

/**
 * Check if a URL is on the configured Wayground domain
 * @param {string} url - The URL to check
 * @returns {boolean}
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
 * Find or create a Wayground tab
 * @param {Object} options - Options for tab handling
 * @param {boolean} options.needsLoad - Whether the tab needs to finish loading
 * @param {boolean} options.autoClose - Whether to auto-close created tabs
 * @param {string} options.domain - Optional domain override (defaults to config domain)
 * @returns {Promise<{tabId: number, created: boolean}>}
 */
export async function getWaygroundTab(options = {}) {
  const { needsLoad = true, autoClose = false, domain } = options;

  // Build URL patterns for the target domain (uses config if not overridden)
  const targetDomain = domain || getWaygroundDomain();
  const urlPatterns = [
    `https://${targetDomain}/*`,
    `https://www.${targetDomain}/*`
  ];

  // Query for existing tabs matching the domain
  const tabs = await chrome.tabs.query({ url: urlPatterns });

  if (tabs.length > 0) {
    try {
      const tab = await chrome.tabs.get(tabs[0].id);
      if (isWaygroundUrl(tab.url) && tab.status === 'complete') {
        debugLog('[WG Extension] Using existing Wayground tab:', tabs[0].id);
        return { tabId: tabs[0].id, created: false };
      }
      debugLog('[WG Extension] Existing tab not suitable, creating new tab');
    } catch (e) {
      debugLog('[WG Extension] Could not verify existing tab, creating new tab');
    }
  }

  // Create a new tab - use /admin path since root URL may 404
  const newTab = await chrome.tabs.create({
    url: `https://${targetDomain}/admin`,
    active: false
  });

  if (needsLoad) {
    // Wait for the tab to finish loading
    await waitForTabLoad(newTab.id);
  }

  return { tabId: newTab.id, created: true, autoClose };
}

/**
 * Wait for a tab to finish loading
 * @param {number} tabId - The tab ID to wait for
 * @param {number} timeout - Timeout in milliseconds (default: 10000)
 * @returns {Promise<void>}
 */
export function waitForTabLoad(tabId, timeout = 10000) {
  return new Promise((resolve) => {
    let resolved = false;
    let timeoutId = null;

    const cleanup = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      chrome.tabs.onUpdated.removeListener(listener);
    };

    const checkAndResolve = async () => {
      if (resolved) return;
      try {
        const tab = await chrome.tabs.get(tabId);
        if (tab.status === 'complete' && isWaygroundUrl(tab.url)) {
          resolved = true;
          cleanup();
          // Small delay to ensure page JS has initialized
          setTimeout(resolve, 300);
        }
      } catch (e) {
        // Tab may not exist
      }
    };

    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete') {
        checkAndResolve();
      }
    };

    chrome.tabs.onUpdated.addListener(listener);

    // Check immediately in case tab is already ready
    checkAndResolve();

    // Timeout fallback
    timeoutId = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        cleanup();
        resolve();
      }
    }, timeout);
  });
}


