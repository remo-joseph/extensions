// Streaming port handler factory for question/flashcard generation

import { state } from './state.js';
import { buildQuestionFlashcardHTML, buildFlashcardViewerHTML, buildStreamingHeaderHTML, buildPassagePreviewHTML } from './ui/templates.js';
import { escapeHtml } from './ui/form-builder.js';
import { debugLog, errorLog } from '../shared/debug.js';
import { TIMEOUTS } from '../shared/constants.js';
import { getWaygroundBase } from '../shared/config.js';
import { trackEvent, categorizeError } from '../shared/analytics.js';
import lottie from 'lottie-web';

/**
 * Helper to wrap sendMessage with a timeout
 * @param {Object} message - Message to send
 * @param {number} timeoutMs - Timeout in milliseconds
 * @returns {Promise<Object>} - Response or timeout error
 */
async function sendMessageWithTimeout(message, timeoutMs = TIMEOUTS.AUTO_SAVE) {
  return Promise.race([
    chrome.runtime.sendMessage(message),
    new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Auto-save timed out')), timeoutMs)
    )
  ]);
}

// Global reference to the Lottie animation instance for cleanup
let lottieAnimation = null;

// Map to track copy feedback timeouts (prevents multiple timers on rapid clicks)
const copyFeedbackTimeouts = new Map();

// Cached DOM reference for format-source element (avoid repeated queries during streaming)
let cachedFormatSourceEl = null;

/**
 * Extract quiz ID from Wayground URL with validation
 * @param {string} url - The Wayground quiz URL
 * @returns {string|null} - The quiz ID or null if extraction failed
 */
function extractQuizIdFromUrl(url) {
  if (!url || typeof url !== 'string') return null;
  
  // Try to find 'quiz' in the URL path and get the ID after it
  const urlParts = url.split('/');
  const quizIndex = urlParts.indexOf('quiz');
  
  if (quizIndex !== -1 && urlParts[quizIndex + 1]) {
    // Remove query params if present
    const quizId = urlParts[quizIndex + 1].split('?')[0];
    // MongoDB ObjectIds are 24 hex characters
    if (quizId && /^[a-f0-9]{24}$/i.test(quizId)) {
      return quizId;
    }
  }
  
  // Fallback: try getting the last path segment (old behavior)
  const lastSegment = url.split('/').pop()?.split('?')[0];
  if (lastSegment && /^[a-f0-9]{24}$/i.test(lastSegment)) {
    return lastSegment;
  }
  
  return null;
}

/**
 * Resize the extension container when embedded as iframe
 * @param {number} height - Height in pixels
 */
export function resizeExtension(height) {
  // Note: Using '*' because popup can be embedded on any site (YouTube, ChatGPT, etc.)
  // Security: The receiver (injectExtensionOverlay) validates event.origin === extension origin
  window.parent.postMessage({ type: 'wg-resize', height }, '*');
}

/**
 * Initialize the Lottie loader animation with error fallback
 */
export function initLottieLoader() {
  const container = document.getElementById('lottieContainer');
  if (!container) {
    debugLog('Lottie container not found');
    return null;
  }
  
  // Destroy any existing animation
  destroyLottieLoader();
  
  // Get the correct path for the extension context
  const animationPath = chrome.runtime.getURL('wg-loader-pink.json');
  
  try {
    // Create new animation with canvas renderer for performance
    lottieAnimation = lottie.loadAnimation({
      container: container,
      renderer: 'canvas',
      loop: true,
      autoplay: true,
      path: animationPath
    });
    
    // Handle animation load errors with fallback
    lottieAnimation.addEventListener('error', () => {
      errorLog('Lottie animation failed to load, showing fallback');
      showFallbackLoader(container);
    });
    
    // Handle data_failed event (JSON parsing errors)
    lottieAnimation.addEventListener('data_failed', () => {
      errorLog('Lottie data failed to load, showing fallback');
      showFallbackLoader(container);
    });
    
    return lottieAnimation;
  } catch (e) {
    errorLog('Failed to initialize Lottie:', e);
    showFallbackLoader(container);
    return null;
  }
}

