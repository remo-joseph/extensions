// Google Docs/Slides integration module

import { getWaygroundTab } from './utils/wayground-tab.js';
import { STORAGE_KEYS, GOOGLE_TOKEN_TTL_MS } from '../shared/constants.js';
import { getAuthServerUrl, getWaygroundDomain } from '../shared/config.js';
import { debugLog, errorLog } from '../shared/debug.js';

/**
 * Get the configuration for token fetching (config-driven for dev/prod switching)
 * @returns {{domain: string, authUrl: string}}
 */
function getTokenFetchConfig() {
  return {
    domain: getWaygroundDomain(),
    authUrl: `${getAuthServerUrl()}/auth/google/get-tokens`
  };
}

/**
 * Get Google access token for the user
 * @param {string} userId - The Wayground user ID
 * @returns {Promise<{success: boolean, accessToken?: string, error?: string}>}
 */
export async function getGoogleAccessToken(userId) {
  debugLog('[Token] Getting Google access token for user:', userId);

  // Get environment-aware config
  const config = getTokenFetchConfig();
  debugLog('[Token] Using environment config:', config);

  // Check cache first (valid for 30 minutes)
  const cached = await getCachedGoogleToken();
  if (cached) {
    debugLog('[Token] Using cached token');
    return cached;
  }

  debugLog('[Token] No valid cache, fetching fresh token...');

  // Find existing tab for the appropriate domain
  const urlPatterns = [
    `https://${config.domain}/*`,
    `https://www.${config.domain}/*`
  ];
  const tabs = await chrome.tabs.query({ url: urlPatterns });

  let tabId;
  let created = false;

  if (tabs.length > 0) {
    tabId = tabs[0].id;
    debugLog('[WG Extension] [Token] Found existing wayground tab:', tabId, 'URL:', tabs[0].url);
  } else {
    // Create a background tab to the appropriate domain - use /admin path since root URL may 404
    debugLog('[WG Extension] [Token] Creating wayground tab for Google token fetch');
    const newTab = await chrome.tabs.create({
      url: `https://${config.domain}/admin`,
      active: false
    });
    tabId = newTab.id;
    created = true;
    debugLog('[WG Extension] [Token] Created tab:', tabId);
    
    // Wait for tab to load with proper cleanup to prevent race conditions
    await new Promise(resolve => {
      let resolved = false;
      let timeoutId = null;
      
      const cleanup = () => {
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        chrome.tabs.onUpdated.removeListener(listener);
      };
      
      const listener = (updatedTabId, info) => {
        if (updatedTabId === tabId && info.status === 'complete' && !resolved) {
          resolved = true;
          cleanup();
          debugLog('[WG Extension] [Token] Tab finished loading');
          resolve();
        }
      };
      
      chrome.tabs.onUpdated.addListener(listener);
      
      timeoutId = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          cleanup();
          debugLog('[WG Extension] [Token] Tab load timeout, proceeding anyway');
          resolve();
        }
      }, 10000);
    });
  }
  
  try {
    // Get the actual tab URL before executing script
    let tab = await chrome.tabs.get(tabId);
    debugLog('[WG Extension] [Token] Tab URL before script execution:', tab.url);
    debugLog('[WG Extension] [Token] Tab status:', tab.status);
    
    // If tab is unloaded (discarded), we need to reload it
    if (tab.status === 'unloaded' || tab.discarded) {
      debugLog('[WG Extension] [Token] Tab is unloaded, reloading...');
      await chrome.tabs.reload(tabId);
      
      // Wait for tab to finish loading
      await new Promise(resolve => {
        let resolved = false;
        let timeoutId = null;
        
        const cleanup = () => {
          if (timeoutId) clearTimeout(timeoutId);
          chrome.tabs.onUpdated.removeListener(listener);
        };
        
        const listener = (updatedTabId, info) => {
          if (updatedTabId === tabId && info.status === 'complete' && !resolved) {
            resolved = true;
            cleanup();
            resolve();
          }
        };
        
        chrome.tabs.onUpdated.addListener(listener);
        timeoutId = setTimeout(() => {
          if (!resolved) {
            resolved = true;
            cleanup();
            resolve();
          }
        }, 10000);
      });
      
      // Get updated tab info
      tab = await chrome.tabs.get(tabId);
      debugLog('[WG Extension] [Token] Tab reloaded, new status:', tab.status);
    }
    
    // Verify the tab is on the expected domain
    const isExpectedDomain = tab.url?.includes(config.domain);
    if (!isExpectedDomain) {
      errorLog('[Token] Tab is not on', config.domain, ', actual URL:', tab.url);
      return { 
        success: false, 
        error: `Tab navigated to unexpected URL: ${tab.url}`,
        needsOAuth: true
      };
    }
    
    // Execute in authenticated tab to get Google token
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (uid, authUrl) => {
        try {
          // Get CSRF token from cookie
          const cookies = document.cookie.split(';');
          let csrfToken = null;
          for (const cookie of cookies) {
            const [name, value] = cookie.trim().split('=');
            if (name === 'quizizz_csrf_refresh_token' || name === 'csrf_token') {
              csrfToken = decodeURIComponent(value);
              break;
            }
          }

          const headers = {
            'Accept': 'application/json, text/plain, */*',
            'Content-Type': 'application/json'
          };

          if (csrfToken) {
            headers['x-csrf-token'] = csrfToken;
          }

          const response = await fetch(authUrl, {
            method: 'POST',
            headers: headers,
            credentials: 'include',
            body: JSON.stringify({
              eiClientName: 'drive',
              userId: uid,
              ssoName: 'google'
            })
          });

          if (!response.ok) {
            const errorText = await response.text();
            return { success: false, error: `Token request failed: ${response.status} - ${errorText}` };
          }

          const data = await response.json();
          
          // Check if the API response indicates success and contains a token
          // The response might be 200 OK but contain an error or no token
          const hasToken = data?.data?.accessToken || 
                           data?.accessToken || 
                           (typeof data?.data === 'string' && data.data.length > 0);
          
          // If API explicitly returned success: false, treat as failure
          if (data?.success === false) {
            return { success: false, error: data.error || data.message || 'Token fetch failed' };
          }
          
          // If no token found in response, user likely hasn't connected Google
          if (!hasToken) {
            return { 
              success: false, 
              error: 'No Google access token available. User may not have connected their Google account.',
              needsOAuth: true
            };
          }
          
          return { success: true, data };
        } catch (error) {
          return { success: false, error: error.message };
        }
      },
      args: [userId, config.authUrl]
    });
    
    const tokenResult = results[0]?.result;

    debugLog('[Token] Token fetch result:', { 
      success: tokenResult?.success, 
      hasData: !!tokenResult?.data,
      error: tokenResult?.error,
      needsOAuth: tokenResult?.needsOAuth,
      // Log data structure (without exposing actual token)
      dataKeys: tokenResult?.data ? Object.keys(tokenResult.data) : [],
      hasAccessToken: !!(tokenResult?.data?.accessToken || tokenResult?.data?.data?.accessToken || typeof tokenResult?.data?.data === 'string')
    });

    // Cache successful token result for 30 minutes
    if (tokenResult?.success) {
      debugLog('[Token] Caching successful token result');
      await cacheGoogleToken(tokenResult);
    }

    return tokenResult || { success: false, error: 'Script execution failed' };
  } catch (error) {
    errorLog('Error getting Google token:', error);
    errorLog('Error details:', {
      name: error.name,
      message: error.message,
      stack: error.stack?.split('\n').slice(0, 3).join('\n')
    });
    
    // If it's a permission error, flag for OAuth
    const isPermissionError = error.message?.includes('Cannot access') || 
                              error.message?.includes('permission');
    
    return { 
      success: false, 
      error: error.message,
      needsOAuth: isPermissionError
    };
  } finally {
    if (created) {
      try {
        await chrome.tabs.remove(tabId);
      } catch (e) {
        // Tab may already be closed
      }
    }
  }
}

