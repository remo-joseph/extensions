// HTML template strings for various UI states

import { escapeHtml, buildFormatHeader } from './form-builder.js';
import { PRESENTATION_INTENTS } from '../../shared/constants.js';

/**
 * Activity type selection grid HTML
 * @param {string} pageType - Detected page type
 * @param {string|null} sourceInfo - Source info for selected text / ChatGPT
 * @param {string|null} tabUrl - Current tab URL (used to detect Google Slides specifically)
 */
export function buildActivitySelectionHTML(pageType, sourceInfo = null, tabUrl = null) {
  const isYouTube = pageType === 'youtube' || pageType === 'edpuzzle';
  const isSelectedText = pageType === 'selection';
  const isGoogleSlides = tabUrl?.includes('docs.google.com/presentation');
  
  // Build source meta if provided (selected text / ChatGPT excerpt)
  const sourceMeta = sourceInfo?.excerpt ? `
    <div class="source-excerpt-box">
      <p class="source-excerpt-label">${escapeHtml(sourceInfo.title || 'Selected Text')}</p>
      <p class="source-excerpt-text">${escapeHtml(sourceInfo.excerpt)}</p>
    </div>
  ` : '';
  
  // Passage card - only show when NOT on YouTube
  const passageCard = !isYouTube ? `
        <div class="activity-card" data-activity="passage">
          <div class="activity-card-icon">
            <img src="https://cf.quizizz.com/image/Passage.png" alt="Passage" />
          </div>
          <p class="activity-card-title">Passage</p>
          <p class="activity-card-desc">Comprehension made easy</p>
        </div>
  ` : '';

  // Presentation card - only show on Google Slides
  const presentationCard = isGoogleSlides ? `
        <div class="activity-card suggested activity-card-featured" data-activity="presentation">
          <div class="activity-card-icon">
            <img src="https://cf.quizizz.com/image/Presentation.png" alt="Presentation" />
          </div>
          <p class="activity-card-title">Presentation</p>
          <p class="activity-card-desc">Slides with questions and whiteboard</p>
        </div>
  ` : '';

  // YouTube layout: Video (featured) on top, Assessment + Flashcards below
  if (isYouTube) {
    return `
      <div style="padding-top: 4px;">
        ${sourceMeta}
        <p class="section-label-text" style="margin-bottom: 6px;">What would you like to create?</p>

        <div class="activity-grid activity-grid-youtube">
          <div class="activity-card suggested activity-card-featured" data-activity="video">
            <div class="activity-card-icon">
              <img src="https://cf.quizizz.com/image/Video.png" alt="Video" />
            </div>
            <p class="activity-card-title">Video</p>
            <p class="activity-card-desc">Engage while watching</p>
          </div>

          <div class="activity-card" data-activity="assessment">
            <div class="activity-card-icon">
              <img src="https://cf.quizizz.com/image/Assessment.png" alt="Assessment" />
            </div>
            <p class="activity-card-title">Assessment</p>
            <p class="activity-card-desc">Review while engaging</p>
          </div>

          <div class="activity-card" data-activity="flashcard">
            <div class="activity-card-icon">
              <img src="https://cf.quizizz.com/image/Flashcard.png" alt="Flashcards" />
            </div>
            <p class="activity-card-title">Flashcards</p>
            <p class="activity-card-desc">Drill key terms</p>
          </div>
        </div>
      </div>
    `;
  }

  // Google Slides layout: Presentation (suggested/featured) on top, Assessment + Flashcards below
  if (isGoogleSlides) {
    return `
      <div style="padding-top: 4px;">
        ${sourceMeta}
        <p class="section-label-text" style="margin-bottom: 6px;">What would you like to create?</p>

        <div class="activity-grid activity-grid-featured">
          ${presentationCard}

          <div class="activity-card" data-activity="assessment">
            <div class="activity-card-icon">
              <img src="https://cf.quizizz.com/image/Assessment.png" alt="Assessment" />
            </div>
            <p class="activity-card-title">Assessment</p>
            <p class="activity-card-desc">Review while engaging</p>
          </div>

          <div class="activity-card" data-activity="flashcard">
            <div class="activity-card-icon">
              <img src="https://cf.quizizz.com/image/Flashcard.png" alt="Flashcards" />
            </div>
            <p class="activity-card-title">Flashcards</p>
            <p class="activity-card-desc">Drill key terms</p>
          </div>
        </div>
      </div>
    `;
  }

  // Non-YouTube layout: Assessment (featured) on top, Passage + Flashcards below
  return `
    <div style="padding-top: 4px;">
      ${sourceMeta}
      <p class="section-label-text" style="margin-bottom: 6px;">What would you like to create?</p>

      <div class="activity-grid activity-grid-featured">
        <div class="activity-card activity-card-featured" data-activity="assessment">
          <div class="activity-card-icon">
            <img src="https://cf.quizizz.com/image/Assessment.png" alt="Assessment" />
          </div>
          <p class="activity-card-title">Assessment</p>
          <p class="activity-card-desc">Review while engaging</p>
        </div>

        ${passageCard}

        <div class="activity-card" data-activity="flashcard">
          <div class="activity-card-icon">
            <img src="https://cf.quizizz.com/image/Flashcard.png" alt="Flashcards" />
          </div>
          <p class="activity-card-title">Flashcards</p>
          <p class="activity-card-desc">Drill key terms</p>
        </div>
      </div>
    </div>
  `;
}