/**
 * Show fallback CSS loader when Lottie fails
 */
function showFallbackLoader(container) {
  if (container) {
    // Simple CSS spinner fallback
    container.innerHTML = `
      <div style="
        width: 40px;
        height: 40px;
        border: 3px solid #f3f3f3;
        border-top: 3px solid #9A4292;
        border-radius: 50%;
        animation: spin 1s linear infinite;
        margin: 0 auto;
      "></div>
    `;
  }
}

/**
 * Stop and destroy the Lottie animation
 */
export function destroyLottieLoader() {
  if (lottieAnimation) {
    lottieAnimation.stop();
    lottieAnimation.destroy();
    lottieAnimation = null;
  }
}

/**
 * Create a streaming port handler for question generation
 * Returns the port and methods to interact with it
 */
// Track generation timing (module-level so handlers can access it)
let generationStartTime = null;
let firstItemTracked = false;

export function createStreamingConnection() {
  const port = chrome.runtime.connect({ name: 'questionStream' });

  return {
    port,

    // Send generation request
    startGeneration(params) {
      generationStartTime = Date.now();
      firstItemTracked = false;
      trackEvent('generation_started', {
        activity_type: params.activityType,
        source_context: params.sourceContext
      });
      port.postMessage({
        action: 'createQuestionsStreaming',
        ...params
      });
    },
    
    // Disconnect
    disconnect() {
      port.disconnect();
    }
  };
}

/**
 * Create a port message handler with callbacks for different message types
 */
export function createStreamingHandler(callbacks) {
  const {
    onQuestion,
    onFlashcard,
    onDone,
    onError,
    onNoContent,
    onStart,
    onChunk
  } = callbacks;
  
  return function handleMessage(message) {
    debugLog('Stream message:', message.type);
    
    switch (message.type) {
      case 'start':
        onStart?.(message.message);
        break;
        
      case 'chunk':
        onChunk?.(message.content, message.accumulated);
        break;
        
      case 'question':
        if (!firstItemTracked && generationStartTime) {
          firstItemTracked = true;
          trackEvent('generation_first_item', {
            time_to_first_item_ms: Date.now() - generationStartTime,
            activity_type: state.activityType
          });
        }
        onQuestion?.(message.question, message.index);
        break;

      case 'flashcard':
        if (!firstItemTracked && generationStartTime) {
          firstItemTracked = true;
          trackEvent('generation_first_item', {
            time_to_first_item_ms: Date.now() - generationStartTime,
            activity_type: state.activityType
          });
        }
        onFlashcard?.(message.flashcard, message.index);
        break;

      case 'done': {
        const itemCount = message.isFlashcard ? message.flashcards?.length : message.questions?.length;
        debugLog('Done message received:', { isFlashcard: message.isFlashcard, count: itemCount });
        trackEvent('generation_completed', {
          activity_type: message.isFlashcard ? 'flashcard' : state.activityType,
          item_count: itemCount,
          generation_time_ms: generationStartTime ? Date.now() - generationStartTime : 0
        });
        onDone?.(message);
        break;
      }

      case 'error':
        trackEvent('generation_failed', {
          error_type: categorizeError(message.error),
          activity_type: state.activityType
        });
        onError?.(message.error);
        break;

      case 'noContent':
        trackEvent('generation_failed', {
          error_type: 'no_content',
          activity_type: state.activityType
        });
        onNoContent?.(message.message);
        break;
    }
  };
}

/**
 * Add a question to the streaming UI
 */
