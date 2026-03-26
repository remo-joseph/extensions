// Main UI renderer - consolidates the 5 duplicated UI functions into one

import { state } from '../state.js';
import { buildGenerationForm, getFormValues, attachPillListeners } from './form-builder.js';
import { buildActivitySelectionHTML, buildConsentViewHTML, buildStreamingLoaderHTML, buildErrorHTML, buildNoContentHTML, buildSignInHTML, buildPresentationFormHTML } from './templates.js';
import { createStreamingConnection, createStreamingHandler, addQuestionToStreamingUI, addFlashcardToStreamingUI, finalizeQuestionsStreamingUI, finalizeFlashcardsStreamingUI, initLottieLoader, destroyLottieLoader, resizeExtension } from '../streaming.js';
import { ACTIVITY_TYPES, STORAGE_KEYS, PDF_ORIGINS } from '../../shared/constants.js';
import { getWaygroundBase } from '../../shared/config.js';
import { debugLog, errorLog } from '../../shared/debug.js';
import { trackEvent, categorizeError } from '../../shared/analytics.js';

// =============================================================================
// Google Form Auto-Import Flow
// =============================================================================

/**
 * Auto-import questions from Google Form (skips activity selection and form)
 * @param {HTMLElement} contentEl - The content container element
 */
export async function renderGoogleFormImport(contentEl) {
  const { currentTab, formState } = state;
  
  // Set activity type to assessment for Google Forms import
  state.setActivityType(ACTIVITY_TYPES.ASSESSMENT);
  
  // Check for offline status
  if (!navigator.onLine) {
    renderError(contentEl, 'You appear to be offline. Please check your internet connection and try again.');
    return;
  }
  
  // Show streaming UI immediately with a loading state
  renderStreamingUI(contentEl, {
    expectedCount: 'Automatic',
    activityType: ACTIVITY_TYPES.ASSESSMENT,
    videoInfo: null,
    contentInfo: null,
    dokLevels: [],
    isMultipleChoice: true,
    isGoogleFormImport: true // Flag to hide back button on output
  });
  
  try {
    // Get Google Form content
    const contentInfo = await getGoogleFormContent(currentTab);
    
    // Start streaming generation
    const connection = createStreamingConnection();

    // Track connection and generation state
    let generationComplete = false;
    let isConnected = true;

    // Attach disconnect handler - cleans up streaming state and shows error UI
    connection.port.onDisconnect.addListener(() => {
      isConnected = false;
      debugLog('Port disconnected');
      if (!generationComplete) {
        const errorMsg = chrome.runtime.lastError?.message || 'Connection lost';
        errorLog('Unexpected disconnect:', errorMsg);
        // Clear streaming state to ensure clean slate for retry
        state.clearStreamingState();
        renderError(contentEl, 'Connection to the extension was lost. This can happen if Chrome restarted the background process. Please try again.');
      }
    });

    // Check if connection was immediately lost
    if (!isConnected) {
      errorLog('Port disconnected immediately after creation');
      renderError(contentEl, 'Failed to connect to the extension. Please try again.');
      return;
    }

    connection.port.onMessage.addListener(createStreamingHandler({
      onQuestion: addQuestionToStreamingUI,
      onFlashcard: addFlashcardToStreamingUI,
      onDone: (message) => {
        generationComplete = true;
        if (message.isFlashcard) {
          finalizeFlashcardsStreamingUI(message.flashcards, message.setTitle);
        } else {
          finalizeQuestionsStreamingUI(message.questions, message.quizTitle, message.passageText);
        }
      },
      onError: (error) => {
        generationComplete = true;
        renderError(contentEl, error);
      },
      onNoContent: (message) => {
        generationComplete = true;
        renderNoContent(contentEl, message);
      }
    }));
    
    // Start generation with googleForm source context (triggers import prompt)
    connection.startGeneration({
      option: 'review',
      questionTypes: ['mcq'], // Default to MCQ, import will detect actual types
      dokLevels: [],
      questionCount: 'Automatic', // Import all questions from the form
      gradeLevel: formState.gradeLevel,
      subject: formState.subject,
      videoInfo: null,
      contentInfo,
      customInstructions: '',
      activityType: ACTIVITY_TYPES.ASSESSMENT,
      sourceContext: 'googleForm' // This triggers the import prompt in streaming.js
    });
    
  } catch (error) {
    errorLog('Google Form import error:', error);
    
    let userMessage = error.message || 'Failed to import questions from Google Form. Please try again.';
    const errorLower = (error.message || '').toLowerCase();
    
    if (!navigator.onLine || errorLower.includes('network') || errorLower.includes('failed to fetch')) {
      userMessage = 'Network error. Please check your internet connection and try again.';
    } else if (errorLower.includes('timeout') || errorLower.includes('timed out')) {
      userMessage = 'Import timed out. The form may be too large — try again later.';
    } else if (errorLower.includes('401') || errorLower.includes('unauthorized') || errorLower.includes('auth')) {
      userMessage = 'Your session may have expired. Please sign in to Wayground again and retry.';
    } else if (errorLower.includes('cancelled')) {
      userMessage = 'Google authorization was cancelled. Please try again and complete the authorization.';
    }
    
    renderError(contentEl, userMessage);
  }
}

/**
 * Get Google Form content (similar to getGoogleDocContent but specific to forms)
 */