/**
 * Consent confirmation view HTML
 * Shown after user clicks an activity card, before proceeding to scraping/generation.
 * @param {string} activityType - Selected activity type
 */
export function buildConsentViewHTML(activityType) {
  const formatNames = {
    assessment: 'Assessment',
    video: 'Video',
    passage: 'Passage',
    flashcard: 'Flashcards',
    presentation: 'Presentation'
  };
  const formatName = formatNames[activityType] || activityType;

  return `
    <div class="consent-view" style="padding-top: 4px;">
      <p class="section-label-text" style="margin-bottom: 12px;">Create ${escapeHtml(formatName)}</p>

      <div class="consent-warning">
        <svg class="consent-warning-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="16" x2="12" y2="12"/>
          <line x1="12" y1="8" x2="12.01" y2="8"/>
        </svg>
        <p class="consent-warning-text">Import Wizard will now read the questions, links, and media on this page to build your activity.</p>
      </div>

      <label class="consent-checkbox-row" id="consentCheckboxRow">
        <input type="checkbox" class="consent-checkbox" id="consentCheckbox" />
        <span class="consent-checkbox-label">I confirm I created this content and have the right to migrate it.</span>
      </label>

      <div class="consent-buttons">
        <button class="btn btn-outline" id="consentCancelBtn">Cancel</button>
        <button class="btn btn-primary" id="consentConfirmBtn" disabled>Confirm &amp; Run</button>
      </div>
    </div>
  `;
}

/**
 * Presentation import form HTML (toggle + intent pills)
 * Uses standard card-content-scrollable + sticky-footer layout for consistency.
 */
export function buildPresentationFormHTML() {
  const intentPills = PRESENTATION_INTENTS.map((intent, i) => 
    `<button class="pill${i === 0 ? ' selected' : ''}" data-intent="${intent.value}">${escapeHtml(intent.label)}</button>`
  ).join('');

  return `
    <div class="card-content-scrollable">
      ${buildFormatHeader('presentation', '', true)}

      <div class="toggle-row">
        <div class="toggle-row-top">
          <span class="toggle-label">Auto-generate questions</span>
          <label class="toggle-switch">
            <input type="checkbox" id="generateQuestionsToggle" checked />
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="intent-section" id="intentSection">
          <div class="pills-row" id="intentPills">
            ${intentPills}
          </div>
        </div>
      </div>

      <p class="pres-ai-disclaimer">AI can make mistakes. Review and customize each resource to ensure it meets your unique classroom needs.</p>
    </div>

    <div class="sticky-footer">
      <button class="btn btn-primary btn-full" id="createResourceBtn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M5 12h14M12 5l7 7-7 7"/>
        </svg>
        Import slides
      </button>
    </div>
  `;
}

/**
 * Streaming/loading UI with calm loader (no header - header shows when questions stream)
 */