export function addQuestionToStreamingUI(question, index) {
  const container = document.getElementById('questionsContainer');
  const headerContainer = document.getElementById('streamingHeaderContainer');
  const calmLoader = document.getElementById('calmLoader');
  const streamingState = state.streamingState;
  
  if (!container || !streamingState) return;
  
  // Hide calm loader and show header + container on first question
  if (!streamingState.questionsReceived) {
    streamingState.questionsReceived = true;
    // Destroy the Lottie animation immediately
    destroyLottieLoader();
    if (calmLoader) calmLoader.style.display = 'none';
    
    // Show the header with skeleton title
    if (headerContainer) {
      headerContainer.innerHTML = buildStreamingHeaderHTML(
        streamingState.activityType,
        !!streamingState.videoInfo,
        streamingState.expectedCount,
        streamingState.isGoogleFormImport // Hide back button for Google Forms import
      );
      headerContainer.style.display = 'block';
      
      // Attach back button listener (only if not Google Forms import)
      if (!streamingState.isGoogleFormImport) {
        document.getElementById('contentBackBtn')?.addEventListener('click', () => {
          location.reload();
        });
      }
      
      // Cache the format-source element reference after header is created
      cachedFormatSourceEl = document.querySelector('.format-source');
    }
    
    container.style.display = 'block';
    // Restore extension size
    resizeExtension(600);
  }
  
  // Track questions
  if (!streamingState.questions) streamingState.questions = [];
  streamingState.questions.push(question);
  
  // Update question count in header (use cached reference for performance)
  if (cachedFormatSourceEl) {
    cachedFormatSourceEl.textContent = `${streamingState.questions.length} questions`;
  }
  
  // Create question element using flashcard design directly
  const dokArray = Array.isArray(streamingState.dokLevels) ? streamingState.dokLevels : [streamingState.dokLevels];
  const questionEl = document.createElement('div');
  questionEl.innerHTML = buildQuestionFlashcardHTML(question, index, dokArray);
  const card = questionEl.firstElementChild;
  card.classList.add('streaming-in');
  container.appendChild(card);
  
  // Add click handler for reveal
  card.addEventListener('click', () => {
    card.classList.toggle('revealed');
  });
}

/**
 * Add a flashcard to the streaming UI (just updates counter)
 */
export function addFlashcardToStreamingUI(flashcard, index) {
  const progress = document.getElementById('streamingProgress');
  const streamingState = state.streamingState;
  
  if (!streamingState) return;
  
  // Track flashcards
  if (!streamingState.flashcards) streamingState.flashcards = [];
  streamingState.flashcards.push(flashcard);
  
  // Update progress counter
  if (progress) {
    progress.textContent = `${streamingState.flashcards.length} / ${streamingState.expectedCount} flashcards`;
  }
}

/**
 * Finalize the streaming UI with questions output
 */
export async function finalizeQuestionsStreamingUI(questions, quizTitle, passageText = null) {
  const streamingState = state.streamingState;
  const footer = document.getElementById('streamingFooter');
  
  // Ensure Lottie animation is stopped
  destroyLottieLoader();
  
  // Restore extension size
  resizeExtension(600);
  
  if (!streamingState) return;
  
  // Update state (include passageText if AI returned it)
  state.setGeneratedQuestions(
    questions,
    quizTitle,
    streamingState.videoInfo,
    streamingState.contentInfo,
    passageText
  );
  
  // Update the title in the header (replace skeleton with actual title)
  const titleEl = document.getElementById('streamingTitle');
  if (titleEl) {
    // Replace skeleton div with a p tag containing the actual title
    const titleText = document.createElement('p');
    titleText.className = 'format-title';
    titleText.textContent = quizTitle || 'Assessment';
    titleEl.replaceWith(titleText);
  }
  
  // Update question count (use cached reference, fallback to query if not cached)
  const formatSource = cachedFormatSourceEl || document.querySelector('.format-source');
  if (formatSource) {
    formatSource.textContent = `${questions.length} questions`;
  }
  
  // Clear cached reference after finalization
  cachedFormatSourceEl = null;
  
  // Show passage preview for passage activity type
  if (streamingState.activityType === 'passage') {
    const previewContainer = document.getElementById('passagePreviewContainer');
    if (previewContainer) {
      const previewHTML = buildPassagePreviewHTML({
        passageText: passageText,
        contentInfo: streamingState.contentInfo,
        videoInfo: streamingState.videoInfo
      });
      if (previewHTML) {
        previewContainer.innerHTML = previewHTML;
        previewContainer.style.display = 'block';
        
        // Attach toggle listener for collapsible text passages (links are just <a> tags, no toggle needed)
        const toggleBtn = document.getElementById('passagePreviewToggle');
        const previewEl = document.getElementById('passagePreview');
        if (toggleBtn && previewEl) {
          toggleBtn.addEventListener('click', () => {
            previewEl.classList.toggle('expanded');
          });
        }
      }
    }
  }
  
  // Show footer with "Saving..." status
  if (footer) {
    footer.style.display = 'flex';
    
    // Set initial "saving" state
    const statusText = document.getElementById('saveStatusText');
    if (statusText) {
      statusText.classList.add('saving');
    }
    
    // Copy handler with tick animation (will be enabled after save)
    document.getElementById('copyQuestionsBtn')?.addEventListener('click', (e) => {
      handleCopyQuestionsWithFeedback(e.currentTarget, questions, quizTitle, streamingState.dokLevels);
    });
    
    // View on Wayground - publish and open
    document.getElementById('viewBtn')?.addEventListener('click', (e) => {
      handlePublishAndOpen(e.currentTarget);
    });

    // Edit - just open edit page (already saved)
    document.getElementById('editBtn')?.addEventListener('click', (e) => {
      handleOpenEdit(e.currentTarget);
    });
  }
  
  // Auto-save the quiz to Wayground in background (will update status when done)
  autoSaveQuestions(questions, quizTitle);
}

