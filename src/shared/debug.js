// Debug logging utility
// Set to true for development, false for production
const DEBUG = false;

/**
 * Log a debug message (only in development)
 * @param  {...any} args - Arguments to log
 */
export function debugLog(...args) {
  if (DEBUG) {
    console.log('[WG Extension]', ...args);
  }
}

/**
 * Log an error (always logged)
 * @param  {...any} args - Arguments to log
 */
export function errorLog(...args) {
  console.error('[WG Extension]', ...args);
}

/**
 * Log a warning (always logged)
 * @param  {...any} args - Arguments to log
 */
export function warnLog(...args) {
  console.warn('[WG Extension]', ...args);
}

export { DEBUG };