async function getGoogleFormContent(tab) {
  const userId = state.user?.id;
  const url = tab.url;
  
  // Get Google access token (with OAuth fallback if needed)
  const tokenResult = await chrome.runtime.sendMessage({
    action: 'getGoogleAccessTokenWithOAuth',
    userId
  });

  if (!tokenResult.success) {
    const errorMsg = tokenResult.error || 'Failed to get Google access token';
    if (errorMsg.includes('cancelled')) {
      throw new Error('Google authorization was cancelled. Please try again and complete the authorization.');
    }
    if (errorMsg.includes('timed out')) {
      throw new Error('Google authorization timed out. Please try again.');
    }
    throw new Error(errorMsg);
  }
  
  const accessToken = typeof tokenResult.data?.data === 'string' 
    ? tokenResult.data.data 
    : (tokenResult.data?.data?.accessToken || tokenResult.data?.accessToken);
  
  if (!accessToken) {
    throw new Error('No Google access token found');
  }
  
  // Validate token
  const validateResult = await chrome.runtime.sendMessage({
    action: 'validateGoogleToken',
    accessToken
  });
  
  if (!validateResult.valid) {
    throw new Error('Google access token is invalid or expired');
  }
  
  // Extract file ID from URL
  // Forms URLs can be: /forms/d/FILE_ID/... or /forms/FILE_ID/...
  let fileId = null;
  const standardMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (standardMatch) {
    fileId = standardMatch[1];
  } else {
    // Forms can also have /forms/FILE_ID/viewform pattern
    const formsMatch = url.match(/\/forms\/([a-zA-Z0-9_-]+)/);
    if (formsMatch && formsMatch[1] !== 'd') {
      fileId = formsMatch[1];
    }
  }
  
  if (!fileId) {
    throw new Error('Could not extract form ID from URL');
  }
  
  // Get content via background (forms use 'form' docType)
  const contentResult = await chrome.runtime.sendMessage({
    action: 'getGoogleDocContent',
    accessToken,
    fileId,
    docType: 'form'
  });
  
  if (!contentResult.success) {
    throw new Error(contentResult.error || 'Failed to fetch form content');
  }
  
  if (!contentResult.content || contentResult.content.trim().length < 20) {
    throw new Error('This form doesn\'t contain enough content to import. Please try a form with questions.');
  }
  
  return {
    title: contentResult.title || tab.title || 'Google Form',
    content: contentResult.content,
    url: tab.url,
    siteName: 'Google Form',
    subject: state.formState.subject,
    gradeLevel: state.formState.gradeLevel
  };
}

// Store cleanup function for pill listeners
let pillCleanupFn = null;

/**
 * Render the activity type selection screen
 */
export function renderActivitySelection(contentEl, pageType, sourceInfo = null) {
  const isYouTube = pageType === 'youtube' || pageType === 'edpuzzle';
  const tabUrl = state.currentTab?.url || null;
  
  contentEl.innerHTML = buildActivitySelectionHTML(pageType, sourceInfo, tabUrl);
  
  // Ensure extension has enough height for activity selection
  resizeExtension(400);
  
  // Add click handlers for activity cards — show consent view first
  contentEl.querySelectorAll('.activity-card').forEach(card => {
    card.addEventListener('click', () => {
      const activityType = card.getAttribute('data-activity');

      // Video only available on YouTube
      if (activityType === 'video' && !isYouTube) {
        return;
      }

      trackEvent('activity_selected', {
        activity_type: activityType,
        page_type: pageType,
        source_context: sourceInfo ? 'selection' : pageType
      });

      // Show consent confirmation view
      renderConsentView(contentEl, activityType, pageType, sourceInfo);
    });
  });
}

/**
 * Render the consent confirmation view (Step 2)
 * User must check the checkbox before proceeding.
 */
function renderConsentView(contentEl, activityType, pageType, sourceInfo) {
  contentEl.innerHTML = buildConsentViewHTML(activityType);

  const checkbox = document.getElementById('consentCheckbox');
  const confirmBtn = document.getElementById('consentConfirmBtn');
  const cancelBtn = document.getElementById('consentCancelBtn');

  // Enable/disable confirm button based on checkbox
  checkbox?.addEventListener('change', () => {
    if (confirmBtn) {
      confirmBtn.disabled = !checkbox.checked;
    }
  });

  // Cancel — return to activity selection (Step 1)
  cancelBtn?.addEventListener('click', () => {
    renderActivitySelection(contentEl, pageType, sourceInfo);
  });

  // Confirm & Run — proceed with the original flow
  confirmBtn?.addEventListener('click', () => {
    if (!checkbox?.checked) return;

    // Presentation gets its own form (not the generation form)
    if (activityType === ACTIVITY_TYPES.PRESENTATION) {
      state.setActivityType(activityType);
      renderPresentationForm(contentEl);
      return;
    }

    state.setActivityType(activityType);
    renderGenerationForm(contentEl);
  });
}

/**
 * Render the main generation form with activity tabs
 */
