// Feedback form integration with Google Forms
// Submits user feedback silently to a Google Form

import { state } from './state.js';
import { errorLog } from '../shared/debug.js';
import { trackEvent } from '../shared/analytics.js';

// Google Form configuration
const GOOGLE_FORM_CONFIG = {
  FORM_ID: '1FAIpQLSepGotG7CSWz7hrYkkEIa2DIPJ1pWKi1WIRrQnTajKobgCpRw',
  ENTRY_EMAIL: 'entry.256210182',
  ENTRY_RATING: 'entry.318013681',
  ENTRY_FEEDBACK: 'entry.1942794645'
};

// Timeout ID for auto-closing feedback success overlay
let feedbackAutoCloseTimeoutId = null;

// Track document click handler to prevent duplicates
let documentClickHandler = null;

// Emoji configuration for ratings
const RATING_EMOJIS = [
  { emoji: '😠', label: 'Very unsatisfied', value: 1 },
  { emoji: '🙁', label: 'Unsatisfied', value: 2 },
  { emoji: '😐', label: 'Neutral', value: 3 },
  { emoji: '🙂', label: 'Satisfied', value: 4 },
  { emoji: '😍', label: 'Very satisfied', value: 5 }
];

/**
 * Submit feedback to Google Form
 * @param {string} email - User's email
 * @param {number} rating - Rating 1-5
 * @param {string} feedback - Feedback text
 * @returns {Promise<boolean>} - Success status
 */
async function submitToGoogleForm(email, rating, feedback) {
  const formUrl = `https://docs.google.com/forms/d/e/${GOOGLE_FORM_CONFIG.FORM_ID}/formResponse`;
  
  const formData = new URLSearchParams({
    [GOOGLE_FORM_CONFIG.ENTRY_EMAIL]: email || 'anonymous',
    [GOOGLE_FORM_CONFIG.ENTRY_RATING]: rating.toString(),
    [GOOGLE_FORM_CONFIG.ENTRY_FEEDBACK]: feedback || ''
  });

  try {
    // Google Forms doesn't support CORS, so we use no-cors mode
    // This means we can't read the response, but submission usually works
    await fetch(formUrl, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData.toString(),
    });
    
    return true;
  } catch (error) {
    errorLog('[WG Extension] Feedback submission error:', error);
    return false;
  }
}

/**
 * Build the rating selection step HTML
 */
function buildRatingStepHTML() {
  const emojisHTML = RATING_EMOJIS.map(({ emoji, value }) => 
    `<button class="feedback-emoji-btn" data-rating="${value}">${emoji}</button>`
  ).join('');

  return `
    <div class="feedback-modal" id="feedbackModal">
      <h3 class="feedback-title">Rate your experience</h3>
      <div class="feedback-emojis">
        ${emojisHTML}
      </div>
      <div class="feedback-labels">
        <span>Very unsatisfied</span>
        <span>Very satisfied</span>
      </div>
    </div>
  `;
}

/**
 * Build the feedback text step HTML
 * @param {number} rating - The selected rating
 */
function buildFeedbackStepHTML(rating) {
  const isPositive = rating >= 4;
  const title = isPositive ? 'Any suggestions?' : 'What could be better?';
  const placeholder = 'Optional feedback...';

  return `
    <div class="feedback-modal" id="feedbackModal">
      <h3 class="feedback-title">${title}</h3>
      <textarea 
        class="feedback-textarea" 
        id="feedbackText" 
        placeholder="${placeholder}"
      ></textarea>
      <div class="feedback-buttons">
        <button class="feedback-close" id="closeFeedback">Close</button>
        <button class="feedback-submit" id="submitFeedback">Submit</button>
      </div>
    </div>
  `;
}

/**
 * Build the success message HTML
 */
function buildSuccessHTML() {
  return `
    <div class="feedback-modal" id="feedbackModal">
      <div class="feedback-success">
        <div class="feedback-success-icon">🎉</div>
        <h3 class="feedback-success-title">Thank you!</h3>
        <p class="feedback-success-text">Your feedback helps us improve Wayground.</p>
      </div>
    </div>
  `;
}

/**
 * Create and show the feedback overlay
 * @param {string} innerHTML - Content to show in the overlay
 * @returns {HTMLElement} - The overlay element
 */
