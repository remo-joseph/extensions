// Google Analytics 4 integration via Measurement Protocol
// MV3-compatible: uses fetch() instead of gtag.js (no remote code execution)
// All functions are fire-and-forget — analytics never throws or blocks UI

import { getGAMeasurementId, getGAApiSecret } from './config.js';
import { STORAGE_KEYS } from './constants.js';
import { debugLog, errorLog, DEBUG } from './debug.js';

const GA4_ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const GA4_DEBUG_ENDPOINT = 'https://www.google-analytics.com/debug/mp/collect';
const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

let missingConfigWarned = false;

/**
 * Check if analytics is configured and enabled
 * @returns {boolean}
 */
export function isAnalyticsEnabled() {
  const id = getGAMeasurementId();
  const secret = getGAApiSecret();
  const enabled = !!(id && secret);
  if (!enabled && !missingConfigWarned) {
    debugLog('[Analytics] GA4 not configured — analytics disabled');
    missingConfigWarned = true;
  }
  return enabled;
}

/**
 * Get or create persistent client ID (survives browser restarts)
 * @returns {Promise<string>}
 */
async function getOrCreateClientId() {
  try {
    const data = await chrome.storage.local.get([STORAGE_KEYS.ANALYTICS_CLIENT_ID]);
    if (data[STORAGE_KEYS.ANALYTICS_CLIENT_ID]) {
      return data[STORAGE_KEYS.ANALYTICS_CLIENT_ID];
    }
    // Generate UUID v4
    const clientId = crypto.randomUUID();
    await chrome.storage.local.set({ [STORAGE_KEYS.ANALYTICS_CLIENT_ID]: clientId });
    debugLog('[Analytics] New client_id:', clientId);
    return clientId;
  } catch (error) {
    errorLog('[Analytics] client_id error:', error);
    return crypto.randomUUID(); // non-persisted fallback
  }
}

/**
 * Get or create session ID (expires after 30min inactivity or browser restart)
 * @returns {Promise<string>}
 */
async function getOrCreateSessionId() {
  try {
    const data = await chrome.storage.session.get([STORAGE_KEYS.ANALYTICS_SESSION_DATA]);
    const session = data[STORAGE_KEYS.ANALYTICS_SESSION_DATA];

    if (session?.sessionId && session?.timestamp) {
      const age = Date.now() - session.timestamp;
      if (age < SESSION_TIMEOUT_MS) {
        // Refresh timestamp
        await chrome.storage.session.set({
          [STORAGE_KEYS.ANALYTICS_SESSION_DATA]: { ...session, timestamp: Date.now() }
        });
        return session.sessionId;
      }
    }

    // New session
    const sessionId = Date.now().toString();
    await chrome.storage.session.set({
      [STORAGE_KEYS.ANALYTICS_SESSION_DATA]: { sessionId, timestamp: Date.now() }
    });
    debugLog('[Analytics] New session:', sessionId);
    return sessionId;
  } catch (error) {
    errorLog('[Analytics] session_id error:', error);
    return Date.now().toString();
  }
}

/**
 * SHA-256 hash a string (for privacy-safe user IDs)
 * @param {string} str
 * @returns {Promise<string>}
 */
async function sha256(str) {
  if (!str) return '';
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return '';
  }
}

/**
 * Send events to GA4 Measurement Protocol
 * @param {Array<{name: string, params: Object}>} events
 * @param {Object} [userProperties] - Optional user properties
 */
async function sendToGA4(events, userProperties) {
  const measurementId = getGAMeasurementId();
  const apiSecret = getGAApiSecret();
  const clientId = await getOrCreateClientId();
  const sessionId = await getOrCreateSessionId();

  const payload = {
    client_id: clientId,
    events: events.map(e => ({
      name: e.name,
      params: {
        session_id: sessionId,
        engagement_time_msec: 100, // minimum for Realtime reports
        ...e.params
      }
    }))
  };

  if (userProperties) {
    payload.user_properties = {};
    for (const [key, value] of Object.entries(userProperties)) {
      payload.user_properties[key] = { value };
    }
  }

  const endpoint = DEBUG ? GA4_DEBUG_ENDPOINT : GA4_ENDPOINT;
  const url = `${endpoint}?measurement_id=${measurementId}&api_secret=${apiSecret}`;

  if (DEBUG) {
    debugLog('[Analytics] →', events.map(e => e.name).join(', '), payload);
  }

  fetch(url, {
    method: 'POST',
    body: JSON.stringify(payload)
  }).then(async res => {
    if (DEBUG && res.ok) {
      try {
        const body = await res.text();
        if (body) debugLog('[Analytics] GA4 response:', body);
      } catch { /* ignore */ }
    }
  }).catch(err => {
    if (DEBUG) errorLog('[Analytics] Send failed:', err);
  });
}

/**
 * Track a single event (fire-and-forget)
 * @param {string} name - Event name
 * @param {Object} [params] - Event parameters
 */
export function trackEvent(name, params = {}) {
  if (!isAnalyticsEnabled()) return;

  // Strip undefined/null values
  const clean = {};
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) clean[k] = v;
  }

  sendToGA4([{ name, params: clean }]).catch(() => {});
}

/**
 * Set user properties (hashes user ID for privacy)
 * @param {Object} props - { wayground_user_id?, user_occupation?, extension_version? }
 */
export async function setUserProperties(props) {
  if (!isAnalyticsEnabled() || !props) return;

  try {
    const processed = {};
    if (props.wayground_user_id) {
      processed.wayground_user_id = await sha256(props.wayground_user_id);
    }
    if (props.user_occupation) processed.user_occupation = props.user_occupation;
    if (props.extension_version) processed.extension_version = props.extension_version;

    await sendToGA4([{ name: 'user_properties_set', params: {} }], processed);
  } catch (error) {
    if (DEBUG) errorLog('[Analytics] setUserProperties error:', error);
  }
}

/**
 * Categorize an error message into a trackable type
 * @param {string} errorMessage
 * @returns {string}
 */
export function categorizeError(errorMessage) {
  if (!errorMessage) return 'unknown';
  const msg = errorMessage.toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out')) return 'timeout';
  if (msg.includes('network') || msg.includes('offline') || msg.includes('failed to fetch')) return 'network';
  if (msg.includes('too long') || msg.includes('too big')) return 'content_too_long';
  if (msg.includes('not enough') || msg.includes('too short')) return 'content_too_short';
  if (msg.includes('auth') || msg.includes('session') || msg.includes('401')) return 'auth_expired';
  if (msg.includes('parse') || msg.includes('invalid json')) return 'parse_failed';
  if (msg.includes('no content') || msg.includes('nocontent')) return 'no_content';
  return 'api_error';
}