export function renderGenerationForm(contentEl) {
  const { pageType, activityType, selectedTextData, currentTab } = state;
  const isYouTube = pageType === 'youtube';
  
  // Determine what to show based on activity type
  const isFlashcard = activityType === ACTIVITY_TYPES.FLASHCARD;
  const isPassage = activityType === ACTIVITY_TYPES.PASSAGE;
  const isVideo = activityType === ACTIVITY_TYPES.VIDEO;
  const isAssessment = activityType === ACTIVITY_TYPES.ASSESSMENT;
  
  // Determine which form elements to show
  const showQuestionTypes = isAssessment || isVideo || isPassage;
  const showDOK = isAssessment || isPassage;
  const showCustomInstructions = isAssessment || isVideo || isPassage;
  
  // Render form with format header + back button
  contentEl.innerHTML = buildGenerationForm({
    activityType,
    showBackBtn: true,
    showQuestionTypes,
    showDOK,
    showCustomInstructions,
    selectedSubject: state.formState.subject,
    selectedGrade: state.formState.gradeLevel,
    selectedCount: state.formState.questionCount,
    selectedQuestionTypes: state.formState.questionTypes,
    selectedDOKs: state.formState.dokLevels
  });
  
  // Ensure extension has enough height for the form
  resizeExtension(580);
  
  // Clean up previous pill listeners if any
  if (pillCleanupFn) {
    pillCleanupFn();
    pillCleanupFn = null;
  }
  
  // Attach pill listeners and store cleanup function
  pillCleanupFn = attachPillListeners(
    (types) => state.updateFormState({ questionTypes: types }),
    (doks) => state.updateFormState({ dokLevels: doks })
  );
  
  // Back button — return to activity selection
  document.getElementById('contentBackBtn')?.addEventListener('click', () => {
    if (pillCleanupFn) {
      pillCleanupFn();
      pillCleanupFn = null;
    }
    renderActivitySelection(contentEl);
  });
  
  // Create button
  document.getElementById('createQuestionsBtn')?.addEventListener('click', () => {
    handleCreateClick(contentEl);
  });
}

/**
 * Ensure PDF host permissions are granted (required for PDF download + content script).
 * Must be called within a user gesture context (click handler).
 * @returns {Promise<boolean>} true if permission is granted
 */
async function ensurePdfPermission() {
  try {
    const already = await chrome.permissions.contains({ origins: PDF_ORIGINS });
    if (already) return true;

    // Request permission — Chrome shows a dialog to the user
    const granted = await chrome.permissions.request({ origins: PDF_ORIGINS });

    if (granted) {
      // Tell background to register the PDF content script for future page visits
      chrome.runtime.sendMessage({ action: 'registerPdfContentScript' }).catch(() => {});
      debugLog('PDF host permissions granted by user');
    }

    return granted;
  } catch (error) {
    errorLog('PDF permission request error:', error);
    return false;
  }
}

/**
 * Handle the create button click
 */