/**
 * Finalize flashcards streaming UI
 */
export function finalizeFlashcardsStreamingUI(flashcards, setTitle) {
  const contentEl = document.getElementById('content');
  const streamingState = state.streamingState;
  
  // Ensure Lottie animation is stopped
  destroyLottieLoader();
  
  // Restore extension size
  resizeExtension(600);
  
  if (!contentEl || !flashcards || !flashcards.length) {
    errorLog('No flashcards to display');
    return;
  }

  debugLog('Finalizing flashcards UI with', flashcards.length, 'cards');
  
  // Update state
  state.setGeneratedFlashcards(flashcards, setTitle);
  
  // Render flashcard viewer
  contentEl.innerHTML = buildFlashcardViewerHTML(flashcards, setTitle);
  
  // Set initial "saving" state on the footer
  const statusText = document.getElementById('flashcardSaveStatusText');
  if (statusText) {
    statusText.classList.add('saving');
  }
  
  // Set up flashcard navigation
  let currentIndex = 0;
  
  function showCard(index) {
    const card = flashcards[index];
    document.getElementById('cardFront').textContent = card.front;
    document.getElementById('cardBack').textContent = card.back;
    document.getElementById('currentNum').textContent = index + 1;
    document.getElementById('prevBtn').disabled = index === 0;
    document.getElementById('nextBtn').disabled = index === flashcards.length - 1;
    document.getElementById('flipCard').classList.remove('flipped');
  }
  
  showCard(0);
  
  // Event listeners
  document.getElementById('contentBackBtn')?.addEventListener('click', () => {
    location.reload();
  });
  
  document.getElementById('flipCard')?.addEventListener('click', () => {
    document.getElementById('flipCard').classList.toggle('flipped');
  });
  
  document.getElementById('prevBtn')?.addEventListener('click', () => {
    if (currentIndex > 0) {
      currentIndex--;
      showCard(currentIndex);
    }
  });
  
  document.getElementById('nextBtn')?.addEventListener('click', () => {
    if (currentIndex < flashcards.length - 1) {
      currentIndex++;
      showCard(currentIndex);
    }
  });
  
  // Copy handler with tick animation
  document.getElementById('copyFlashcardsBtn')?.addEventListener('click', (e) => {
    handleCopyFlashcardsWithFeedback(e.currentTarget, flashcards, setTitle);
  });
  
  // View on Wayground - publish and open
  document.getElementById('flashcardViewBtn')?.addEventListener('click', (e) => {
    handlePublishAndOpen(e.currentTarget);
  });

  // Edit - just open edit page (already saved)
  document.getElementById('flashcardEditBtn')?.addEventListener('click', (e) => {
    handleOpenEdit(e.currentTarget);
  });
  
  // Auto-save flashcards to Wayground in background (will update status when done)
  autoSaveFlashcards(flashcards, setTitle);
}

