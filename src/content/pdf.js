// PDF page content script - injects "Create activity" button on PDF viewer pages

// Module-level variables for cleanup
let waygroundButton = null;
let retryTimeoutId = null;
let isInjecting = false;

/**
 * Check if the current page is displaying a PDF
 */
function isPdfPage() {
  // Check for PDF embed element (Chrome's built-in PDF viewer)
  const embed = document.querySelector('embed[type="application/pdf"]');
  if (embed) return true;

  // Check URL pattern (strip query params/hash before checking extension)
  try {
    const pathname = new URL(window.location.href).pathname;
    if (pathname.toLowerCase().endsWith('.pdf')) return true;
  } catch (e) {
    // Invalid URL, skip
  }

  return false;
}

/**
 * Send message to background to open the extension popup overlay
 */
function openExtensionPopup() {
  // Track button click
  chrome.runtime.sendMessage({ action: 'trackAnalytics', event: 'content_button_clicked', params: { source: 'pdf' } }).catch(() => {});

  chrome.runtime.sendMessage({ action: 'openPopup' }).catch(() => {
    // Extension context may have been invalidated
  });
}

/**
 * Create and inject the "Create activity" button
 */
function createButton() {
  if (waygroundButton || isInjecting) return;
  if (document.getElementById('wg-pdf-btn')) return;

  isInjecting = true;

  try {
    const logoUrl = chrome.runtime.getURL('wg-icon-bars.png');

    // Detect Kami button to position ourselves to its left
    const kamiButton = document.querySelector('.kami-open-root');
    const rightOffset = kamiButton ? '290px' : '140px';

    waygroundButton = document.createElement('div');
    waygroundButton.id = 'wg-pdf-btn';
    waygroundButton.innerHTML = `
      <style>
        #wg-pdf-btn {
          position: fixed;
          top: 8px;
          right: ${rightOffset};
          z-index: 2147483646;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        #wg-pdf-btn .wg-pdf-wrapper {
          display: inline-flex;
          height: 32px;
          padding: 0 14px;
          justify-content: center;
          align-items: center;
          gap: 6px;
          border: 1px solid rgba(0, 0, 0, 0.15);
          border-radius: 90px;
          background: #F3EFDA;
          cursor: pointer;
          transition: background 0.2s ease;
        }
        #wg-pdf-btn .wg-pdf-wrapper:hover {
          background: #e8e3cb;
        }
        #wg-pdf-btn .wg-pdf-label {
          color: #000000;
          font-size: 12px;
          font-weight: 600;
          line-height: 16px;
          letter-spacing: -0.06px;
          white-space: nowrap;
          margin: 0;
        }
        #wg-pdf-btn .wg-pdf-icon {
          height: 12px;
          width: auto;
        }
      </style>
      <div class="wg-pdf-wrapper">
        <img class="wg-pdf-icon" src="${logoUrl}" alt="Wayground">
        <p class="wg-pdf-label">Create activity</p>
      </div>
    `;

    waygroundButton.addEventListener('click', (e) => {
      e.stopPropagation();
      openExtensionPopup();
    });

    document.body.appendChild(waygroundButton);
  } catch (err) {
    console.error('[WG Extension] Error injecting PDF button:', err);
    waygroundButton = null;
  } finally {
    isInjecting = false;
  }
}

/**
 * Clean up all resources
 */
function cleanup() {
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
    retryTimeoutId = null;
  }
  isInjecting = false;
  if (waygroundButton) {
    waygroundButton.remove();
    waygroundButton = null;
  }
}

/**
 * Initialize the content script
 */
function init() {
  if (!isPdfPage()) return;

  // Small delay to let the PDF viewer and other extensions (Kami) finish loading
  retryTimeoutId = setTimeout(() => {
    retryTimeoutId = null;
    createButton();
  }, 500);
}

// Start
init();

// Cleanup on page unload
window.addEventListener('beforeunload', cleanup);