async function handleCreateClick(contentEl) {
  const btn = document.getElementById('createQuestionsBtn');
  const { pageType, activityType, selectedTextData, currentTab } = state;
  
  btn.innerHTML = 'Generating...';
  btn.disabled = true;

  // Check for offline status
  if (!navigator.onLine) {
    btn.innerHTML = 'Generate';
    btn.disabled = false;
    renderError(contentEl, 'You appear to be offline. Please check your internet connection and try again.');
    return;
  }

  // Get form values
  const formValues = getFormValues();
  state.updateFormState(formValues);

  // Basic validation
  const isFlashcard = activityType === ACTIVITY_TYPES.FLASHCARD;
  if (!isFlashcard && (!formValues.questionTypes || formValues.questionTypes.length === 0)) {
    btn.innerHTML = 'Generate';
    btn.disabled = false;
    renderError(contentEl, 'Please select at least one question type.');
    return;
  }

  if (!formValues.subject || !formValues.gradeLevel) {
    btn.innerHTML = 'Generate';
    btn.disabled = false;
    renderError(contentEl, 'Please select a subject and grade level.');
    return;
  }

  // Save subject/grade preferences for future sessions
  try {
    await chrome.storage.local.set({
      [STORAGE_KEYS.USER_PREF_SUBJECT]: formValues.subject,
      [STORAGE_KEYS.USER_PREF_GRADE]: formValues.gradeLevel
    });
  } catch (error) {
    errorLog('Error saving preferences:', error);
  }

  // Track generation configured
  trackEvent('generation_configured', {
    activity_type: activityType,
    subject: formValues.subject,
    grade_level: formValues.gradeLevel,
    question_count: String(formValues.questionCount),
    question_types: (formValues.questionTypes || []).join(','),
    dok_levels: (formValues.dokLevels || []).join(','),
    has_custom_instructions: !!formValues.customInstructions,
    source_context: selectedTextData?.source === 'chatgpt' ? 'chatgpt' : (selectedTextData ? 'selectedText' : pageType)
  });

  // Determine question option based on selected types
  let selectedOption = 'review';
  if (!formValues.questionTypes.includes('automatic') && formValues.questionTypes.includes('open') && !formValues.questionTypes.includes('mcq')) {
    selectedOption = 'intro';
  }
  
  try {
    // Build content/video info based on page type
    let videoInfo = null;
    let contentInfo = null;
    
    if (selectedTextData) {
      // Selected text flow
      contentInfo = {
        title: selectedTextData.excerpt || 'Selected text',
        content: selectedTextData.text,
        url: selectedTextData.url || '',
        siteName: 'Selected Text',
        subject: formValues.subject,
        gradeLevel: formValues.gradeLevel
      };
    } else if (pageType === 'youtube') {
      // YouTube flow
      videoInfo = await getYouTubeVideoInfo(currentTab);
    } else if (pageType === 'edpuzzle') {
      // Edpuzzle flow — try YouTube extraction first, fall back to webpage extraction
      try {
        videoInfo = await getEdpuzzleVideoInfo(currentTab);
      } catch {
        // Non-YouTube Edpuzzle video — fall back to webpage content extraction
        videoInfo = null;
      }
      if (!videoInfo) {
        btn.innerHTML = 'Extracting content...';
        contentInfo = await extractPageContent(currentTab);
      }
    } else if (pageType === 'google-workspace') {
      // Google Docs/Slides flow
      btn.innerHTML = 'Connecting to Google...';
      contentInfo = await getGoogleDocContent(currentTab);
    } else if (pageType === 'pdf') {
      // Request PDF host permission if not already granted
      // (needed for PDF download in passage export + enables floating button on future visits)
      btn.innerHTML = 'Checking permissions...';
      const pdfPermGranted = await ensurePdfPermission();
      if (!pdfPermGranted) {
        btn.innerHTML = 'Generate';
        btn.disabled = false;
        renderError(contentEl, 'PDF access permission is required to generate from PDF files. Please try again and allow the permission when prompted.');
        return;
      }
      // PDF flow - no content extraction, send URL to backend via files array
      contentInfo = {
        title: (currentTab.title || 'PDF Document').replace(/\.pdf$/i, ''),
        content: null,
        pdfUrl: currentTab.url,
        url: currentTab.url,
        siteName: 'PDF Document'
      };
    } else {
      // Webpage flow - extract content
      btn.innerHTML = 'Extracting content...';
      contentInfo = await extractPageContent(currentTab);
    }
    
    // Show streaming UI
    renderStreamingUI(contentEl, {
      expectedCount: formValues.questionCount,
      activityType,
      videoInfo,
      contentInfo,
      dokLevels: formValues.dokLevels,
      isMultipleChoice: formValues.questionTypes.includes('mcq')
    });
    
    // Start streaming generation
    const connection = createStreamingConnection();

    // Track connection and generation state
    let generationComplete = false;
    let isConnected = true;

    // IMPORTANT: Attach disconnect handler IMMEDIATELY after port creation
    // to catch any disconnects that happen before generation starts
    connection.port.onDisconnect.addListener(() => {
      isConnected = false;
      debugLog('Port disconnected');
      // If generation didn't complete, show recovery UI
      if (!generationComplete) {
        const errorMsg = chrome.runtime.lastError?.message || 'Connection lost';
        errorLog('Unexpected disconnect:', errorMsg);
        // Clear streaming state to ensure clean slate for retry
        state.clearStreamingState();
        renderError(contentEl, 'Connection to the extension was lost. This can happen if Chrome restarted the background process. Please try again.');
      }
    });

    // Check if connection was immediately lost (rare but possible)
    if (!isConnected) {
      errorLog('Port disconnected immediately after creation');
      renderError(contentEl, 'Failed to connect to the extension. Please try again.');
      return;
    }

    connection.port.onMessage.addListener(createStreamingHandler({
      onQuestion: addQuestionToStreamingUI,
      onFlashcard: addFlashcardToStreamingUI,
      onDone: (message) => {
        generationComplete = true;
        if (message.isFlashcard) {
          finalizeFlashcardsStreamingUI(message.flashcards, message.setTitle);
        } else {
          finalizeQuestionsStreamingUI(message.questions, message.quizTitle, message.passageText);
        }
      },
      onError: (error) => {
        generationComplete = true;
        renderError(contentEl, error);
      },
      onNoContent: (message) => {
        generationComplete = true;
        renderNoContent(contentEl, message);
      }
    }));
    
    // Determine source context for prompt
    let sourceContext = 'webpage';
    if (selectedTextData?.source === 'chatgpt') {
      // ChatGPT responses are stored as selectedTextData with source: 'chatgpt'
      sourceContext = 'chatgpt';
    } else if (selectedTextData) {
      sourceContext = 'selectedText';
    } else if (pageType === 'youtube') {
      sourceContext = 'youtube';
    } else if (pageType === 'edpuzzle') {
      // Edpuzzle uses YouTube videos, so treat as YouTube source
      sourceContext = 'youtube';
    } else if (pageType === 'google-workspace') {
      sourceContext = 'googleWorkspace';
    } else if (pageType === 'chatgpt') {
      sourceContext = 'chatgpt';
    } else if (pageType === 'pdf') {
      sourceContext = 'pdf';
    }

    // Start generation
    connection.startGeneration({
      option: selectedOption,
      questionTypes: formValues.questionTypes,
      dokLevels: formValues.dokLevels,
      questionCount: formValues.questionCount,
      gradeLevel: formValues.gradeLevel,
      subject: formValues.subject,
      videoInfo,
      contentInfo,
      customInstructions: formValues.customInstructions,
      activityType,
      sourceContext
    });
    
  } catch (error) {
    errorLog('Generation error:', error);
    trackEvent('generation_failed', { error_type: categorizeError(error.message), activity_type: activityType });

    // Provide user-friendly error messages based on error type
    let userMessage = error.message || 'Failed to generate questions. Please try again.';

    // Check for common error patterns and provide better messages
    const errorLower = (error.message || '').toLowerCase();

    if (!navigator.onLine || errorLower.includes('network') || errorLower.includes('failed to fetch')) {
      userMessage = 'Network error. Please check your internet connection and try again.';
    } else if (errorLower.includes('timeout') || errorLower.includes('timed out')) {
      userMessage = 'Generation timed out. Try selecting less content or try again later.';
    } else if (errorLower.includes('401') || errorLower.includes('unauthorized') || errorLower.includes('auth')) {
      userMessage = 'Your session may have expired. Please sign in to Wayground again and retry.';
    } else if (errorLower.includes('429') || errorLower.includes('rate limit')) {
      userMessage = 'Too many requests. Please wait a moment and try again.';
    } else if (errorLower.includes('500') || errorLower.includes('server error')) {
      userMessage = 'Server error. Please try again in a few moments.';
    }

    renderError(contentEl, userMessage);
  }
}