/**
 * Update save status UI for questions footer
 * @param {boolean} saved - Whether save completed successfully
 */
/**
 * Update save status UI for questions footer
 * @param {boolean} saved - Whether save completed successfully
 * @param {string|null} warning - Optional warning message (e.g., PDF too large)
 */
function updateQuestionsSaveStatus(saved, warning = null) {
  const statusText = document.getElementById('saveStatusText');
  const statusLabel = statusText?.querySelector('.status-label');
  const copyBtn = document.getElementById('copyQuestionsBtn');
  const editBtn = document.getElementById('editBtn');
  const viewBtn = document.getElementById('viewBtn');
  
  if (statusText) {
    statusText.classList.remove('saving');
    statusText.classList.add('saved');
    
    // Show warning style if there's a warning
    if (warning) {
      statusText.classList.add('has-warning');
    }
  }
  
  if (statusLabel) {
    if (warning) {
      // Truncate long warnings for display, show full on hover
      const displayWarning = warning.length > 50 ? warning.substring(0, 47) + '...' : warning;
      statusLabel.textContent = displayWarning;
      statusLabel.title = warning; // Show full message on hover
    } else {
      statusLabel.textContent = saved ? 'Saved to your library!' : 'Save failed - try again';
    }
  }
  
  // Enable buttons
  if (copyBtn) copyBtn.disabled = false;
  if (editBtn) editBtn.disabled = !saved; // Only enable if save succeeded
  if (viewBtn) viewBtn.disabled = !saved;
}

/**
 * Update save status UI for flashcards footer
 * @param {boolean} saved - Whether save completed successfully
 * @param {string|null} warning - Optional warning message for partial success
 */
function updateFlashcardsSaveStatus(saved, warning = null) {
  const statusText = document.getElementById('flashcardSaveStatusText');
  const statusLabel = statusText?.querySelector('.status-label');
  const copyBtn = document.getElementById('copyFlashcardsBtn');
  const editBtn = document.getElementById('flashcardEditBtn');
  const viewBtn = document.getElementById('flashcardViewBtn');
  
  if (statusText) {
    statusText.classList.remove('saving');
    statusText.classList.add('saved');
    
    // Show warning style if there's a warning
    if (warning) {
      statusText.classList.add('has-warning');
    }
  }
  
  if (statusLabel) {
    if (warning) {
      statusLabel.textContent = warning;
      statusLabel.title = warning; // Show full message on hover
    } else {
      statusLabel.textContent = saved ? 'Saved to your library!' : 'Save failed - try again';
    }
  }
  
  // Enable buttons
  if (copyBtn) copyBtn.disabled = false;
  if (editBtn) editBtn.disabled = !saved; // Only enable if save succeeded
  if (viewBtn) viewBtn.disabled = !saved;
}

/**
 * Auto-save questions to Wayground when generation finishes
 * Includes timeout to prevent hanging indefinitely
 */
async function autoSaveQuestions(questions, quizTitle) {
  try {
    const exportData = state.getExportData();
    
    debugLog('Auto-saving questions to Wayground...');
    
    const saveMessage = {
      action: 'saveToWayground',
      questions: questions,
      quizTitle: quizTitle,
      videoInfo: exportData.videoInfo,
      contentInfo: exportData.contentInfo,
      subject: exportData.subject,
      gradeLevel: exportData.gradeLevel,
      activityType: exportData.activityType
    };
    
    // Include passageText if available (for selected text / ChatGPT passage exports)
    if (exportData.passageText) {
      saveMessage.passageText = exportData.passageText;
    }
    
    const response = await sendMessageWithTimeout(saveMessage);
    
    if (response?.success && response?.quizId && response?.versionId) {
      state.setSavedQuiz(response.quizId, response.versionId);
      debugLog('Quiz auto-saved:', response.quizId);
      trackEvent('content_auto_saved', { activity_type: state.activityType, item_count: questions.length });
      // Pass pdfWarning if PDF was too large and URL embed was used instead
      updateQuestionsSaveStatus(true, response.pdfWarning || null);
    } else {
      errorLog('Auto-save failed:', response?.error);
      trackEvent('content_auto_save_failed', { activity_type: state.activityType });
      updateQuestionsSaveStatus(false);
    }
  } catch (error) {
    errorLog('Auto-save error:', error);
    trackEvent('content_auto_save_failed', { activity_type: state.activityType });
    updateQuestionsSaveStatus(false);
  }
}