function showOverlay(innerHTML) {
  // Remove existing overlay if any
  const existing = document.getElementById('feedbackOverlay');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'feedbackOverlay';
  overlay.className = 'feedback-overlay';
  overlay.innerHTML = innerHTML;

  // Close on overlay click (but not modal click)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      overlay.remove();
    }
  });

  document.body.appendChild(overlay);
  return overlay;
}

/**
 * Initialize the feedback flow
 */
export function openFeedbackModal() {
  trackEvent('feedback_opened');
  let selectedRating = null;
  const user = state.user;
  const userEmail = user?.email || user?._id || 'anonymous';

  // Step 1: Show rating selection
  const overlay = showOverlay(buildRatingStepHTML());

  // Handle emoji selection
  overlay.querySelectorAll('.feedback-emoji-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedRating = parseInt(btn.dataset.rating, 10);
      
      // Visual feedback
      overlay.querySelectorAll('.feedback-emoji-btn').forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');

      // Short delay then show next step
      setTimeout(() => {
        showFeedbackTextStep(selectedRating, userEmail);
      }, 200);
    });
  });
}

/**
 * Show the feedback text input step
 * @param {number} rating - Selected rating
 * @param {string} userEmail - User's email
 */
function showFeedbackTextStep(rating, userEmail) {
  const overlay = showOverlay(buildFeedbackStepHTML(rating));

  const submitBtn = overlay.querySelector('#submitFeedback');
  const closeBtn = overlay.querySelector('#closeFeedback');
  const textarea = overlay.querySelector('#feedbackText');

  // Try to focus the textarea (may be blocked in cross-origin iframes)
  setTimeout(() => {
    try {
      textarea?.focus();
    } catch (e) {
      // Focus blocked in iframe context - ignore
    }
  }, 100);

  // Close button - submit rating only (no feedback text)
  closeBtn.addEventListener('click', async () => {
    closeBtn.disabled = true;
    await submitToGoogleForm(userEmail, rating, '');
    overlay.remove();
  });

  // Submit button - submit with feedback text
  submitBtn.addEventListener('click', async () => {
    const feedbackText = textarea.value.trim();
    
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending...';

    await submitToGoogleForm(userEmail, rating, feedbackText);
    trackEvent('feedback_submitted', { rating });
    showSuccessStep();
  });
}

/**
 * Show the success message
 */
function showSuccessStep() {
  const overlay = showOverlay(buildSuccessHTML());

  // Clear any existing auto-close timeout
  if (feedbackAutoCloseTimeoutId) {
    clearTimeout(feedbackAutoCloseTimeoutId);
    feedbackAutoCloseTimeoutId = null;
  }

  // Auto-close after 2 seconds
  feedbackAutoCloseTimeoutId = setTimeout(() => {
    overlay.remove();
    feedbackAutoCloseTimeoutId = null;
  }, 2000);

  // Also close on click (and clear the auto-close timeout)
  overlay.querySelector('#feedbackModal').addEventListener('click', () => {
    if (feedbackAutoCloseTimeoutId) {
      clearTimeout(feedbackAutoCloseTimeoutId);
      feedbackAutoCloseTimeoutId = null;
    }
    overlay.remove();
  });
}

/**
 * Initialize header menu and feedback button listener
 * Call this after the header is shown
 */
export function initFeedbackButton() {
  const headerMenu = document.getElementById('headerMenu');
  const menuBtn = document.getElementById('headerMenuBtn');
  const menuDropdown = document.getElementById('headerMenuDropdown');
  const feedbackBtn = document.getElementById('feedbackBtn');

  if (headerMenu && menuBtn && menuDropdown) {
    // Show the menu
    headerMenu.style.display = 'block';

    // Toggle dropdown on menu button click
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      menuDropdown.classList.toggle('open');
    });

    // Remove previous document click handler if exists (prevents accumulation)
    if (documentClickHandler) {
      document.removeEventListener('click', documentClickHandler);
    }

    // Close dropdown when clicking outside
    documentClickHandler = (e) => {
      if (!headerMenu.contains(e.target)) {
        menuDropdown.classList.remove('open');
      }
    };
    document.addEventListener('click', documentClickHandler);

    // Feedback button click
    if (feedbackBtn) {
      feedbackBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        menuDropdown.classList.remove('open');
        openFeedbackModal();
      });
    }
  }
}