/**
 * Render streaming/loading UI
 */
export function renderStreamingUI(contentEl, config) {
  const {
    expectedCount,
    activityType,
    videoInfo,
    contentInfo,
    dokLevels,
    isMultipleChoice,
    isGoogleFormImport = false
  } = config;
  
  const isFlashcard = activityType === ACTIVITY_TYPES.FLASHCARD;
  const itemLabel = isFlashcard ? 'flashcards' : 'questions';
  
  contentEl.innerHTML = buildStreamingLoaderHTML(expectedCount, itemLabel);
  
  // Initialize the Lottie loader animation
  initLottieLoader();
  
  // Minimize extension during loading (50% smaller)
  resizeExtension(300);
  
  // Store streaming state (header will be shown when questions start streaming)
  state.setStreamingState({
    questions: [],
    flashcards: [],
    expectedCount,
    isMultipleChoice,
    isFlashcard,
    videoInfo,
    contentInfo,
    dokLevels,
    isGoogleFormImport,
    activityType,
    questionsReceived: false
  });
}

/**
 * Render error UI
 */
export function renderError(contentEl, errorMessage) {
  // Destroy Lottie animation if still running
  destroyLottieLoader();
  
  contentEl.innerHTML = buildErrorHTML(errorMessage);
  
  document.getElementById('retryBtn')?.addEventListener('click', () => {
    location.reload();
  });
  
  document.getElementById('backBtn')?.addEventListener('click', () => {
    location.reload();
  });
}

/**
 * Render no content UI
 */
export function renderNoContent(contentEl, message) {
  // Destroy Lottie animation if still running
  destroyLottieLoader();
  
  contentEl.innerHTML = buildNoContentHTML(message);
  
  document.getElementById('backBtn')?.addEventListener('click', () => {
    location.reload();
  });
}

/**
 * Render sign in wall
 */
export function renderSignIn(contentEl, errorMsg = null) {
  contentEl.innerHTML = buildSignInHTML(errorMsg);
  
  const originalTabId = state.currentTab?.id;
  
  document.getElementById('signInBtn')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({
      action: 'openSignInTab',
      originalTabId,
      path: '/login'
    });
  });

  document.getElementById('signUpBtn')?.addEventListener('click', () => {
    chrome.runtime.sendMessage({
      action: 'openSignInTab',
      originalTabId,
      path: '/signup'
    });
  });
}

/**
 * Trigger direct import for Google Forms
 * Skips activity selection and form, goes straight to generation with default values
 */
export async function triggerGoogleFormsImport(contentEl) {
  const { currentTab } = state;
  
  // Set activity type to assessment
  state.setActivityType(ACTIVITY_TYPES.ASSESSMENT);
  
  // Use default values
  const defaultSubject = state.formState.subject || 'Science';
  const defaultGrade = state.formState.gradeLevel || 'Middle School';
  
  try {
    // Show loading state
    contentEl.innerHTML = `
      <div class="calm-loader">
        <div id="lottie-container"></div>
        <div class="loader-text">Connecting to Google Forms...</div>
      </div>
    `;
    initLottieLoader();
    
    // Get Google Form content
    const contentInfo = await getGoogleDocContent(currentTab);
    
    // Update loader text
    const loaderText = contentEl.querySelector('.loader-text');
    if (loaderText) {
      loaderText.textContent = 'Importing questions...';
    }
    
    // Show streaming UI
    renderStreamingUI(contentEl, {
      expectedCount: 'Automatic',
      activityType: ACTIVITY_TYPES.ASSESSMENT,
      videoInfo: null,
      contentInfo,
      dokLevels: [],
      isMultipleChoice: true
    });
    
    // Start streaming generation with Forms import context
    const connection = createStreamingConnection();
    
    // Track generation state
    state.setStreaming({
      inProgress: true,
      expectedCount: 'Automatic',
      dokLevels: [],
      items: [],
      title: null
    });
    
    // Set up streaming handlers
    const streamHandler = createStreamingHandler(contentEl, {
      expectedCount: 'Automatic',
      dokLevels: [],
      activityType: ACTIVITY_TYPES.ASSESSMENT,
      videoInfo: null,
      contentInfo,
      isMultipleChoice: true
    });
    
    connection.onMessage.addListener(streamHandler);
    
    // Handle disconnection - cleans up streaming state and shows error UI
    connection.onDisconnect.addListener(() => {
      debugLog('Port disconnected');
      const streamingState = state.streaming;
      if (streamingState?.inProgress && !streamingState?.completed) {
        errorLog('Connection lost during generation');
        // Clear streaming state to ensure clean slate for retry
        state.clearStreamingState();
        renderError(contentEl, 'Connection was lost during generation. Please try again.');
      }
    });
    
    // Determine source context for streaming
    const sourceContext = 'googleForm';
    
    // Send generation request - use 'googleForm' sourceContext for import prompt
    connection.postMessage({
      action: 'createQuestionsStreaming',
      option: 'review',
      questionTypes: ['mcq', 'fib', 'open'],  // Accept all types from import
      dokLevels: [],
      questionCount: 'Automatic',
      gradeLevel: defaultGrade,
      subject: defaultSubject,
      contentInfo,
      customInstructions: '',
      activityType: ACTIVITY_TYPES.ASSESSMENT,
      sourceContext
    });
    
  } catch (error) {
    errorLog('Google Forms import error:', error);
    
    // Provide user-friendly error messages
    let userMessage = error.message || 'Failed to import from Google Form. Please try again.';
    
    const errorLower = (error.message || '').toLowerCase();
    if (!navigator.onLine || errorLower.includes('network') || errorLower.includes('failed to fetch')) {
      userMessage = 'Network error. Please check your internet connection and try again.';
    } else if (errorLower.includes('token') || errorLower.includes('auth')) {
      userMessage = 'Could not connect to Google. Please make sure your Google account is linked in Wayground settings.';
    }
    
    renderError(contentEl, userMessage);
  }
}