/**
 * Auto-save flashcards to Wayground when generation finishes
 * Includes timeout to prevent hanging indefinitely
 */
async function autoSaveFlashcards(flashcards, setTitle) {
  try {
    const exportData = state.getExportData();
    
    debugLog('Auto-saving flashcards to Wayground...');
    
    const response = await sendMessageWithTimeout({
      action: 'saveFlashcardsToWayground',
      flashcards: flashcards,
      setTitle: setTitle,
      subject: exportData.subject || 'Science',
      gradeLevel: exportData.gradeLevel || 'Middle School'
    });
    
    if (response?.success && response?.quizId && response?.versionId) {
      state.setSavedQuiz(response.quizId, response.versionId);
      debugLog('Flashcards auto-saved:', response.quizId);
      trackEvent('content_auto_saved', { activity_type: 'flashcard', item_count: flashcards.length });
      // Pass warning if some flashcards failed to upload
      updateFlashcardsSaveStatus(true, response.warning || null);
    } else {
      errorLog('Auto-save flashcards failed:', response?.error);
      trackEvent('content_auto_save_failed', { activity_type: 'flashcard' });
      updateFlashcardsSaveStatus(false);
    }
  } catch (error) {
    errorLog('Auto-save flashcards error:', error);
    trackEvent('content_auto_save_failed', { activity_type: 'flashcard' });
    updateFlashcardsSaveStatus(false);
  }
}

/**
 * Publish saved quiz and open on Wayground
 */
async function handlePublishAndOpen(btn) {
  const savedQuiz = state.savedQuiz;

  if (!savedQuiz?.quizId) {
    alert('Quiz not saved yet. Please wait a moment and try again.');
    return;
  }

  trackEvent('view_on_wayground_clicked', {
    activity_type: state.activityType,
    item_count: state.generated?.questions?.length || state.generated?.flashcards?.length
  });

  const originalContent = btn.innerHTML;
  btn.innerHTML = '<span class="btn-loading">Publishing...</span>';
  btn.disabled = true;

  try {
    // Publish the saved quiz
    const response = await chrome.runtime.sendMessage({
      action: 'publishQuiz',
      quizId: savedQuiz.quizId,
      versionId: savedQuiz.versionId
    });

    if (response?.error) {
      throw new Error(response.error);
    }

    trackEvent('publish_completed', { activity_type: state.activityType });

    // Open the quiz page
    chrome.tabs.create({ url: `${getWaygroundBase()}/admin/quiz/${savedQuiz.quizId}` });

    btn.innerHTML = originalContent;
    btn.disabled = false;
  } catch (error) {
    errorLog('Publish error:', error);
    trackEvent('publish_failed', { activity_type: state.activityType });
    btn.innerHTML = originalContent;
    btn.disabled = false;
    
    let errorMsg = error.message || 'Unknown error';
    if (!navigator.onLine) {
      errorMsg = 'You appear to be offline. Please check your connection.';
    } else if (errorMsg.includes('401') || errorMsg.includes('auth')) {
      errorMsg = 'Session expired. Please sign in to Wayground again.';
    }
    alert('Failed to publish: ' + errorMsg);
  }
}

/**
 * Open quiz edit page (already saved, no API call needed)
 */
function handleOpenEdit(btn) {
  const savedQuiz = state.savedQuiz;

  if (!savedQuiz?.quizId) {
    alert('Quiz not saved yet. Please wait a moment and try again.');
    return;
  }

  trackEvent('edit_clicked', { activity_type: state.activityType });
  // Just open the edit page - quiz is already saved
  chrome.tabs.create({ url: `${getWaygroundBase()}/admin/quiz/${savedQuiz.quizId}/edit` });
}

