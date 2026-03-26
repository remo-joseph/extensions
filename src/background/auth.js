// Authentication module - consolidated from duplicated functions

import { getWaygroundTab } from './utils/wayground-tab.js';
import { getWaygroundApiUrl } from '../shared/config.js';
import { errorLog } from '../shared/debug.js';

/**
 * Check if user is authenticated with Wayground
 * @returns {Promise<{authenticated: boolean, user?: Object}>}
 */
export async function checkAuthentication() {
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });

  const userApiUrl = `${getWaygroundApiUrl()}/user?subscriptionData=true`;

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (apiUrl) => {
        try {
          const response = await fetch(apiUrl, {
            method: 'GET',
            credentials: 'include',
            headers: { 'Accept': 'application/json' }
          });

          if (response.ok) {
            const data = await response.json();
            if (data?.data?.user) {
              const user = data.data.user;
              return {
                authenticated: true,
                user: {
                  id: user.id || user._id,
                  firstName: user.firstName,
                  lastName: user.lastName,
                  email: user.email,
                  occupation: user.occupation
                }
              };
            }
          }
          return { authenticated: false };
        } catch (error) {
          return { authenticated: false };
        }
      },
      args: [userApiUrl]
    });
    
    return results[0]?.result || { authenticated: false };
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
 * Check authentication and get user info with user ID
 * @returns {Promise<{authenticated: boolean, user?: Object}>}
 */
export async function checkAuthenticationWithUserId() {
  return checkAuthentication();
}