export function buildStreamingLoaderHTML(expectedCount, itemLabel = 'questions') {
  return `
    <div class="card-content">
      <div class="card-content-scrollable" id="streamingContent">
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

        <div id="streamingHeaderContainer" style="display: none;">
          <!-- Header will be injected here when questions start streaming -->
        </div>

        <div id="passagePreviewContainer" style="display: none;">
          <!-- Passage preview (text/link/pdf) will be injected here after generation -->
        </div>

        <div class="question-cards-list" id="questionsContainer" style="display: none;">
          <!-- Questions will be added here as they stream in -->
        </div>
      </div>
      
      <div class="sticky-footer" id="streamingFooter" style="display: none;">
        <p class="cta-status-text" id="saveStatusText">
          <svg class="status-spinner" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="10" stroke-dasharray="32" stroke-dashoffset="12"/>
          </svg>
          <svg class="status-check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="display: none;">
            <path d="M20 6L9 17l-5-5"/>
          </svg>
          <span class="status-label">Saving to your library...</span>
        </p>
        <div class="questions-cta-row">
          <button class="btn btn-outline btn-icon-only" id="copyQuestionsBtn" title="Copy" disabled>
            <svg class="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
            <svg class="check-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display: none;">
              <path d="M20 6L9 17l-5-5"/>
            </svg>
          </button>
          <button class="btn btn-outline btn-icon-only" id="editBtn" title="Edit" disabled>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </button>
          <button class="btn btn-primary" id="viewBtn" disabled>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
            View on Wayground
          </button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Header with skeleton title for streaming state
 * @param {string} activityType - The activity type (assessment, video, passage)
 * @param {boolean} hasVideoInfo - Whether video info is available
 * @param {number|string} questionCount - Expected question count
 * @param {boolean} hideBackButton - Whether to hide the back button (e.g., for Google Forms import)
 */
export function buildStreamingHeaderHTML(activityType, hasVideoInfo, questionCount, hideBackButton = false) {
  const isPassage = activityType === 'passage';
  const isVideo = activityType === 'video' && hasVideoInfo;
  const formatIcon = isPassage 
    ? 'https://cf.quizizz.com/image/Passage.png'
    : (isVideo ? 'https://cf.quizizz.com/image/Video.png' : 'https://cf.quizizz.com/image/Assessment.png');
  const formatAlt = isPassage ? 'Passage' : (isVideo ? 'Interactive Video' : 'Assessment');
  
  const backButton = hideBackButton ? '' : `
      <button class="content-back-btn visible" id="contentBackBtn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 12H5M12 19l-7-7 7-7"/>
        </svg>
      </button>`;
  
  return `
    <div class="format-header-row">
      ${backButton}
      <div class="format-header">
        <div class="format-icon">
          <img src="${formatIcon}" alt="${formatAlt}">
        </div>
        <div class="format-info">
          <div class="skeleton skeleton-title" id="streamingTitle"></div>
          <p class="format-source">${questionCount} questions</p>
        </div>
      </div>
    </div>
  `;
}

/**
 * Flashcard-style question card for output display
 */
export function buildQuestionFlashcardHTML(question, index, dokLevels = []) {
  const qDok = question.dok_level || (dokLevels.length > 0 ? dokLevels[0] : null);
  const dokClass = qDok ? qDok.toLowerCase().replace(' ', '-') : '';
  
  const timestampHtml = question.timestamp
    ? `<span class="question-flashcard-timestamp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>${question.timestamp}</span>`
    : '';

  // Determine question type
  const questionType = question.type === 'fib' ? 'Fill in Blank' : (question.type === 'open' ? 'Open Ended' : (question.options && question.options.length > 0 ? 'Multiple Choice' : 'Open Ended'));
  const typeClass = question.type === 'fib' ? 'fib' : (question.type === 'open' || (!question.options || question.options.length === 0) ? 'open' : 'mcq');
  const typeColor = typeClass === 'mcq' ? '#3b82f6' : (typeClass === 'fib' ? '#8b5cf6' : '#f59e0b');

  // Build answer section based on type
  let answerHtml;
  if (question.type === 'fib') {
    answerHtml = `<p class="question-flashcard-text">${escapeHtml(question.correct_answer || question.answer || '')}</p>`;
  } else if (question.options && question.options.length > 0) {
    answerHtml = `
      <div class="question-flashcard-options">
        ${question.options.map((opt, j) => `
          <div class="question-flashcard-option ${opt === question.correct_answer ? 'correct' : ''}">${String.fromCharCode(65 + j)}. ${escapeHtml(opt)}</div>
        `).join('')}
      </div>
    `;
  } else {
    answerHtml = `<p class="question-flashcard-text" style="font-style: italic; color: #64748b;">This is an open-ended question. Students can provide their own answers.</p>`;
  }

  return `
    <div class="question-flashcard" data-index="${index}">
      <div class="question-flashcard-number">
        <span>QUESTION ${index + 1}</span>
        <span class="question-type-badge" style="background: ${typeColor}20; color: ${typeColor}; border: 1px solid ${typeColor}40;">${questionType}</span>
        ${qDok ? `<span class="question-flashcard-dok ${dokClass}">${qDok}</span>` : ''}
        ${timestampHtml}
      </div>
      <div class="question-flashcard-content">
        <div class="question-flashcard-side question-flashcard-front">
          <p class="question-flashcard-text">${escapeHtml(question.question)}</p>
        </div>
        <div class="question-flashcard-side question-flashcard-back">
          <div class="question-flashcard-label">Answer</div>
          ${answerHtml}
        </div>
      </div>
      <p class="question-flashcard-hint">Tap to reveal answer</p>
    </div>
  `;
}