/**
 * Copy questions with visual feedback (tick icon + "Copied" text for 1.5 seconds)
 */
async function handleCopyQuestionsWithFeedback(btn, questions, quizTitle, dokLevels) {
  trackEvent('copy_clicked', { activity_type: state.activityType, item_count: questions.length });

  const copyIcon = btn.querySelector('.copy-icon');
  const checkIcon = btn.querySelector('.check-icon');
  const copyText = btn.querySelector('.copy-text');

  // Perform copy
  await handleCopyQuestions(questions, quizTitle, dokLevels);

  // Show tick icon and "Copied" text
  if (copyIcon && checkIcon) {
    copyIcon.style.display = 'none';
    checkIcon.style.display = 'block';
    if (copyText) copyText.textContent = 'Copied';

    // Clear any existing timeout for this button
    const existingTimeout = copyFeedbackTimeouts.get(btn);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    // Revert after 1.5 seconds
    const timeoutId = setTimeout(() => {
      copyIcon.style.display = 'block';
      checkIcon.style.display = 'none';
      if (copyText) copyText.textContent = 'Copy';
      copyFeedbackTimeouts.delete(btn);
    }, 1500);

    copyFeedbackTimeouts.set(btn, timeoutId);
  }
}

/**
 * Copy flashcards with visual feedback (tick icon + "Copied" text for 1.5 seconds)
 */
async function handleCopyFlashcardsWithFeedback(btn, flashcards, setTitle) {
  trackEvent('copy_clicked', { activity_type: 'flashcard', item_count: flashcards.length });

  const copyIcon = btn.querySelector('.copy-icon');
  const checkIcon = btn.querySelector('.check-icon');
  const copyText = btn.querySelector('.copy-text');

  // Perform copy
  await handleCopyFlashcards(flashcards, setTitle);

  // Show tick icon and "Copied" text
  if (copyIcon && checkIcon) {
    copyIcon.style.display = 'none';
    checkIcon.style.display = 'block';
    if (copyText) copyText.textContent = 'Copied';

    // Clear any existing timeout for this button
    const existingTimeout = copyFeedbackTimeouts.get(btn);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    // Revert after 1.5 seconds
    const timeoutId = setTimeout(() => {
      copyIcon.style.display = 'block';
      checkIcon.style.display = 'none';
      if (copyText) copyText.textContent = 'Copy';
      copyFeedbackTimeouts.delete(btn);
    }, 1500);

    copyFeedbackTimeouts.set(btn, timeoutId);
  }
}

/**
 * Copy questions to clipboard
 */
