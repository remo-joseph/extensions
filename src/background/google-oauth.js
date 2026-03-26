// Google OAuth fallback flow handler
// Initiates OAuth when Google Drive tokens don't exist

import { STORAGE_KEYS, TIMEOUTS } from '../shared/constants.js';
import { getOAuthUrl, getWaygroundDomain } from '../shared/config.js';
import { debugLog, errorLog } from '../shared/debug.js';
import { trackEvent } from '../shared/analytics.js';

/**
 * Get the OAuth URL from config
 * @returns {string} OAuth URL
 */
export function getGoogleOAuthUrl() {
  const url = getOAuthUrl();
  debugLog('[WG Extension] [OAuth] OAuth URL:', url);
  return url;
}

/**
 * Check if an error indicates OAuth is needed
 * @param {string|Error|Object} error - The error to check
 * @returns {boolean} True if OAuth flow should be triggered
 */
export function isOAuthNeededError(error) {
  // Check for explicit needsOAuth flag
  if (error?.needsOAuth === true) {
    return true;
  }
  
  const msg = error?.message || error?.error || (typeof error === 'string' ? error : '');
  return msg.includes('invalid or expired') ||
         msg.includes('Failed to get Google access token') ||
         msg.includes('No Google access token') ||
         msg.includes('Token request failed') ||
         msg.includes('User may not have connected');
}

/**
 * Clear Google token cache to force fresh fetch
 */
async function clearGoogleTokenCache() {
  try {
    // Log what's in cache before clearing
    const currentCache = await chrome.storage.local.get([
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE,
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME
    ]);
    debugLog('[WG Extension] [OAuth] Clearing cache. Current cache:', {
      hasToken: !!currentCache[STORAGE_KEYS.GOOGLE_TOKEN_CACHE],
      cacheTime: currentCache[STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME],
      cacheAge: currentCache[STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME]
        ? `${Math.round((Date.now() - currentCache[STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME]) / 1000)}s ago`
        : 'N/A'
    });

    await chrome.storage.local.remove([
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE,
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME
    ]);
    debugLog('[WG Extension] [OAuth] Cache cleared successfully');
  } catch (e) {
    errorLog('[WG Extension] [OAuth] Failed to clear cache:', e);
  }
}

/**
 * Inject postMessage listener into the OAuth tab.
 * Listens for auth success from the page. Matches either:
 *   - { type: 'google_drive_auth_response', success: true } (original spec)
 *   - { success: true, message: 'ok', data: { tokens: {...} } } (actual page format)
 * @param {number} tabId - The tab to inject into
 */
async function injectOAuthListener(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        if (window.__wgOAuthListenerActive) return;
        window.__wgOAuthListenerActive = true;

        const messageHandler = (event) => {
          const d = event.data;
          if (!d || typeof d !== 'object') return;

          // Match either format:
          // 1. { type: 'google_drive_auth_response', success: true }
          // 2. { success: true, message: 'ok', data: { tokens: ... } }
          const isAuthResponse =
            (d.type === 'google_drive_auth_response' && d.success) ||
            (d.success === true && d.message === 'ok' && d.data?.tokens);

          if (isAuthResponse) {
            console.log('[WG Extension] [OAuth] Auth success message received from page');
            window.removeEventListener('message', messageHandler);
            window.__wgOAuthListenerActive = false;
            chrome.runtime.sendMessage({ action: 'oauthComplete', success: true });
          }
        };

        window.addEventListener('message', messageHandler);
        console.log('[WG Extension] [OAuth] Listening for OAuth success postMessage...');
      }
    });
    debugLog('[WG Extension] [OAuth] Injected postMessage listener into tab', tabId);
  } catch (e) {
    // Tab may have navigated to a different origin (e.g. accounts.google.com) — ignore
    debugLog('[WG Extension] [OAuth] Could not inject listener:', e.message);
  }
}

/**
 * Initiate Google OAuth and wait for completion
 * Opens the OAuth authorization page and waits for the user to complete the flow.
 * The OAuth page posts { type: 'google_drive_auth_response', success: true } when done.
 * After detecting success, the caller fetches the token via the existing get-tokens API.
 *
 * @param {string} userId - The user's Wayground ID (not currently used, but kept for future)
 * @param {Object} options - Options for OAuth flow
 * @param {number} options.timeout - Timeout in milliseconds (default: 120000)
 * @returns {Promise<{success: boolean, cancelled?: boolean, error?: string}>}
 */