// =============================================================================
// Presentation Import Flow
// =============================================================================

/**
 * Render the presentation import form (toggle + intent pills)
 */
export function renderPresentationForm(contentEl) {
  contentEl.innerHTML = buildPresentationFormHTML();
  
  // Ensure extension has enough height
  resizeExtension(360);

  // Back button — return to activity selection
  document.getElementById('contentBackBtn')?.addEventListener('click', () => {
    renderActivitySelection(contentEl);
  });

  const toggle = document.getElementById('generateQuestionsToggle');
  const intentSection = document.getElementById('intentSection');
  
  // Toggle show/hide intent section
  toggle?.addEventListener('change', () => {
    if (toggle.checked) {
      intentSection?.classList.remove('hidden');
    } else {
      intentSection?.classList.add('hidden');
    }
  });
  
  // Intent pill selection (single-select)
  document.getElementById('intentPills')?.addEventListener('click', (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    // Deselect all, select clicked
    document.querySelectorAll('#intentPills .pill').forEach(p => p.classList.remove('selected'));
    pill.classList.add('selected');
  });
  
  // Create resource button
  document.getElementById('createResourceBtn')?.addEventListener('click', () => {
    handlePresentationImport(contentEl);
  });
}

/**
 * Handle the "Create resource" button click for presentation import
 */