async function handleCopyQuestions(questions, quizTitle, dokLevels) {
  const btn = document.getElementById('copyQuestionsBtn');
  const dokArray = Array.isArray(dokLevels) ? dokLevels : [dokLevels];
  const questionCount = questions.length;
  const isMultipleChoice = questions.some(q => q.options && q.options.length > 0);
  
  // Format as HTML for rich text pasting
  let html = `<h1 style="font-size: 24px; margin-bottom: 8px;">${quizTitle || 'Generated Questions'}</h1>`;
  html += `<p style="font-size: 14px; color: #666; margin-bottom: 16px;"><strong>${questionCount} Questions</strong></p>`;
  html += `<hr style="border: none; border-top: 1px solid #ccc; margin: 16px 0;">`;
  
  questions.forEach((q, i) => {
    const qDok = q.dok_level || dokArray[0];
    html += `<h3 style="font-size: 16px; margin: 16px 0 8px 0;">Question ${i + 1}${qDok ? ` <span style="background: #22c55e; color: white; padding: 2px 8px; border-radius: 4px; font-size: 12px; margin-left: 8px;">${qDok}</span>` : ''}</h3>`;
    html += `<p style="font-size: 14px; margin-bottom: 12px;">${q.question}</p>`;
    
    if (q.timestamp) {
      html += `<p style="font-size: 12px; color: #666; font-style: italic; margin-bottom: 8px;">⏱ Timestamp: ${q.timestamp}</p>`;
    }
    
    if (q.type === 'fib') {
      html += `<p style="font-size: 14px; margin-bottom: 8px;"><strong>Answer:</strong> ${q.correct_answer || q.answer || ''}</p>`;
    } else if (q.options && q.options.length > 0) {
      html += `<div style="margin-left: 16px; margin-bottom: 12px;">`;
      q.options.forEach((opt, j) => {
        const isCorrect = opt === q.correct_answer;
        const letter = String.fromCharCode(65 + j);
        const style = isCorrect
          ? 'background: #dcfce7; padding: 8px 12px; border-radius: 4px; margin-bottom: 4px; border-left: 3px solid #22c55e;'
          : 'padding: 8px 12px; margin-bottom: 4px;';
        html += `<p style="${style}">${letter}. ${opt}${isCorrect ? ' ✓' : ''}</p>`;
      });
      html += `</div>`;
      html += `<p style="font-size: 14px; margin-bottom: 8px;"><strong>Correct Answer:</strong> ${q.correct_answer}</p>`;
    }
    
    html += `<hr style="border: none; border-top: 1px solid #eee; margin: 16px 0;">`;
  });
  
  // Plain text fallback
  let plainText = `${quizTitle || 'Generated Questions'}\n\n${questionCount} Questions\n\n`;
  questions.forEach((q, i) => {
    const qDok = q.dok_level || dokArray[0];
    plainText += `Question ${i + 1}${qDok ? ` (${qDok})` : ''}\n${q.question}\n\n`;
    
    if (q.timestamp) {
      plainText += `Timestamp: ${q.timestamp}\n\n`;
    }
    
    if (q.type === 'fib') {
      plainText += `Answer: ${q.correct_answer || q.answer || ''}\n`;
    } else if (q.options && q.options.length > 0) {
      q.options.forEach((opt, j) => {
        const isCorrect = opt === q.correct_answer;
        const letter = String.fromCharCode(65 + j);
        plainText += `${letter}. ${opt}${isCorrect ? ' ✓' : ''}\n`;
      });
      plainText += `\nCorrect Answer: ${q.correct_answer}\n`;
    }
    plainText += '\n---\n\n';
  });
  
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' })
      })
    ]);
    // Success - feedback handled by caller
  } catch (error) {
    errorLog('Copy error:', error);
    try {
      await navigator.clipboard.writeText(plainText);
      // Success - feedback handled by caller
    } catch (e) {
      alert('Failed to copy to clipboard');
    }
  }
}

/**
 * Copy flashcards to clipboard
 */
async function handleCopyFlashcards(flashcards, setTitle) {
  const btn = document.getElementById('copyFlashcardsBtn');
  
  let html = `<h1 style="font-size: 24px; margin-bottom: 8px;">${setTitle || 'Flashcard Set'}</h1>`;
  html += `<p style="font-size: 14px; color: #666; margin-bottom: 16px;"><strong>${flashcards.length} Flashcards</strong></p>`;
  html += `<hr style="border: none; border-top: 1px solid #ccc; margin: 16px 0;">`;
  
  flashcards.forEach((card, i) => {
    html += `<div style="margin-bottom: 24px; padding: 16px; background: #f9f9f9; border-radius: 8px;">`;
    html += `<h3 style="font-size: 16px; margin: 0 0 8px 0;">Card ${i + 1}</h3>`;
    html += `<p style="margin: 8px 0;"><strong>Front:</strong> ${escapeHtml(card.front)}</p>`;
    html += `<p style="margin: 8px 0;"><strong>Back:</strong> ${escapeHtml(card.back)}</p>`;
    html += `</div>`;
  });
  
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([flashcards.map((c, i) => `Card ${i+1}:\nFront: ${c.front}\nBack: ${c.back}`).join('\n\n')], { type: 'text/plain' })
      })
    ]);
    // Success - feedback handled by caller
  } catch (error) {
    errorLog('Flashcard copy error:', error);
    alert('Failed to copy to clipboard');
  }
}