/**
 * Validate a Google access token
 * @param {string} accessToken - The token to validate
 * @returns {Promise<{valid: boolean, email?: string}>}
 */
export async function validateGoogleToken(accessToken) {
  try {
    const response = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${accessToken}`);
    
    if (response.ok) {
      const data = await response.json();
      return { valid: true, email: data.email };
    }
    
    return { valid: false };
  } catch (error) {
    errorLog('Token validation error:', error);
    return { valid: false };
  }
}

/**
 * Get content from a Google Document
 * @param {string} accessToken - Google access token
 * @param {string} fileId - Google Doc file ID
 * @returns {Promise<{success: boolean, title?: string, content?: string, error?: string}>}
 */
export async function getGoogleDocContent(accessToken, fileId) {
  try {
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=text/plain`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      }
    );
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { 
        success: false, 
        error: errorData.error?.message || `HTTP ${response.status}` 
      };
    }
    
    const content = await response.text();
    
    // Get the document title
    const metaResponse = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?fields=name`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      }
    );
    
    let title = 'Google Document';
    if (metaResponse.ok) {
      const metaData = await metaResponse.json();
      title = metaData.name || title;
    }
    
    return { success: true, title, content };
  } catch (error) {
    errorLog('Error fetching document:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get content from a Google Slides presentation
 * @param {string} accessToken - Google access token
 * @param {string} fileId - Google Slides file ID
 * @returns {Promise<{success: boolean, title?: string, content?: string, error?: string}>}
 */
export async function getGoogleSlidesContent(accessToken, fileId) {
  try {
    const response = await fetch(
      `https://slides.googleapis.com/v1/presentations/${fileId}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      }
    );
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { 
        success: false, 
        error: errorData.error?.message || `HTTP ${response.status}` 
      };
    }
    
    const data = await response.json();
    const title = data.title || 'Google Slides';
    
    // Extract text from all slides
    const textParts = [];
    
    for (const slide of data.slides || []) {
      for (const element of slide.pageElements || []) {
        if (element.shape?.text?.textElements) {
          for (const textEl of element.shape.text.textElements) {
            if (textEl.textRun?.content) {
              const text = textEl.textRun.content.trim();
              if (text) {
                textParts.push(text);
              }
            }
          }
        }
        
        // Also check tables
        if (element.table) {
          for (const row of element.table.tableRows || []) {
            for (const cell of row.tableCells || []) {
              if (cell.text?.textElements) {
                for (const textEl of cell.text.textElements) {
                  if (textEl.textRun?.content) {
                    const text = textEl.textRun.content.trim();
                    if (text) {
                      textParts.push(text);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
    
    const content = textParts.join('\n\n');
    
    return { success: true, title, content };
  } catch (error) {
    errorLog('Error fetching slides:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get content from a Google Form
 * @param {string} accessToken - Google access token
 * @param {string} fileId - Google Form file ID
 * @returns {Promise<{success: boolean, title?: string, content?: string, error?: string}>}
 */
export async function getGoogleFormsContent(accessToken, fileId) {
  try {
    const response = await fetch(
      `https://forms.googleapis.com/v1/forms/${fileId}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      }
    );
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { 
        success: false, 
        error: errorData.error?.message || `HTTP ${response.status}` 
      };
    }
    
    const data = await response.json();
    const title = data.info?.title || data.info?.documentTitle || 'Google Form';
    
    // Extract text content from form structure
    const contentParts = [];
    
    // Add form title and description
    if (data.info?.title) {
      contentParts.push(`Form Title: ${data.info.title}`);
    }
    if (data.info?.description) {
      contentParts.push(`Description: ${data.info.description}`);
    }
    
    // Process each item (question) in the form
    for (const item of data.items || []) {
      const itemParts = [];
      
      // Question title
      if (item.title) {
        itemParts.push(`Question: ${item.title}`);
      }
      
      // Question description/help text
      if (item.description) {
        itemParts.push(`Help text: ${item.description}`);
      }
      
      // Process question-specific content
      if (item.questionItem?.question) {
        const question = item.questionItem.question;
        
        // Multiple choice options
        if (question.choiceQuestion?.options) {
          const options = question.choiceQuestion.options
            .map(opt => opt.value)
            .filter(Boolean);
          if (options.length > 0) {
            itemParts.push(`Options: ${options.join(', ')}`);
          }
        }
        
        // Scale question
        if (question.scaleQuestion) {
          const scale = question.scaleQuestion;
          itemParts.push(`Scale: ${scale.low || 1} to ${scale.high || 5}`);
          if (scale.lowLabel) itemParts.push(`Low label: ${scale.lowLabel}`);
          if (scale.highLabel) itemParts.push(`High label: ${scale.highLabel}`);
        }
        
        // Rating question
        if (question.ratingQuestion) {
          const rating = question.ratingQuestion;
          itemParts.push(`Rating: ${rating.ratingScaleLevel || 5} ${rating.iconType || 'stars'}`);
        }
        
        // Grid/matrix questions
        if (question.rowQuestion?.title) {
          itemParts.push(`Row: ${question.rowQuestion.title}`);
        }
      }
      
      // Question group (for grid questions)
      if (item.questionGroupItem) {
        const grid = item.questionGroupItem.grid;
        if (grid?.columns?.options) {
          const columns = grid.columns.options.map(opt => opt.value).filter(Boolean);
          if (columns.length > 0) {
            itemParts.push(`Columns: ${columns.join(', ')}`);
          }
        }
        // Process rows in the group
        for (const question of item.questionGroupItem.questions || []) {
          if (question.rowQuestion?.title) {
            itemParts.push(`Row: ${question.rowQuestion.title}`);
          }
        }
      }
      
      // Page break / section header
      if (item.pageBreakItem) {
        itemParts.push('--- Section Break ---');
      }
      
      // Text item (informational)
      if (item.textItem) {
        // Text items just have title/description, already captured above
      }
      
      // Image item
      if (item.imageItem?.image?.altText) {
        itemParts.push(`Image: ${item.imageItem.image.altText}`);
      }
      
      // Video item
      if (item.videoItem?.video?.youtubeUri) {
        itemParts.push(`Video: ${item.videoItem.video.youtubeUri}`);
      }
      
      if (itemParts.length > 0) {
        contentParts.push(itemParts.join('\n'));
      }
    }
    
    const content = contentParts.join('\n\n');
    
    debugLog('[Forms] Extracted content length:', content.length);
    
    return { success: true, title, content };
  } catch (error) {
    errorLog('Error fetching form:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Get content from either Google Docs, Slides, or Forms based on docType
 * @param {string} accessToken - Google access token
 * @param {string} fileId - File ID
 * @param {string} docType - 'document', 'presentation', or 'form'
 * @returns {Promise<{success: boolean, title?: string, content?: string, error?: string}>}
 */
export async function getGoogleContent(accessToken, fileId, docType) {
  if (docType === 'presentation') {
    return getGoogleSlidesContent(accessToken, fileId);
  }
  if (docType === 'form') {
    return getGoogleFormsContent(accessToken, fileId);
  }
  return getGoogleDocContent(accessToken, fileId);
}

/**
 * Extract file ID from a Google Docs/Slides URL
 * @param {string} url - The Google URL
 * @returns {string|null} - The file ID or null
 */
export function extractGoogleFileId(url) {
  if (!url) return null;
  
  // Match /d/FILE_ID/ pattern
  const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

/**
 * Determine the document type from URL
 * @param {string} url - The Google URL
 * @returns {string} - 'document', 'presentation', 'form', or 'unknown'
 */
export function getGoogleDocType(url) {
  if (!url) return 'unknown';
  
  if (url.includes('docs.google.com/document')) {
    return 'document';
  }
  if (url.includes('docs.google.com/presentation')) {
    return 'presentation';
  }
  if (url.includes('docs.google.com/forms') || url.includes('forms.google.com')) {
    return 'form';
  }
  return 'unknown';
}

/**
 * Get slide page IDs and title from a Google Slides presentation
 * Used by the Presentation import flow to know which pages to import
 * @param {string} accessToken - Google access token
 * @param {string} presentationId - Google Slides file ID
 * @returns {Promise<{success: boolean, title?: string, pageIds?: string[], error?: string}>}
 */
export async function getGoogleSlidesPageIds(accessToken, presentationId) {
  try {
    const response = await fetch(
      `https://slides.googleapis.com/v1/presentations/${presentationId}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`
        }
      }
    );
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return { 
        success: false, 
        error: errorData.error?.message || `HTTP ${response.status}` 
      };
    }
    
    const data = await response.json();
    const title = data.title || 'Untitled Presentation';
    const pageIds = (data.slides || []).map(slide => slide.objectId);
    
    debugLog(`[Slides] Fetched presentation "${title}" with ${pageIds.length} slides`);
    
    return { success: true, title, pageIds };
  } catch (error) {
    errorLog('Error fetching slide page IDs:', error);
    return { success: false, error: error.message };
  }
}

// =============================================================================
// Token caching helpers
// =============================================================================

async function getCachedGoogleToken() {
  try {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE,
      STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME
    ]);
    
    const token = data[STORAGE_KEYS.GOOGLE_TOKEN_CACHE];
    const cacheTime = data[STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME];
    
    // Check if we have a cached token
    if (!token) {
      debugLog('[Token] No cached token found');
      return null;
    }
    
    // Check if cache time exists
    if (!cacheTime) {
      debugLog('[Token] Cache time missing, invalidating cache');
      return null;
    }
    
    // Check if cache has expired
    const cacheAge = Date.now() - cacheTime;
    if (cacheAge >= GOOGLE_TOKEN_TTL_MS) {
      debugLog('[Token] Cache expired, age:', Math.round(cacheAge / 1000), 'seconds');
      return null;
    }
    
    // Return the cached token result object
    return token;
  } catch (e) {
    errorLog('[Token] Error reading cache:', e.message || e);
    // Return null to trigger fresh token fetch - don't break the flow
    return null;
  }
}

async function cacheGoogleToken(tokenData) {
  try {
    await chrome.storage.local.set({
      [STORAGE_KEYS.GOOGLE_TOKEN_CACHE]: tokenData,
      [STORAGE_KEYS.GOOGLE_TOKEN_CACHE_TIME]: Date.now()
    });
    debugLog('[Token] Token cached successfully');
  } catch (e) {
    // Log but don't throw - caching is an optimization, not critical
    errorLog('[Token] Failed to cache token:', e.message || e);
  }
}