export async function initiateGoogleOAuth(userId, options = {}) {
  const { timeout = TIMEOUTS.OAUTH_FLOW } = options;

  debugLog('[WG Extension] [OAuth] ========== STARTING OAUTH FLOW ==========');
  debugLog('[WG Extension] [OAuth] User ID:', userId);
  debugLog('[WG Extension] [OAuth] Timeout:', timeout, 'ms');

  const oauthStartTime = Date.now();
  trackEvent('google_oauth_started');

  const oauthUrl = getGoogleOAuthUrl();
  debugLog('[WG Extension] [OAuth] Opening OAuth URL:', oauthUrl);

  // Extract the OAuth domain for re-injection checks
  let oauthDomain;
  try {
    oauthDomain = new URL(oauthUrl).hostname;
  } catch {
    oauthDomain = getWaygroundDomain();
  }

  // Create OAuth tab (active so user can see it)
  const oauthTab = await chrome.tabs.create({
    url: oauthUrl,
    active: true
  });

  debugLog('[WG Extension] [OAuth] Created OAuth tab:', {
    tabId: oauthTab.id,
    url: oauthTab.url,
    status: oauthTab.status
  });

  return new Promise((resolve) => {
    let resolved = false;
    let timeoutId = null;

    const cleanup = () => {
      if (resolved) return;
      resolved = true;

      chrome.tabs.onRemoved.removeListener(tabRemoveListener);
      chrome.tabs.onUpdated.removeListener(tabUpdateListener);
      chrome.runtime.onMessage.removeListener(messageListener);

      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    // Listen for tab being closed (user cancelled or completed externally)
    const tabRemoveListener = async (tabId) => {
      if (tabId !== oauthTab.id || resolved) return;

      debugLog('[WG Extension] [OAuth] OAuth tab closed by user, checking if auth succeeded...');

      // Small delay to allow any final messages to be processed
      await new Promise(r => setTimeout(r, 500));

      if (resolved) {
        debugLog('[WG Extension] [OAuth] Already resolved during delay, skipping');
        return;
      }

      // Tab closed - check if OAuth actually succeeded by fetching token
      debugLog('[WG Extension] [OAuth] Clearing cache and checking for new token...');
      await clearGoogleTokenCache();

      const { getGoogleAccessToken } = await import('./google-integration.js');
      const tokenResult = await getGoogleAccessToken(userId);

      debugLog('[WG Extension] [OAuth] Token fetch result after tab close:', {
        success: tokenResult?.success,
        hasData: !!tokenResult?.data,
        error: tokenResult?.error
      });

      if (tokenResult?.success) {
        debugLog('[WG Extension] [OAuth] ✓ OAuth succeeded (detected after tab close)');
        cleanup();
        resolve({ success: true });
      } else {
        debugLog('[WG Extension] [OAuth] ✗ OAuth was cancelled or failed');
        trackEvent('google_oauth_cancelled');
        cleanup();
        resolve({ success: false, cancelled: true, error: 'Google authorization was cancelled' });
      }
    };

    // Re-inject postMessage listener when tab navigates back to OAuth domain
    // (Google auth redirects destroy the injected script)
    const tabUpdateListener = async (tabId, changeInfo, tab) => {
      if (tabId !== oauthTab.id || resolved) return;
      if (changeInfo.status !== 'complete') return;

      // Only inject on the OAuth domain, not on accounts.google.com etc.
      if (!tab.url?.includes(oauthDomain)) return;

      debugLog('[WG Extension] [OAuth] Tab loaded on OAuth domain, injecting listener...');
      await injectOAuthListener(tabId);
    };

    // Listen for success message from injected script
    const messageListener = async (message, sender) => {
      if (message.action !== 'oauthComplete' || sender.tab?.id !== oauthTab.id || resolved) return;

      debugLog('[WG Extension] [OAuth] ✓ Received oauthComplete from injected script');

      cleanup();

      // Close the OAuth tab
      try {
        await chrome.tabs.remove(oauthTab.id);
        debugLog('[WG Extension] [OAuth] Tab closed');
      } catch (e) {
        debugLog('[WG Extension] [OAuth] Tab already closed or error:', e.message);
      }

      // Clear cache to ensure fresh token fetch by the caller
      await clearGoogleTokenCache();

      debugLog('[WG Extension] [OAuth] ========== OAUTH FLOW COMPLETE (SUCCESS) ==========');
      trackEvent('google_oauth_completed', { time_to_complete_ms: Date.now() - oauthStartTime });
      resolve({ success: true });
    };

    chrome.tabs.onRemoved.addListener(tabRemoveListener);
    chrome.tabs.onUpdated.addListener(tabUpdateListener);
    chrome.runtime.onMessage.addListener(messageListener);

    // Timeout
    timeoutId = setTimeout(() => {
      if (!resolved) {
        debugLog('[WG Extension] [OAuth] OAuth timeout');
        trackEvent('google_oauth_cancelled', { reason: 'timeout' });
        cleanup();

        resolve({
          success: false,
          error: 'Google authorization timed out. Please complete authorization in the other tab and try again.'
        });
      }
    }, timeout);
  });
}

/**
 * Extract access token from token result
 * @param {Object} tokenResult - The token result from getGoogleAccessToken
 * @returns {string|null} The access token or null
 */
function extractAccessToken(tokenResult) {
  if (!tokenResult?.success || !tokenResult?.data) return null;

  // Handle various response formats
  if (typeof tokenResult.data?.data === 'string') {
    return tokenResult.data.data;
  }
  return tokenResult.data?.data?.accessToken ||
         tokenResult.data?.accessToken ||
         null;
}

/**
 * Validate a Google access token against Google's API
 * @param {string} accessToken - The token to validate
 * @returns {Promise<boolean>} True if token is valid
 */
async function validateTokenWithGoogle(accessToken) {
  if (!accessToken) {
    debugLog('[WG Extension] [OAuth] Token validation: No token provided');
    return false;
  }

  debugLog('[WG Extension] [OAuth] Validating token with Google API...');
  debugLog('[WG Extension] [OAuth] Token preview:', accessToken.substring(0, 20) + '...');

  try {
    const response = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${accessToken}`
    );

    debugLog('[WG Extension] [OAuth] Token validation response:', {
      status: response.status,
      ok: response.ok
    });

    if (response.ok) {
      const data = await response.json();
      debugLog('[WG Extension] [OAuth] Token info:', {
        email: data.email,
        expires_in: data.expires_in,
        scope: data.scope?.substring(0, 50) + '...'
      });
    } else {
      const errorText = await response.text();
      debugLog('[WG Extension] [OAuth] Token validation failed:', errorText);
    }

    return response.ok;
  } catch (error) {
    errorLog('[WG Extension] [OAuth] Token validation error:', error);
    return false;
  }
}

/**
 * Get Google access token with OAuth fallback
 * First tries to get existing token, validates it, and if invalid/missing,
 * initiates OAuth flow and retries.
 *
 * @param {string} userId - The user's Wayground ID
 * @returns {Promise<{success: boolean, data?: Object, error?: string}>}
 */
export async function getGoogleAccessTokenWithOAuth(userId) {
  debugLog('[WG Extension] [OAuth] ========================================');
  debugLog('[WG Extension] [OAuth] getGoogleAccessTokenWithOAuth called');
  debugLog('[WG Extension] [OAuth] User ID:', userId);
  debugLog('[WG Extension] [OAuth] ========================================');

  // Import dynamically to avoid circular dependency
  const { getGoogleAccessToken } = await import('./google-integration.js');

  // First try to get existing token
  debugLog('[WG Extension] [OAuth] Step 1: Fetching existing token from Wayground...');
  const tokenResult = await getGoogleAccessToken(userId);

  debugLog('[WG Extension] [OAuth] Token fetch result:', {
    success: tokenResult?.success,
    hasData: !!tokenResult?.data,
    error: tokenResult?.error,
    needsOAuth: tokenResult?.needsOAuth,
    dataKeys: tokenResult?.data ? Object.keys(tokenResult.data) : []
  });

  // Track whether token validation failed (forces OAuth even if tokenResult.success is true)
  let tokenValidationFailed = false;

  // If token fetch succeeded, validate it
  if (tokenResult?.success) {
    const accessToken = extractAccessToken(tokenResult);
    debugLog('[WG Extension] [OAuth] Extracted access token:', accessToken ? 'Yes (length: ' + accessToken.length + ')' : 'No');

    if (accessToken) {
      debugLog('[WG Extension] [OAuth] Step 2: Validating token with Google...');
      const isValid = await validateTokenWithGoogle(accessToken);

      if (isValid) {
        debugLog('[WG Extension] [OAuth] ✓ Token is VALID - returning without OAuth');
        trackEvent('google_token_acquired', { method: 'primary' });
        return tokenResult;
      }

      debugLog('[WG Extension] [OAuth] ✗ Token is INVALID/EXPIRED - will trigger OAuth');
      // Token is invalid - clear cache and force OAuth
      await clearGoogleTokenCache();
      tokenValidationFailed = true;
    } else {
      debugLog('[WG Extension] [OAuth] ✗ No access token extracted from response');
      tokenValidationFailed = true;
    }
  }

  // Check if this error indicates OAuth is needed
  // needsOAuth is true if: token fetch failed, explicit needsOAuth flag, token validation failed, or known error patterns
  const needsOAuth = !tokenResult?.success ||
                     tokenValidationFailed ||
                     tokenResult?.needsOAuth === true ||
                     isOAuthNeededError(tokenResult?.error || tokenResult) ||
                     isOAuthNeededError(tokenResult);

  debugLog('[WG Extension] [OAuth] Needs OAuth:', needsOAuth);
  debugLog('[WG Extension] [OAuth] Reason:', {
    tokenFetchFailed: !tokenResult?.success,
    explicitNeedsOAuth: tokenResult?.needsOAuth === true,
    errorIndicatesOAuth: isOAuthNeededError(tokenResult?.error || tokenResult)
  });

  if (needsOAuth) {
    // Either token fetch failed OR token was invalid - trigger OAuth
    debugLog('[WG Extension] [OAuth] Step 3: Initiating OAuth flow...');

    // Clear cache before OAuth
    await clearGoogleTokenCache();

    // Initiate OAuth
    const oauthResult = await initiateGoogleOAuth(userId);

    debugLog('[WG Extension] [OAuth] OAuth result:', {
      success: oauthResult.success,
      cancelled: oauthResult.cancelled,
      error: oauthResult.error
    });

    if (oauthResult.success) {
      debugLog('[WG Extension] [OAuth] Step 4: OAuth completed, retrying token fetch...');

      // Clear cache and retry
      await clearGoogleTokenCache();

      // Retry token fetch
      debugLog('[WG Extension] [OAuth] Fetching new token from Wayground...');
      const retryResult = await getGoogleAccessToken(userId);

      debugLog('[WG Extension] [OAuth] Retry token result:', {
        success: retryResult?.success,
        hasData: !!retryResult?.data,
        error: retryResult?.error
      });

      if (retryResult?.success) {
        const retryToken = extractAccessToken(retryResult);
        debugLog('[WG Extension] [OAuth] Retry extracted token:', retryToken ? 'Yes' : 'No');

        if (retryToken) {
          // Validate the new token too
          debugLog('[WG Extension] [OAuth] Step 5: Validating new token...');
          const isValid = await validateTokenWithGoogle(retryToken);

          if (isValid) {
            debugLog('[WG Extension] [OAuth] ✓ SUCCESS! Got valid Google token after OAuth');
            trackEvent('google_token_acquired', { method: 'oauth' });
            return retryResult;
          }
          debugLog('[WG Extension] [OAuth] ✗ Token STILL invalid after OAuth');
        }
      }

      // OAuth succeeded but token still not available/valid
      debugLog('[WG Extension] [OAuth] ✗ OAuth succeeded but token not available');
      return {
        success: false,
        error: 'Authorization completed but token is not available. Please try again.'
      };
    }

    // OAuth was cancelled or failed
    debugLog('[WG Extension] [OAuth] ✗ OAuth was cancelled or failed');
    return {
      success: false,
      error: oauthResult.error || 'Google authorization failed'
    };
  }

  // Some other error (not OAuth-related)
  debugLog('[WG Extension] [OAuth] Returning original error (not OAuth-related)');
  return tokenResult;
}
