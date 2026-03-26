// Backend proxy API call handlers (replaces Portkey streaming)

import { parseQuestionsResponse, parseFlashcardsResponse } from './parser.js';
import { buildVideoPrompt, buildContentPrompt, buildPassagePrompt, buildFlashcardsPrompt, buildVideoFlashcardsPrompt, buildFormsImportPrompt, buildPdfPrompt, buildPdfFlashcardsPrompt } from './prompts.js';
import { getModel, getBackendUrl, getBackendDomain } from '../../shared/config.js';
import { getWaygroundTab } from '../utils/wayground-tab.js';
import { debugLog, errorLog } from '../../shared/debug.js';

// Request timeout in milliseconds (60 seconds)
const API_TIMEOUT_MS = 60000;

// Maximum silent retries for parse failures
const MAX_SILENT_RETRIES = 1;

/**
 * Call the Wayground backend proxy API
 * Executes in authenticated tab context to include cookies
 * @param {string} prompt - The prompt to send
 * @param {Object} apiOptions - Optional API options (files, maxTokens)
 * @returns {Promise<string>} - Raw text response from the API
 */
async function callBackendProxy(prompt, apiOptions = {}) {
  debugLog('Calling backend proxy...');

  const backendDomain = getBackendDomain();
  const { tabId, created } = await getWaygroundTab({ needsLoad: true, domain: backendDomain });
  const endpoint = `${getBackendUrl()}/extension/generate`;
  const model = getModel();

  debugLog('Backend config:', { endpoint, model, domain: backendDomain });

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: async (apiEndpoint, apiModel, apiPrompt, timeoutMs, options) => {
        try {
          // Extract CSRF token from cookies
          const getCsrfToken = () => {
            const match = document.cookie.match(/x-csrf-token=([^;]+)/);
            return match ? match[1] : null;
          };
          const csrfToken = getCsrfToken();

          const headers = {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          };

          if (csrfToken) {
            headers['x-csrf-token'] = csrfToken;
          }

          // Create AbortController for timeout
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

          // Build request body with optional files and custom maxTokens
          const { files = null, maxTokens = 40000 } = options || {};
          const body = {
            prompt: apiPrompt,
            model: apiModel,
            maxTokens,
            temperature: 0.7
          };
          if (files && files.length > 0) {
            body.files = files;
          }

          try {
            const response = await fetch(apiEndpoint, {
              method: 'POST',
              headers,
              credentials: 'include',
              signal: controller.signal,
              body: JSON.stringify(body)
            });

            clearTimeout(timeoutId);

            if (!response.ok) {
              const errorText = await response.text();
              
              // Parse error to detect specific error types
              let errorCode = null;
              try {
                const errorJson = JSON.parse(errorText);
                // Check for validation errors in data array
                if (errorJson.data && Array.isArray(errorJson.data)) {
                  const validationError = errorJson.data[0];
                  if (validationError?.code) {
                    errorCode = validationError.code;
                  }
                }
              } catch (e) {
                // Not JSON, use raw error
              }
              
              return { 
                success: false, 
                error: `API request failed (${response.status}): ${errorText}`,
                errorCode 
              };
            }

            const data = await response.json();

            if (!data.data?.success) {
              return { success: false, error: data.data?.message || 'API returned error' };
            }

            return { success: true, text: data.data.text };
          } catch (fetchErr) {
            clearTimeout(timeoutId);
            if (fetchErr.name === 'AbortError') {
              return { success: false, error: 'REQUEST_TIMEOUT', isTimeout: true };
            }
            throw fetchErr;
          }
        } catch (err) {
          // Check for network errors
          if (err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError')) {
            return { success: false, error: 'NETWORK_ERROR', isNetworkError: true };
          }
          return { success: false, error: err.message };
        }
      },
      args: [endpoint, model, prompt, API_TIMEOUT_MS, apiOptions]
    });

    const result = results[0]?.result;

    if (!result?.success) {
      // Translate error codes to user-friendly messages
      if (result?.isTimeout) {
        throw new Error('Generation timed out. The content may be too long — try selecting less text.');
      }
      if (result?.isNetworkError) {
        throw new Error('Network error. Please check your internet connection and try again.');
      }
      // Handle content too large error
      if (result?.errorCode === 'too_big' || result?.error?.includes('too_big')) {
        throw new Error('The content is too long to process. Please select some part of the text and try again.');
      }
      throw new Error(result?.error || 'Failed to call backend proxy');
    }

    debugLog('Backend response received');
    return result.text;
  } finally {
    // Clean up temporary tab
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
 * Make a question generation API call via backend proxy
 * Includes silent retry on parse failures (iterative to prevent stack overflow)
 * @param {Object} port - Chrome port for messaging
 * @param {string} prompt - The prompt to send
 * @param {Object} config - Additional configuration
 */
export async function streamAPICall(port, prompt, config = {}) {
  const {
    questionType = 'review',
    dokLevels = [],
    sourceTitle = '',
    useSourceAsQuizTitle = false,
    apiOptions = {}
  } = config;

  let retryCount = 0;
  let lastError = null;

  // Show start message
  port.postMessage({ type: 'start', message: 'Starting question generation...' });

  // Iterative retry loop (prevents stack overflow)
  while (retryCount <= MAX_SILENT_RETRIES) {
    debugLog('Starting generation via backend proxy...', retryCount > 0 ? `(retry ${retryCount})` : '');

    try {
      // Call backend proxy (non-streaming)
      const responseText = await callBackendProxy(prompt, apiOptions);

      debugLog('Parsing response...');

      // Parse the response
      let parsed;
      try {
        parsed = await parseQuestionsResponse(responseText);
      } catch (parseError) {
        // Silent retry on parse failure
        if (retryCount < MAX_SILENT_RETRIES) {
          debugLog('Parse failed, silently retrying...', parseError.message);
          retryCount++;
          lastError = parseError;
          continue;
        }
        throw parseError;
      }

      const dokArray = Array.isArray(dokLevels) ? dokLevels : [];

      // Determine quiz title
      let quizTitle;
      if (useSourceAsQuizTitle) {
        quizTitle = sourceTitle;
      } else {
        quizTitle = parsed.quiz_title || `Quiz: ${sourceTitle.substring(0, 40)}`;
      }
      if (quizTitle.length > 50) {
        quizTitle = quizTitle.substring(0, 47) + '...';
      }

      // Emit questions one by one for UI feedback
      const questions = parsed.questions || [];
      
      // If no questions were parsed, retry silently
      if (questions.length === 0 && !parsed.noContent && retryCount < MAX_SILENT_RETRIES) {
        debugLog('No questions parsed, silently retrying...');
        retryCount++;
        continue;
      }
      
      for (let i = 0; i < questions.length; i++) {
        port.postMessage({
          type: 'question',
          question: questions[i],
          index: i,
          quizTitle: quizTitle
        });

        // Small delay between questions for visual feedback (50ms)
        if (i < questions.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }

      // Send done message (include passageText if AI returned it)
      const doneMessage = {
        type: 'done',
        questions: questions,
        questionType: questionType,
        dokLevels: dokArray,
        quizTitle: quizTitle
      };
      if (parsed.passage_text) {
        doneMessage.passageText = parsed.passage_text;
      }
      port.postMessage(doneMessage);

      // Success - exit retry loop
      return;

    } catch (error) {
      lastError = error;
      
      // Determine if error is retryable
      // Parse errors (JSON parsing failures) ARE retryable - LLM might return valid JSON on retry
      // Timeout and network errors ARE retryable - might be transient
      // Auth errors and other server errors should NOT be retried
      const isParseError = error.message?.includes('Failed to parse');
      const isTimeoutError = error.message?.includes('timed out');
      const isNetworkError = error.message?.includes('Network error');
      const isRetryableError = isParseError || isTimeoutError || isNetworkError;
      
      if (isRetryableError && retryCount < MAX_SILENT_RETRIES) {
        debugLog('Generation error, silently retrying...', error.message);
        retryCount++;
        continue;
      }
      
      // Max retries reached or non-retryable error
      errorLog('Generation error:', error);
      port.postMessage({ type: 'error', error: error.message });
      return;
    }
  }

  // If we exit the loop without returning, send the last error
  if (lastError) {
    errorLog('Generation failed after retries:', lastError);
    port.postMessage({ type: 'error', error: lastError.message });
  }
}

/**
 * Make a flashcard generation API call via backend proxy
 * Includes silent retry on parse failures (iterative to prevent stack overflow)
 * @param {Object} port - Chrome port for messaging
 * @param {string} prompt - The prompt to send
 * @param {string} sourceTitle - Source title for the set
 */
export async function streamFlashcardsAPICall(port, prompt, sourceTitle = '', apiOptions = {}) {
  let retryCount = 0;
  let lastError = null;

  // Show start message
  port.postMessage({ type: 'start', message: 'Starting flashcard generation...' });

  // Iterative retry loop (prevents stack overflow)
  while (retryCount <= MAX_SILENT_RETRIES) {
    debugLog('Starting flashcard generation via backend proxy...', retryCount > 0 ? `(retry ${retryCount})` : '');

    try {
      // Call backend proxy (non-streaming)
      const responseText = await callBackendProxy(prompt, apiOptions);

      debugLog('Parsing flashcard response...');

      // Parse the response (flashcard parser doesn't throw, returns empty array on failure)
      const parsed = await parseFlashcardsResponse(responseText);

      let setTitle = parsed.set_title || sourceTitle || 'Flashcard Set';
      if (setTitle.length > 50) {
        setTitle = setTitle.substring(0, 47) + '...';
      }

      // Emit flashcards one by one for UI feedback
      const flashcards = parsed.flashcards || [];
      
      // If no flashcards were parsed and not noContent, retry silently
      if (flashcards.length === 0 && !parsed.noContent && retryCount < MAX_SILENT_RETRIES) {
        debugLog('No flashcards parsed, silently retrying...');
        retryCount++;
        continue;
      }
      
      for (let i = 0; i < flashcards.length; i++) {
        port.postMessage({
          type: 'flashcard',
          flashcard: flashcards[i],
          index: i,
          setTitle: setTitle
        });

        // Small delay between flashcards (50ms)
        if (i < flashcards.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      }

      debugLog('Sending done message with', flashcards.length, 'flashcards');

      // Send done message
      port.postMessage({
        type: 'done',
        isFlashcard: true,
        flashcards: flashcards,
        setTitle: setTitle
      });

      // Success - exit retry loop
      return;

    } catch (error) {
      lastError = error;
      
      // Determine if error is retryable (same logic as questions)
      // Parse errors, timeout, and network errors are retryable
      const isParseError = error.message?.includes('Failed to parse');
      const isTimeoutError = error.message?.includes('timed out');
      const isNetworkError = error.message?.includes('Network error');
      const isRetryableError = isParseError || isTimeoutError || isNetworkError;
      
      if (isRetryableError && retryCount < MAX_SILENT_RETRIES) {
        debugLog('Flashcard generation error, silently retrying...', error.message);
        retryCount++;
        continue;
      }
      
      // Max retries reached or non-retryable error
      errorLog('Flashcard generation error:', error);
      port.postMessage({ type: 'error', error: error.message });
      return;
    }
  }

  // If we exit the loop without returning, send the last error
  if (lastError) {
    errorLog('Flashcard generation failed after retries:', lastError);
    port.postMessage({ type: 'error', error: lastError.message });
  }
}

/**
 * Generate questions from video
 */
export async function generateQuestionsStreaming(port, config) {
  const {
    videoInfo,
    questionCount = 'Automatic',
    questionTypes = ['automatic'],
    dokLevels = [],
    customInstructions = '',
    gradeLevel = 'Middle School',
    sourceContext = 'youtube'
  } = config;

  // Validate videoInfo
  if (!videoInfo || !videoInfo.videoId) {
    port.postMessage({
      type: 'error',
      error: 'Invalid video information. Please refresh the page and try again.'
    });
    return;
  }

  const { videoId, title, url, duration } = videoInfo;
  const videoUrl = url || `https://www.youtube.com/watch?v=${videoId}`;

  const prompt = buildVideoPrompt({
    videoUrl,
    title,
    gradeLevel,
    questionCount,
    questionTypes,
    dokLevels,
    customInstructions,
    sourceContext,
    duration
  });

  await streamAPICall(port, prompt, {
    questionType: 'review',
    dokLevels,
    sourceTitle: title,
    useSourceAsQuizTitle: true
  });
}

/**
 * Generate questions from content
 */
export async function generateQuestionsFromContentStreaming(port, config) {
  const {
    contentInfo,
    questionCount = 'Automatic',
    questionTypes = ['automatic'],
    dokLevels = [],
    customInstructions = '',
    gradeLevel = 'Middle School',
    activityType = 'assessment',
    sourceContext = 'webpage'
  } = config;

  // Validate contentInfo
  const isPdf = !!contentInfo?.pdfUrl;
  if (!contentInfo || (!contentInfo.content && !isPdf)) {
    port.postMessage({
      type: 'error',
      error: 'No content found to generate questions from. Please try again.'
    });
    return;
  }

  const { title, content, url, siteName, pdfUrl } = contentInfo;

  // Skip word count validation for PDFs (content extraction happens server-side)
  if (!isPdf) {
    // Check for minimal content (10 words minimum)
    const wordCount = content?.split(/\s+/).length || 0;
    if (wordCount < 10) {
      port.postMessage({
        type: 'noContent',
        message: "Not enough text to generate questions. Please select more content (at least a few sentences)."
      });
      return;
    }
  }

  // Choose the appropriate prompt builder based on source and activity type
  const isPassage = activityType === 'passage';
  const isFormsImport = sourceContext === 'googleForm';

  let prompt;
  let apiOptions = {};

  if (isPdf) {
    // PDF: use PDF-specific prompt, content is provided via files array
    prompt = buildPdfPrompt({
      title,
      pdfUrl,
      gradeLevel,
      questionCount,
      questionTypes,
      dokLevels,
      customInstructions,
      activityType
    });
    apiOptions = { files: [{ url: pdfUrl }], maxTokens: 20000 };
  } else if (isFormsImport) {
    // Google Forms: use import prompt (imports questions as-is)
    prompt = buildFormsImportPrompt({
      title,
      content,
      gradeLevel
    });
  } else {
    const promptBuilder = isPassage ? buildPassagePrompt : buildContentPrompt;
    prompt = promptBuilder({
      title,
      content,
      url,
      siteName,
      gradeLevel,
      questionCount,
      questionTypes,
      dokLevels,
      customInstructions,
      activityType,
      sourceContext
    });
  }

  await streamAPICall(port, prompt, {
    questionType: !questionTypes.includes('automatic') && questionTypes.includes('open') && !questionTypes.includes('mcq') ? 'intro' : 'review',
    dokLevels,
    sourceTitle: title,
    useSourceAsQuizTitle: false,
    apiOptions
  });
}

/**
 * Generate flashcards
 */
export async function generateFlashcardsStreaming(port, config) {
  const {
    contentInfo,
    cardCount = 'Automatic',
    customInstructions = '',
    gradeLevel = 'Middle School',
    sourceContext = 'webpage'
  } = config;

  // Validate contentInfo exists
  if (!contentInfo) {
    port.postMessage({
      type: 'error',
      error: 'No content found to generate flashcards from. Please try again.'
    });
    return;
  }

  // Check if this is YouTube video (contentInfo has videoId instead of content)
  const isYouTube = sourceContext === 'youtube' || (contentInfo?.videoId && !contentInfo?.content);

  if (isYouTube) {
    // Validate YouTube info
    if (!contentInfo.videoId) {
      port.postMessage({
        type: 'error',
        error: 'Invalid video information. Please refresh the page and try again.'
      });
      return;
    }
    
    // YouTube video flashcard generation
    const { videoId, title, url } = contentInfo;
    const videoUrl = url || `https://www.youtube.com/watch?v=${videoId}`;

    const prompt = buildVideoFlashcardsPrompt({
      videoUrl,
      title,
      gradeLevel,
      cardCount,
      customInstructions
    });

    await streamFlashcardsAPICall(port, prompt, title);
    return;
  }

  // Content-based flashcard generation
  const isPdf = !!contentInfo?.pdfUrl;
  const { title, content, pdfUrl } = contentInfo;

  // Skip word count validation for PDFs (content extraction happens server-side)
  if (!isPdf) {
    // Check for minimal content (10 words minimum)
    const wordCount = content?.split(/\s+/).length || 0;
    if (wordCount < 10) {
      port.postMessage({
        type: 'noContent',
        message: "Not enough text to generate flashcards. Please select more content (at least a few sentences)."
      });
      return;
    }
  }

  let prompt;
  let apiOptions = {};

  if (isPdf) {
    // PDF: use PDF-specific prompt, content is provided via files array
    prompt = buildPdfFlashcardsPrompt({
      title,
      pdfUrl,
      gradeLevel,
      cardCount,
      customInstructions
    });
    apiOptions = { files: [{ url: pdfUrl }], maxTokens: 20000 };
  } else {
    prompt = buildFlashcardsPrompt({
      title,
      content,
      gradeLevel,
      cardCount,
      customInstructions,
      sourceContext
    });
  }

  await streamFlashcardsAPICall(port, prompt, title, apiOptions);
}