/**
 * Flashcard viewer UI
 */
export function buildFlashcardViewerHTML(flashcards, setTitle) {
  const displayTitle = setTitle && setTitle !== 'Flashcard Set' ? setTitle : 'Flashcards';
  
  return `
    <div class="card-content">
      <div class="card-content-scrollable">
        <div class="format-header-row">
          <button class="content-back-btn visible" id="contentBackBtn">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M19 12H5M12 19l-7-7 7-7"/>
            </svg>
          </button>
          <div class="format-header">
            <div class="format-icon">
              <img src="https://cf.quizizz.com/image/Flashcard.png" alt="Flashcards">
            </div>
            <div class="format-info">
              <p class="format-title">${escapeHtml(displayTitle)}</p>
              <p class="format-source">${flashcards.length} flashcards</p>
            </div>
          </div>
        </div>
        
        <div class="flashcard-viewer">
          <p class="flashcard-viewer-hint">Click card to flip · Use arrows to navigate</p>
          
          <div class="flashcard-flip-container">
            <div class="flashcard-flip-inner" id="flipCard">
              <div class="flashcard-flip-front">
                <p class="flashcard-flip-text" id="cardFront"></p>
              </div>
              <div class="flashcard-flip-back">
                <p class="flashcard-flip-text" id="cardBack"></p>
              </div>
            </div>
          </div>
          
          <div class="flashcard-nav">
            <button class="flashcard-nav-btn" id="prevBtn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M15 18l-6-6 6-6"/>
              </svg>
            </button>
            <span class="flashcard-counter"><span id="currentNum">1</span> / ${flashcards.length}</span>
            <button class="flashcard-nav-btn" id="nextBtn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M9 18l6-6-6-6"/>
              </svg>
            </button>
          </div>
        </div>
      </div>
      
      <div class="sticky-footer" id="flashcardFooter">
        <p class="cta-status-text" id="flashcardSaveStatusText">
          <svg class="status-spinner" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <circle cx="12" cy="12" r="10" stroke-dasharray="32" stroke-dashoffset="12"/>
          </svg>
          <svg class="status-check" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" style="display: none;">
            <path d="M20 6L9 17l-5-5"/>
          </svg>
          <span class="status-label">Saving to your library...</span>
        </p>
        <div class="questions-cta-row">
          <button class="btn btn-outline btn-icon-only" id="copyFlashcardsBtn" title="Copy" disabled>
            <svg class="copy-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
            </svg>
            <svg class="check-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display: none;">
              <path d="M20 6L9 17l-5-5"/>
            </svg>
          </button>
          <button class="btn btn-outline btn-icon-only" id="flashcardEditBtn" title="Edit" disabled>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </button>
          <button class="btn btn-primary" id="flashcardViewBtn" disabled>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
            View on Wayground
          </button>
        </div>
      </div>
    </div>
  `;
}

/**
 * Error UI
 */
export function buildErrorHTML(errorMessage) {
  return `
    <div class="error-container">
      <div class="error-icon">⚠️</div>
      <h3 class="error-title">Error Generating Questions</h3>
      <p class="error-message">${escapeHtml(errorMessage)}</p>
      <div class="error-debug">
        <details>
          <summary style="cursor: pointer; color: hsl(var(--muted-foreground)); font-size: 12px; margin-top: 12px;">Show Debug Info</summary>
          <pre style="background: hsl(var(--muted)); padding: 8px; border-radius: 4px; font-size: 11px; overflow-x: auto; margin-top: 8px;">${escapeHtml(JSON.stringify({ error: errorMessage, timestamp: new Date().toISOString() }, null, 2))}</pre>
        </details>
      </div>
      <div style="margin-top: 16px;">
        <button class="btn btn-primary btn-full" id="retryBtn">Try Again</button>
        <button class="btn btn-outline btn-full" id="backBtn" style="margin-top: 8px;">← Back</button>
      </div>
    </div>
  `;
}

/**
 * No content message UI
 */
export function buildNoContentHTML(message) {
  return `
    <div class="error-container">
      <div class="ai-message">
        <div class="ai-message-icon">🤖</div>
        <p class="ai-message-text">${escapeHtml(message)}</p>
      </div>
      <div style="margin-top: 16px;">
        <button class="btn btn-primary btn-full" id="backBtn">← Back</button>
      </div>
    </div>
  `;
}

/**
 * Sign in wall UI
 */