async function handlePresentationImport(contentEl) {
  const btn = document.getElementById('createResourceBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Creating...';
  }
  
  // Check for offline status
  if (!navigator.onLine) {
    renderError(contentEl, 'You appear to be offline. Please check your internet connection and try again.');
    return;
  }
  
  // Read form state
  const toggle = document.getElementById('generateQuestionsToggle');
  const generateQuestions = toggle?.checked ?? true;
  
  const selectedPill = document.querySelector('#intentPills .pill.selected');
  const lessonType = selectedPill?.getAttribute('data-intent') || 'teach';
  
  // Extract presentation ID from URL
  const tabUrl = state.currentTab?.url || '';
  const fileIdMatch = tabUrl.match(/\/d\/([a-zA-Z0-9_-]+)/);
  const presentationId = fileIdMatch ? fileIdMatch[1] : null;
  
  if (!presentationId) {
    renderError(contentEl, 'Could not extract presentation ID from the URL. Please make sure you are on a Google Slides page.');
    return;
  }
  
  // Show standard calm loader (same as generation flow)
  contentEl.innerHTML = `
    <div class="card-content">
      <div class="card-content-scrollable">
        <div class="calm-loader" id="calmLoader">
          <div class="calm-loader-lottie-wrapper">
            <div class="calm-loader-lottie" id="lottieContainer"></div>
          </div>
          <div class="calm-loader-text">
            <div class="calm-loader-words">
              <span class="calm-loader-word">Reading...</span>
              <span class="calm-loader-word">Exploring...</span>
              <span class="calm-loader-word">Learning...</span>
              <span class="calm-loader-word">Thinking...</span>
              <span class="calm-loader-word">Brewing...</span>
              <span class="calm-loader-word">Curating...</span>
              <span class="calm-loader-word">Reviewing...</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  initLottieLoader();
  resizeExtension(300);
  
  try {
    const userId = state.user?.id;
    const subject = state.formState.subject || 'Science';
    const gradeLevel = state.formState.gradeLevel || 'Middle School';
    
    // Send import message to background
    const response = await new Promise((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        reject(new Error('Presentation import timed out. Please try again.'));
      }, 200000); // 200s safety timeout
      
      chrome.runtime.sendMessage({
        action: 'importPresentation',
        presentationId,
        userId,
        subject,
        gradeLevel,
        generateQuestions,
        lessonType
      }, (result) => {
        clearTimeout(timeoutId);
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(result);
        }
      });
    });
    
    if (response?.success && response?.lessonUrl) {
      // Destroy loader
      destroyLottieLoader();
      
      // Auto-open the lesson in a new tab
      chrome.tabs.create({ url: response.lessonUrl });
      
      // Show success state with CTAs (matches question output footer pattern)
      contentEl.innerHTML = `
        <div class="card-content-scrollable" style="display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding-top: 48px;">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#00C985" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <path d="M8 12l3 3 5-5"/>
          </svg>
          <p style="color: hsl(var(--foreground)); font-weight: 500; margin-top: 16px; font-size: 15px;">Presentation created!</p>
          <p style="color: hsl(var(--muted-foreground)); font-size: 13px; margin-top: 4px;">Your slides have been imported to Wayground.</p>
        </div>
        <div class="sticky-footer">
          <div class="questions-cta-row">
            <button class="btn btn-outline btn-icon-only" id="presGoBackBtn" title="Go back">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M19 12H5M12 19l-7-7 7-7"/>
              </svg>
            </button>
            <button class="btn btn-primary" id="presOpenBtn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
              View on Wayground
            </button>
          </div>
        </div>
      `;
      resizeExtension(300);
      
      // Attach CTA listeners — simple edit URL without query params
      const editUrl = `${getWaygroundBase()}/presentation/${response.lessonId}/edit`;
      document.getElementById('presOpenBtn')?.addEventListener('click', () => {
        chrome.tabs.create({ url: editUrl });
      });
      document.getElementById('presGoBackBtn')?.addEventListener('click', () => {
        renderActivitySelection(contentEl);
      });
    } else {
      throw new Error(response?.error || 'Failed to import presentation. Please try again.');
    }
  } catch (error) {
    errorLog('Presentation import error:', error);
    destroyLottieLoader();
    
    let userMessage = error.message || 'Failed to import presentation. Please try again.';
    const errorLower = (error.message || '').toLowerCase();
    
    if (!navigator.onLine || errorLower.includes('network') || errorLower.includes('failed to fetch')) {
      userMessage = 'Network error. Please check your internet connection and try again.';
    } else if (errorLower.includes('timeout') || errorLower.includes('timed out')) {
      userMessage = 'Import timed out. The presentation may be too large. Please try again.';
    } else if (errorLower.includes('401') || errorLower.includes('unauthorized') || errorLower.includes('auth')) {
      userMessage = 'Your session may have expired. Please sign in to Wayground again and retry.';
    } else if (errorLower.includes('cancelled')) {
      userMessage = 'Google authorization was cancelled. Please try again and complete the authorization.';
    }
    
    renderError(contentEl, userMessage);
  }
}

// =============================================================================
// Helper functions for content extraction
// =============================================================================

/**
 * Get YouTube video title
 */
async function getYouTubeVideoTitle(tab) {
  try {
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string');
        if (titleEl) return titleEl.textContent?.trim();
        const altTitleEl = document.querySelector('#title h1 yt-formatted-string, #container h1.title');
        if (altTitleEl) return altTitleEl.textContent?.trim();
        return document.title.replace(' - YouTube', '').trim() || 'YouTube Video';
      }
    });
    return result[0]?.result || 'YouTube Video';
  } catch (e) {
    return 'YouTube Video';
  }
}

/**
 * Get YouTube video info including duration
 */
async function getYouTubeVideoInfo(tab) {
  const result = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      // Get video title
      const titleEl = document.querySelector('ytd-watch-metadata h1 yt-formatted-string');
      let title = titleEl?.textContent?.trim();
      if (!title) {
        title = document.title.replace(' - YouTube', '').trim() || 'YouTube Video';
      }
      
      // Get video ID from URL
      const videoId = new URLSearchParams(window.location.search).get('v');
      
      // Get video duration from the video element (most accurate source)
      let duration = null;
      const videoEl = document.querySelector('video.html5-main-video');
      if (videoEl && videoEl.duration && !isNaN(videoEl.duration) && isFinite(videoEl.duration)) {
        duration = Math.round(videoEl.duration); // Duration in seconds
      }
      
      // Fallback: try to parse from the time display if video element duration not available
      if (!duration) {
        const durationEl = document.querySelector('.ytp-time-duration');
        if (durationEl) {
          const durationText = durationEl.textContent; // Format: "10:30" or "1:30:45"
          const parts = durationText.split(':').map(Number);
          if (parts.length === 2) {
            duration = parts[0] * 60 + parts[1]; // MM:SS
          } else if (parts.length === 3) {
            duration = parts[0] * 3600 + parts[1] * 60 + parts[2]; // HH:MM:SS
          }
        }
      }
      
      return { title, videoId, url: window.location.href, duration };
    }
  });
  
  // Validate script execution result
  if (!result || !result[0] || !result[0].result) {
    throw new Error('Failed to extract video information. Please refresh the page and try again.');
  }
  
  return result[0].result;
}

/**
 * Get Edpuzzle video information (extracts YouTube video from iframe)
 */
async function getEdpuzzleVideoInfo(tab) {
  const result = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      // Try multiple strategies to find YouTube video ID
      let videoId = null;

      // Strategy 1: iframe with src containing youtube
      const iframeSrc = document.querySelector('iframe[src*="youtube.com/embed"]');
      if (iframeSrc?.src) {
        const match = iframeSrc.src.match(/embed\/([a-zA-Z0-9_-]+)/);
        videoId = match ? match[1] : null;
      }

      // Strategy 2: iframe with data-src or other attributes
      if (!videoId) {
        const allIframes = document.querySelectorAll('iframe');
        for (const iframe of allIframes) {
          const src = iframe.src || iframe.dataset.src || iframe.getAttribute('data-src') || '';
          const match = src.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]+)/);
          if (match) {
            videoId = match[1];
            break;
          }
        }
      }

      // Strategy 3: Look for YouTube video ID in page scripts/data attributes
      if (!videoId) {
        const pageHTML = document.documentElement.innerHTML;
        const ytMatch = pageHTML.match(/youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/);
        if (ytMatch) {
          videoId = ytMatch[1];
        }
      }

      // Strategy 4: Look for video ID in Edpuzzle's data or API responses
      if (!videoId) {
        const scripts = document.querySelectorAll('script');
        for (const script of scripts) {
          const text = script.textContent || '';
          const match = text.match(/"youtubeId"\s*:\s*"([a-zA-Z0-9_-]{11})"/);
          if (match) {
            videoId = match[1];
            break;
          }
        }
      }

      // Extract title - try multiple selectors
      let title = 'Edpuzzle Video';
      const titleSelectors = [
        '[data-test-id="content-card-information-title"]',
        'h1',
        '[class*="title"]'
      ];
      for (const sel of titleSelectors) {
        const el = document.querySelector(sel);
        if (el?.textContent?.trim()) {
          title = el.textContent.trim();
          break;
        }
      }
      // Final fallback to page title
      if (title === 'Edpuzzle Video') {
        title = document.title.replace(' - Edpuzzle', '').replace(' | Edpuzzle', '').trim() || 'Edpuzzle Video';
      }

      // Extract duration from metadata
      const durationEl = document.querySelector('[data-test-id="content-card-metadata-duration"]');
      let duration = null;
      if (durationEl) {
        const durationText = durationEl.textContent.trim();
        const parts = durationText.split(':').map(Number);
        if (parts.length === 2) {
          duration = parts[0] * 60 + parts[1];
        } else if (parts.length === 3) {
          duration = parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
      }

      // If no video ID found, return null so popup can handle gracefully
      if (!videoId) {
        return null;
      }

      return {
        title,
        videoId,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        duration,
        source: 'edpuzzle'
      };
    }
  });

  if (!result || !result[0] || !result[0].result) {
    throw new Error('Failed to extract video information from Edpuzzle. Please refresh the page and try again.');
  }

  return result[0].result;
}

/**
 * Get Google Doc/Slides/Forms content
 */
async function getGoogleDocContent(tab) {
  const userId = state.user?.id;
  const url = tab.url;
  
  // Determine document type from URL
  const isGoogleDocs = url.includes('docs.google.com/document');
  const isGoogleSlides = url.includes('docs.google.com/presentation');
  const isGoogleForms = url.includes('docs.google.com/forms') || url.includes('forms.google.com');
  
  let docType = 'document';
  let siteName = 'Google Doc';
  
  if (isGoogleSlides) {
    docType = 'presentation';
    siteName = 'Google Slides';
  } else if (isGoogleForms) {
    docType = 'form';
    siteName = 'Google Form';
  }

  // Get Google access token (with OAuth fallback if needed)
  // This will open OAuth flow if user hasn't connected Google yet
  const tokenResult = await chrome.runtime.sendMessage({
    action: 'getGoogleAccessTokenWithOAuth',
    userId
  });

  if (!tokenResult.success) {
    // Provide user-friendly error messages for OAuth-specific cases
    const errorMsg = tokenResult.error || 'Failed to get Google access token';
    if (errorMsg.includes('cancelled')) {
      throw new Error('Google authorization was cancelled. Please try again and complete the authorization.');
    }
    if (errorMsg.includes('timed out')) {
      throw new Error('Google authorization timed out. Please try again.');
    }
    throw new Error(errorMsg);
  }
  
  const accessToken = typeof tokenResult.data?.data === 'string' 
    ? tokenResult.data.data 
    : (tokenResult.data?.data?.accessToken || tokenResult.data?.accessToken);
  
  if (!accessToken) {
    throw new Error('No Google access token found');
  }
  
  // Validate token
  const validateResult = await chrome.runtime.sendMessage({
    action: 'validateGoogleToken',
    accessToken
  });
  
  if (!validateResult.valid) {
    throw new Error('Google access token is invalid or expired');
  }
  
  // Extract file ID from URL
  // Forms URLs can be: /forms/d/FILE_ID/... or /forms/FILE_ID/...
  let fileId = null;
  const standardMatch = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (standardMatch) {
    fileId = standardMatch[1];
  } else if (isGoogleForms) {
    // Forms can also have /forms/FILE_ID/viewform pattern
    const formsMatch = url.match(/\/forms\/([a-zA-Z0-9_-]+)/);
    if (formsMatch && formsMatch[1] !== 'd') {
      fileId = formsMatch[1];
    }
  }
  
  if (!fileId) {
    throw new Error('Could not extract file ID from URL');
  }
  
  // Get content
  const contentResult = await chrome.runtime.sendMessage({
    action: 'getGoogleDocContent',
    accessToken,
    fileId,
    docType
  });
  
  if (!contentResult.success) {
    throw new Error(contentResult.error || 'Failed to fetch document content');
  }
  
  if (!contentResult.content || contentResult.content.trim().length < 100) {
    throw new Error('Not enough content found in the document');
  }
  
  return {
    title: contentResult.title || tab.title,
    content: contentResult.content,
    url: tab.url,
    siteName,
    subject: state.formState.subject,
    gradeLevel: state.formState.gradeLevel,
    // Include these for PDF export from Google Slides
    fileId,
    docType,
    userId
  };
}

/**
 * Extract page content using Readability
 */
async function extractPageContent(tab) {
  // Inject Readability.js
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    files: ['Readability.js']
  });
  
  // Extract content
  const result = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      try {
        const documentClone = document.cloneNode(true);
        const article = new Readability(documentClone).parse();
        
        if (article && article.textContent) {
          return {
            success: true,
            title: article.title || document.title,
            content: article.textContent,
            excerpt: article.excerpt,
            siteName: article.siteName,
            url: window.location.href
          };
        } else {
          return { 
            success: false, 
            error: 'Could not extract meaningful content from this page'
          };
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  });
  
  const extractedContent = result[0]?.result;
  
  if (!extractedContent || !extractedContent.success) {
    throw new Error(extractedContent?.error || 'Failed to extract content');
  }
  
  if (!extractedContent.content || extractedContent.content.trim().length < 100) {
    throw new Error('Not enough meaningful content found on this page');
  }
  
  return {
    title: extractedContent.title,
    content: extractedContent.content,
    url: extractedContent.url,
    siteName: extractedContent.siteName,
    subject: state.formState.subject,
    gradeLevel: state.formState.gradeLevel
  };
}

