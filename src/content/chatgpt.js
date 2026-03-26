// ChatGPT content script - detects educational AI responses and shows Wayground button

import { STORAGE_KEYS, CHATGPT_EDUCATIONAL_KEYWORDS } from '../shared/constants.js';
import { debugLog, errorLog } from '../shared/debug.js';

// Prevent multiple injections
if (window.__wgChatGPTScriptInjected) {
  throw new Error('ChatGPT script already injected');
}
window.__wgChatGPTScriptInjected = true;

// Check if chrome APIs are available
if (!chrome?.storage?.local || !chrome?.runtime?.sendMessage) {
  debugLog('[WG Extension] Chrome APIs not available on this page, skipping ChatGPT script');
  throw new Error('Chrome APIs not available');
}

debugLog('[WG Extension] ChatGPT content script loaded');

// Injected button style ID
const STYLE_ID = 'wg-chatgpt-styles';

// Track observers for cleanup
let mainObserver = null;
let urlObserver = null;

// Track processed message IDs to prevent duplicate button injection during concurrent processing
const processedMessageIds = new Set();
const processingMessageIds = new Set(); // Lock to prevent concurrent processing of same message

/**
 * Inject styles for the Wayground button
 */
function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .wg-chatgpt-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: 8px;
      border: none;
      background: transparent;
      cursor: pointer;
      transition: background-color 0.15s ease;
      padding: 0;
    }
    .wg-chatgpt-btn:hover {
      background-color: var(--token-bg-secondary, rgba(0, 0, 0, 0.05));
    }
    .wg-chatgpt-btn img {
      height: 18px;
      width: 18px;
      border-radius: 3px;
    }
    .wg-chatgpt-btn:focus {
      outline: none;
      box-shadow: 0 0 0 2px var(--token-border-focus, rgba(0, 0, 0, 0.2));
    }
    /* Tooltip rendered to body */
    .wg-tooltip {
      position: fixed;
      background: #0d0d0d;
      color: #fff;
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-weight: 500;
      white-space: nowrap;
      pointer-events: none;
      z-index: 10001;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
      opacity: 0;
      transform: translateX(-50%) translateY(4px);
      transition: opacity 0.15s ease, transform 0.15s ease;
    }
    .wg-tooltip.visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  `;
  document.head.appendChild(style);
}

/**
 * Check if text contains educational keywords
 */
function containsEducationalKeywords(text) {
  if (!text) return false;

  const lowerText = text.toLowerCase();

  // Check for exact keyword matches
  for (const keyword of CHATGPT_EDUCATIONAL_KEYWORDS) {
    if (lowerText.includes(keyword.toLowerCase())) {
      return true;
    }
  }

  // Additional pattern matching for numbered questions
  // Match patterns like "1." or "1)" at the start of lines followed by question-like content
  const numberedPattern = /^\s*\d+[.)]\s*.+\?/m;
  if (numberedPattern.test(text)) {
    return true;
  }

  // Match patterns like "Question 1:" or "Q1:"
  const questionPattern = /(?:question|q)\s*\d+\s*[:.]/i;
  if (questionPattern.test(text)) {
    return true;
  }

  return false;
}

/**
 * Extract text content from a ChatGPT message element
 * Always looks for the nested .markdown.prose element within the assistant message
 */
function extractMessageText(messageEl) {
  // Find the markdown prose container nested within the assistant message
  // Structure: [data-message-author-role="assistant"] > div > div.markdown.prose
  const proseContainer = messageEl.querySelector('div.markdown.prose');
  if (proseContainer) {
    return proseContainer.textContent?.trim() || '';
  }
  
  // Fallback: try any element with both markdown and prose classes
  const fallbackProse = messageEl.querySelector('.markdown.prose');
  if (fallbackProse) {
    return fallbackProse.textContent?.trim() || '';
  }
  
  // Last resort: use the message element's text content
  return messageEl.textContent?.trim() || '';
}

/**
 * Find the action bar within a message turn container
 * Uses stable selectors: aria-labels and data-testid attributes (NOT fragile Tailwind classes)
 */
function findActionBar(turnContainer) {
  // ChatGPT action bar contains buttons with stable aria-labels and data-testid attributes
  // Priority order uses most stable selectors first
  
  // Priority 1: Find container with the copy button by data-testid (most stable)
  const copyButtonByTestId = turnContainer.querySelector('button[data-testid="copy-turn-action-button"]');
  if (copyButtonByTestId?.parentElement?.parentElement) {
    // The button is inside a span, which is inside the action bar container
    const potentialBar = copyButtonByTestId.parentElement.parentElement;
    if (potentialBar.querySelector('button[aria-label="More actions"]')) {
      return potentialBar;
    }
  }
  
  // Priority 2: Find container with copy button by aria-label
  const copyButtonByLabel = turnContainer.querySelector('button[aria-label="Copy"]');
  if (copyButtonByLabel?.parentElement) {
    const container = copyButtonByLabel.parentElement;
    // Verify this is the action bar by checking for other expected buttons
    if (container.querySelector('button[aria-label="Good response"]') ||
        container.querySelector('button[data-testid="good-response-turn-action-button"]') ||
        container.querySelector('button[aria-label="More actions"]')) {
      return container;
    }
  }
  
  // Priority 3: Find container with thumbs up button (Good response)
  const thumbsUpButton = turnContainer.querySelector('button[data-testid="good-response-turn-action-button"]') ||
                         turnContainer.querySelector('button[aria-label="Good response"]');
  if (thumbsUpButton?.parentElement) {
    const container = thumbsUpButton.parentElement;
    if (container.querySelector('button')) {
      return container;
    }
  }
  
  // Priority 4: Find container with "More actions" button (three dots menu)
  const moreActionsButton = turnContainer.querySelector('button[aria-label="More actions"]');
  if (moreActionsButton?.parentElement) {
    const container = moreActionsButton.parentElement;
    if (container.querySelectorAll('button').length > 1) {
      return container;
    }
  }

  return null;
}

/**
 * Find the turn container (parent element that contains message + action bar)
 */
function findTurnContainer(messageEl) {
  // Walk up the DOM to find the turn container
  // The turn container has class 'agent-turn' or similar
  let current = messageEl.parentElement;
  while (current) {
    if (current.classList?.contains('agent-turn') ||
        current.classList?.contains('group/turn-messages')) {
      return current;
    }
    current = current.parentElement;
  }

  // Fallback: return a few levels up
  return messageEl.parentElement?.parentElement?.parentElement || messageEl.parentElement;
}

// Tooltip element (shared across all buttons)
let tooltipEl = null;
let tooltipTimeout = null;

function showTooltip(targetEl, text) {
  // Clear any pending hide timeout
  if (tooltipTimeout) {
    clearTimeout(tooltipTimeout);
    tooltipTimeout = null;
  }

  // Create tooltip if it doesn't exist
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.className = 'wg-tooltip';
    document.body.appendChild(tooltipEl);
  }

  tooltipEl.textContent = text;

  // Position below the button (like ChatGPT's native tooltips)
  const rect = targetEl.getBoundingClientRect();
  tooltipEl.style.left = `${rect.left + rect.width / 2}px`;
  tooltipEl.style.top = `${rect.bottom + 8}px`;
  tooltipEl.style.transform = 'translateX(-50%)';

  // Show with animation
  requestAnimationFrame(() => {
    tooltipEl.classList.add('visible');
  });
}

function hideTooltip() {
  if (tooltipEl) {
    tooltipEl.classList.remove('visible');
  }
}

/**
 * Create the Wayground button element
 */
function createWaygroundButton(messageText, messageId) {
  const button = document.createElement('button');
  button.className = 'wg-chatgpt-btn text-token-text-secondary';
  button.setAttribute('aria-label', 'Create activity');
  button.setAttribute('data-wg-message-id', messageId || 'unknown');
  button.innerHTML = `
    <span class="flex items-center justify-center h-8 w-8">
      <img src="${chrome.runtime.getURL('wg-icon.png')}" alt="Wayground">
    </span>
  `;

  // Tooltip handlers
  button.addEventListener('mouseenter', () => showTooltip(button, 'Create activity'));
  button.addEventListener('mouseleave', hideTooltip);

  button.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();

    // Get excerpt (first meaningful line)
    const lines = messageText.split('\n').filter(l => l.trim());
    const firstLine = lines[0]?.trim() || 'ChatGPT Response';
    const excerpt = firstLine.length > 60 ? firstLine.substring(0, 57) + '...' : firstLine;

    // Store the response data
    try {
      await chrome.storage.local.set({
        [STORAGE_KEYS.CHATGPT_RESPONSE_TEXT]: messageText,
        [STORAGE_KEYS.CHATGPT_RESPONSE_EXCERPT]: excerpt,
        [STORAGE_KEYS.CHATGPT_RESPONSE_URL]: window.location.href,
        [STORAGE_KEYS.CHATGPT_RESPONSE_TIMESTAMP]: Date.now(),
        [STORAGE_KEYS.CHATGPT_AUTO_ASSESSMENT]: true
      });

      debugLog('[WG Extension] ChatGPT response stored:', {
        wordCount: messageText.split(/\s+/).length,
        excerpt
      });
    } catch (error) {
      errorLog('[WG Extension] Failed to store ChatGPT response:', error);
      // Continue to try opening popup anyway
    }

    // Track button click
    chrome.runtime.sendMessage({ action: 'trackAnalytics', event: 'content_button_clicked', params: { source: 'chatgpt' } }).catch(() => {});

    // Open extension popup
    try {
      chrome.runtime.sendMessage({ action: 'openPopup' });
    } catch (err) {
      // Fallback: open popup.html in new tab
      try {
        const popupUrl = chrome.runtime.getURL('popup.html');
        window.open(popupUrl, '_blank', 'width=400,height=550');
      } catch (e2) {
        errorLog('[WG Extension] Could not open popup:', e2);
      }
    }
  });

  return button;
}

/**
 * Process a single assistant message element
 * Returns true if button was injected, false otherwise
 */
function processMessage(messageEl) {
  const msgId = messageEl.getAttribute('data-message-id') || 'unknown';
  
  // Skip if already processed or currently being processed (prevents race condition)
  if (processedMessageIds.has(msgId) || processingMessageIds.has(msgId)) {
    return processedMessageIds.has(msgId);
  }
  
  // Find the turn container (which contains both message and action bar)
  const turnContainer = findTurnContainer(messageEl);
  if (!turnContainer) {
    return false;
  }

  // Find the action bar within the turn container
  const actionBar = findActionBar(turnContainer);
  if (!actionBar) {
    // Action bar not yet rendered (streaming in progress)
    return false;
  }

  // Check if button already exists in this action bar (DOM check as fallback)
  if (actionBar.querySelector('.wg-chatgpt-btn')) {
    processedMessageIds.add(msgId); // Track it even if we didn't add it
    return true; // Already processed
  }

  // Mark as being processed (lock)
  processingMessageIds.add(msgId);

  // Extract text content
  const messageText = extractMessageText(messageEl);

  // Check for educational keywords
  if (!containsEducationalKeywords(messageText)) {
    // Mark as checked by adding a data attribute to avoid repeated keyword checks
    if (!messageEl.hasAttribute('data-wg-checked')) {
      messageEl.setAttribute('data-wg-checked', 'true');
    }
    processingMessageIds.delete(msgId); // Release lock
    return false;
  }

  debugLog('[WG Extension] Educational content detected in ChatGPT message');

  // Create and inject the button
  const button = createWaygroundButton(messageText, msgId);

  // Find a reference button to insert before/after
  // Use the button's direct parent for insertBefore to avoid "not a child" errors
  const moreActionsBtn = actionBar.querySelector('button[aria-label="More actions"]');
  
  if (moreActionsBtn && moreActionsBtn.parentElement) {
    // Insert before the "More actions" button using its direct parent
    const parent = moreActionsBtn.parentElement;
    parent.insertBefore(button, moreActionsBtn);
  } else {
    // Fallback: just append to the action bar
    actionBar.appendChild(button);
  }

  // Mark as processed and release lock
  processedMessageIds.add(msgId);
  processingMessageIds.delete(msgId);

  debugLog('[WG Extension] Wayground button injected into ChatGPT action bar');
  return true;
}

/**
 * Find and process all assistant messages on the page
 */
function processAllMessages() {
  // Find all assistant messages that haven't been fully processed
  const assistantMessages = document.querySelectorAll('[data-message-author-role="assistant"]');

  assistantMessages.forEach(messageEl => {
    processMessage(messageEl);
  });
}

// Debounce timer for processing
let processDebounceTimer = null;

/**
 * Debounced process - avoids excessive processing during streaming
 */
function debouncedProcessAllMessages(delay = 100) {
  if (processDebounceTimer) {
    clearTimeout(processDebounceTimer);
  }
  processDebounceTimer = setTimeout(() => {
    processAllMessages();
    processDebounceTimer = null;
  }, delay);
}

/**
 * Set up MutationObserver to watch for new messages and action bars
 */
function setupObserver() {
  // Disconnect existing observer if any
  if (mainObserver) {
    mainObserver.disconnect();
  }
  
  mainObserver = new MutationObserver((mutations) => {
    // Check if any mutation is relevant (assistant message or action bar changes)
    let shouldProcess = false;

    for (const mutation of mutations) {
      // Check for added nodes
      if (mutation.addedNodes.length > 0) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check if this is or contains an assistant message
            if (node.matches?.('[data-message-author-role="assistant"]') ||
                node.querySelector?.('[data-message-author-role="assistant"]')) {
              shouldProcess = true;
              break;
            }
            // Check for action bar or buttons appearing (they load after message streams)
            if (node.matches?.('button') ||
                node.querySelector?.('button') ||
                node.classList?.contains('flex')) {
              shouldProcess = true;
              break;
            }
          }
        }
      }

      if (shouldProcess) break;
    }

    if (shouldProcess) {
      // Debounced processing to handle streaming updates
      debouncedProcessAllMessages(150);
    }
  });

  // Observe the main content area
  mainObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  return mainObserver;
}

/**
 * Check if we're on a ChatGPT page
 */
function isChatGPTPage() {
  const hostname = window.location.hostname;
  return hostname === 'chat.openai.com' ||
         hostname === 'chatgpt.com' ||
         hostname.endsWith('.openai.com');
}

/**
 * Initialize the content script
 */
function init() {
  if (!isChatGPTPage()) {
    debugLog('[WG Extension] Not on ChatGPT, skipping');
    return;
  }

  // Inject styles
  injectStyles();

  // Process existing messages
  processAllMessages();

  // Set up observer for new messages
  setupObserver();

  debugLog('[WG Extension] ChatGPT detection initialized');
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/**
 * Set up URL observer for SPA navigation
 */
function setupUrlObserver() {
  // Disconnect existing observer if any
  if (urlObserver) {
    urlObserver.disconnect();
  }
  
  let lastUrl = window.location.href;
  
  urlObserver = new MutationObserver(() => {
    if (lastUrl !== window.location.href) {
      lastUrl = window.location.href;
      // Clear processed IDs on navigation (new conversation has new messages)
      processedMessageIds.clear();
      processingMessageIds.clear();
      // Re-process after URL change (new conversation)
      setTimeout(processAllMessages, 500);
    }
  });

  urlObserver.observe(document.body, { childList: true, subtree: true });
}

/**
 * Clean up all resources (observers, timers, tooltips)
 */
function cleanup() {
  // Clear debounce timer
  if (processDebounceTimer) {
    clearTimeout(processDebounceTimer);
    processDebounceTimer = null;
  }
  
  // Clear processed message tracking
  processedMessageIds.clear();
  processingMessageIds.clear();
  
  // Disconnect observers
  if (mainObserver) {
    mainObserver.disconnect();
    mainObserver = null;
  }
  if (urlObserver) {
    urlObserver.disconnect();
    urlObserver = null;
  }
  
  // Remove tooltip element if exists (class is 'wg-tooltip' as defined in injectStyles)
  const tooltip = document.querySelector('.wg-tooltip');
  if (tooltip) tooltip.remove();
}

// Handle SPA navigation (ChatGPT is a SPA)
setupUrlObserver();

// Clean up on page unload to prevent memory leaks
window.addEventListener('beforeunload', cleanup);