export function buildSignInHTML(errorMsg = null) {
  return `
    <div class="signin-wall">
      <h2 class="signin-title">Welcome to Import Wizard</h2>
      <p class="signin-subtitle">Create AI-powered questions from any content in seconds.</p>
      ${errorMsg ? `<div class="alert alert-error" style="margin: 16px 0; text-align: left;">${escapeHtml(errorMsg)}</div>` : ''}
      <div class="signin-buttons">
        <button class="btn btn-primary btn-full" id="signInBtn">Sign in</button>
        <button class="btn btn-outline btn-full" id="signUpBtn" style="margin-top: 8px;">Create an account</button>
      </div>
      <p class="signin-footer">Free for teachers. No credit card required.</p>
    </div>
  `;
}

/**
 * Build passage preview for the output screen.
 * Shows formatted text (collapsible), a link card, or a PDF link card depending on source type.
 * @param {object} options
 * @param {string|null} options.passageText - AI-formatted HTML passage text (for selected text / ChatGPT)
 * @param {object|null} options.contentInfo - Content info with url, pdfUrl, title, etc.
 * @param {object|null} options.videoInfo - Video info for YouTube passages
 */
export function buildPassagePreviewHTML({ passageText = null, contentInfo = null, videoInfo = null } = {}) {
  // Determine what to show
  if (passageText) {
    // Text passage - show collapsible formatted text
    return `
      <div class="passage-preview" id="passagePreview">
        <button class="passage-preview-toggle" id="passagePreviewToggle">
          <div class="passage-preview-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/>
              <line x1="16" y1="17" x2="8" y2="17"/>
              <polyline points="10 9 9 9 8 9"/>
            </svg>
          </div>
          <div class="passage-preview-info">
            <p class="passage-preview-label">Reading Passage</p>
            <p class="passage-preview-title">Tap to preview passage text</p>
          </div>
          <svg class="passage-preview-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
        <div class="passage-preview-body">
          <div class="passage-text-content">${passageText}</div>
        </div>
      </div>
    `;
  }

  // Determine the URL and type
  const url = contentInfo?.pdfUrl || contentInfo?.url || (videoInfo ? `https://www.youtube.com/watch?v=${videoInfo.videoId}` : null);
  if (!url) return '';

  const isPdf = !!contentInfo?.pdfUrl;
  const isYouTube = !!videoInfo;
  // Google Slides/Docs get exported as PDF attachments in the passage
  const isGooglePdfAttach = contentInfo?.docType === 'presentation' || contentInfo?.docType === 'document';
  const title = contentInfo?.title || videoInfo?.title || url;
  
  const pdfIconSvg = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/>
    </svg>`;

  // Icon for the type
  const iconSvg = (isPdf || isGooglePdfAttach)
    ? pdfIconSvg
    : isYouTube
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polygon points="5 3 19 12 5 21 5 3"/>
      </svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
      </svg>`;
  
  const label = (isPdf || isGooglePdfAttach) ? 'Attached PDF' : (isYouTube ? 'YouTube Video' : 'Source');

  // Simple clickable link — no collapsible container
  return `
    <a class="passage-source-link" id="passagePreview" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
      <div class="passage-preview-icon">
        ${iconSvg}
      </div>
      <div class="passage-preview-info">
        <p class="passage-preview-label">${escapeHtml(label)}</p>
        <p class="passage-preview-title">${escapeHtml(title)}</p>
      </div>
      <svg class="passage-link-external" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
        <polyline points="15 3 21 3 21 9"/>
        <line x1="10" y1="14" x2="21" y2="3"/>
      </svg>
    </a>
  `;
}

/**
 * Build output header for questions/flashcards
 */
export function buildOutputHeaderHTML(title, count, activityType, hasVideoInfo = false) {
  const isPassage = activityType === 'passage';
  const isVideo = activityType === 'video' && hasVideoInfo;
  const formatIcon = isPassage 
    ? 'https://cf.quizizz.com/image/Passage.png'
    : (isVideo ? 'https://cf.quizizz.com/image/Video.png' : 'https://cf.quizizz.com/image/Assessment.png');
  const formatAlt = isPassage ? 'Passage' : (isVideo ? 'Interactive Video' : 'Assessment');
  
  return `
    <div class="format-header-row">
      <button class="content-back-btn visible" id="contentBackBtn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 12H5M12 19l-7-7 7-7"/>
        </svg>
      </button>
      <div class="format-header">
        <div class="format-icon">
          <img src="${formatIcon}" alt="${formatAlt}">
        </div>
        <div class="format-info">
          <p class="format-title">${escapeHtml(title)}</p>
          <p class="format-source">${count} question${count !== 1 ? 's' : ''}</p>
        </div>
      </div>
    </div>
  `;
}

