// Export flashcards to Wayground

import { debugLog, errorLog } from '../../shared/debug.js';
import { getWaygroundBase } from '../../shared/config.js';
import { getWaygroundTab } from '../utils/wayground-tab.js';
import { 
  generateObjectId, 
  createWaygroundQuiz, 
  publishQuiz,
  buildDefaultTheme
} from './helpers.js';

/**
 * Validate flashcards array before export
 * @throws {Error} If flashcards are invalid
 */
function validateFlashcards(flashcards) {
  if (!flashcards || !Array.isArray(flashcards)) {
    throw new Error('No flashcards to export');
  }
  
  if (flashcards.length === 0) {
    throw new Error('No flashcards to export');
  }
  
  // Validate each flashcard has required fields
  for (let i = 0; i < flashcards.length; i++) {
    const card = flashcards[i];
    if (!card || typeof card !== 'object') {
      throw new Error(`Invalid flashcard at index ${i}`);
    }
    if (!card.front || typeof card.front !== 'string' || card.front.trim() === '') {
      throw new Error(`Flashcard ${i + 1} is missing front text`);
    }
    if (!card.back || typeof card.back !== 'string' || card.back.trim() === '') {
      throw new Error(`Flashcard ${i + 1} is missing back text`);
    }
  }
}

/**
 * Build a flashcard question structure
 */
function buildFlashcardQuestion(card, index) {
  const questionId = generateObjectId();
  const theme = buildDefaultTheme();
  
  return {
    _id: questionId,
    type: 'FLASHCARD',
    time: 30000,
    structure: {
      answer: 0,
      kind: 'FLASHCARD',
      options: [{
        _id: generateObjectId(),
        math: { latex: [], template: null },
        type: 'text',
        hasMath: false,
        media: [],
        text: `<p>${card.back.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
      }],
      settings: {
        hasCorrectAnswer: true,
        fibDataType: 'string',
        canSubmitCustomResponse: false,
        doesOptionHaveMultipleTargets: false
      },
      marks: { correct: 1, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: `<p>${card.front.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
        _id: generateObjectId()
      },
      explain: {
        math: { latex: [], template: null },
        type: '',
        hasMath: false,
        media: [],
        text: ''
      },
      theme,
      graphs: [],
      hints: [],
      order: 'asc',
      hasMath: false,
      queries: [],
      media: {},
      elements: []
    },
    index: index + 1,
    startedAt: '',
    v: 0,
    clones: [],
    published: false,
    deleted: false,
    isSuperParent: false,
    metaData: {},
    topics: [],
    standards: [],
    marksUpdated: false,
    state: '',
    metadata: {},
    standardIds: []
  };
}

/**
 * Save flashcards to Wayground as draft (no publish)
 */
export async function saveFlashcardsToWayground(flashcards, setTitle = 'AI Generated Flashcards', subject = 'Science', gradeLevel = 'Middle School') {
  // Validate flashcards before proceeding
  validateFlashcards(flashcards);
  
  debugLog('[WG Extension] Saving flashcards to Wayground (draft)...', { 
    flashcardCount: flashcards.length, 
    setTitle,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create flashcard quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: setTitle,
      subject,
      gradeLevel,
      type: 'flashcard'
    }, tabId);
    
    debugLog('[WG Extension] Flashcard quiz created:', { quizId, versionId });
    
    // Step 2: Add flashcards as questions in batches
    const questionsToAdd = flashcards.map((card, index) => 
      buildFlashcardQuestion(card, index)
    );
    
    const batchSize = 5;
    const batchErrors = [];
    let successfulFlashcards = 0;
    
    for (let i = 0; i < questionsToAdd.length; i += batchSize) {
      const batch = questionsToAdd.slice(i, i + batchSize);
      const batchIndex = Math.floor(i / batchSize) + 1;
      
      const result = await chrome.scripting.executeScript({
        target: { tabId },
        func: async (qId, vId, questions, baseUrl) => {
          try {
            const getCsrfToken = () => {
              const match = document.cookie.match(/x-csrf-token=([^;]+)/);
              return match ? match[1] : null;
            };
            const csrfToken = getCsrfToken();

            const headers = {
              'Content-Type': 'application/json',
              'Accept': 'application/json, text/plain, */*',
              'x-component-type': 'adminv3'
            };

            if (csrfToken) {
              headers['x-csrf-token'] = csrfToken;
            }

            const response = await fetch(
              `${baseUrl}/_quizserver/main/v3/quiz/${qId}/version/${vId}/questions`,
              {
                method: 'POST',
                headers,
                credentials: 'include',
                body: JSON.stringify({
                  questions: questions,
                  index: questions[0].index,
                  aiMeta: {}
                })
              }
            );

            const data = await response.json();

            if (!response.ok) {
              throw new Error(`Failed to add flashcards: ${response.status} - ${JSON.stringify(data)}`);
            }

            return { success: true, data, count: questions.length };
          } catch (e) {
            return { success: false, error: e.message };
          }
        },
        args: [quizId, versionId, batch, getWaygroundBase()]
      });

      const addResult = result[0]?.result;
      if (!addResult?.success) {
        errorLog(`[WG Extension] Flashcard batch ${batchIndex} failed:`, addResult?.error);
        batchErrors.push({ batch: batchIndex, count: batch.length, error: addResult?.error });
      } else {
        successfulFlashcards += batch.length;
      }
    }

    // Report if any batches failed
    let warning = null;
    if (batchErrors.length > 0) {
      const failedCount = batchErrors.reduce((sum, e) => sum + e.count, 0);
      errorLog(`[WG Extension] ${batchErrors.length} batch(es) failed, ${failedCount} flashcards may be missing`);
      warning = `${failedCount} flashcard${failedCount > 1 ? 's' : ''} could not be saved. Please check and add any missing cards.`;
    }

    debugLog(`[WG Extension] Flashcards added: ${successfulFlashcards}/${flashcards.length}`);

    // NO publish step - just save as draft

    // Clean up
    if (created) {
      await chrome.tabs.remove(tabId);
    }

    const quizUrl = `${getWaygroundBase()}/admin/quiz/${quizId}`;
    return { 
      success: true, 
      quizUrl, 
      quizId, 
      versionId,
      warning,
      savedCount: successfulFlashcards,
      totalCount: flashcards.length
    };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

/**
 * Export flashcards to Wayground (with publish)
 */
export async function exportFlashcardsToWayground(flashcards, setTitle = 'AI Generated Flashcards', subject = 'Science', gradeLevel = 'Middle School') {
  // Validate flashcards before proceeding
  validateFlashcards(flashcards);
  
  debugLog('[WG Extension] Exporting flashcards to Wayground...', { 
    flashcardCount: flashcards.length, 
    setTitle,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create flashcard quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: setTitle,
      subject,
      gradeLevel,
      type: 'flashcard'
    }, tabId);
    
    debugLog('[WG Extension] Flashcard quiz created:', { quizId, versionId });
    
    // Step 2: Add flashcards as questions in batches
    const questionsToAdd = flashcards.map((card, index) => 
      buildFlashcardQuestion(card, index)
    );
    
    const batchSize = 5;
    const batchErrors = [];
    let successfulFlashcards = 0;
    
    for (let i = 0; i < questionsToAdd.length; i += batchSize) {
      const batch = questionsToAdd.slice(i, i + batchSize);
      const batchIndex = Math.floor(i / batchSize) + 1;
      
      const result = await chrome.scripting.executeScript({
        target: { tabId },
        func: async (qId, vId, questions, baseUrl) => {
          try {
            const getCsrfToken = () => {
              const match = document.cookie.match(/x-csrf-token=([^;]+)/);
              return match ? match[1] : null;
            };
            const csrfToken = getCsrfToken();

            const headers = {
              'Content-Type': 'application/json',
              'Accept': 'application/json, text/plain, */*',
              'x-component-type': 'adminv3'
            };

            if (csrfToken) {
              headers['x-csrf-token'] = csrfToken;
            }

            const response = await fetch(
              `${baseUrl}/_quizserver/main/v3/quiz/${qId}/version/${vId}/questions`,
              {
                method: 'POST',
                headers,
                credentials: 'include',
                body: JSON.stringify({
                  questions: questions,
                  index: questions[0].index,
                  aiMeta: {}
                })
              }
            );

            const data = await response.json();

            if (!response.ok) {
              throw new Error(`Failed to add flashcards: ${response.status} - ${JSON.stringify(data)}`);
            }

            return { success: true, data, count: questions.length };
          } catch (e) {
            return { success: false, error: e.message };
          }
        },
        args: [quizId, versionId, batch, getWaygroundBase()]
      });

      const addResult = result[0]?.result;
      if (!addResult?.success) {
        errorLog(`[WG Extension] Flashcard batch ${batchIndex} failed:`, addResult?.error);
        batchErrors.push({ batch: batchIndex, count: batch.length, error: addResult?.error });
      } else {
        successfulFlashcards += batch.length;
      }
    }

    // Report if any batches failed
    let warning = null;
    if (batchErrors.length > 0) {
      const failedCount = batchErrors.reduce((sum, e) => sum + e.count, 0);
      errorLog(`[WG Extension] ${batchErrors.length} batch(es) failed, ${failedCount} flashcards may be missing`);
      warning = `${failedCount} flashcard${failedCount > 1 ? 's' : ''} could not be saved. Please check and add any missing cards.`;
    }

    debugLog(`[WG Extension] Flashcards added: ${successfulFlashcards}/${flashcards.length}`);

    // Step 3: Publish
    const publishResult = await publishQuiz(tabId, quizId, versionId);
    let publishWarning = null;
    if (publishResult?.success) {
      debugLog('[WG Extension] Flashcard quiz published');
    } else {
      errorLog('[WG Extension] Flashcard publish warning:', publishResult?.error);
      publishWarning = publishResult?.error || 'Flashcards were saved but publishing failed. You can publish them manually from Wayground.';
    }
    
    // Combine batch warning and publish warning if both exist
    let combinedWarning = warning;
    if (publishWarning) {
      combinedWarning = warning 
        ? `${warning} Also: ${publishWarning}`
        : publishWarning;
    }
    
    // Clean up
    if (created) {
      await chrome.tabs.remove(tabId);
    }
    
    const quizUrl = `${getWaygroundBase()}/admin/quiz/${quizId}`;
    return {
      success: true,
      quizUrl,
      quizId,
      warning: combinedWarning,
      publishWarning,
      savedCount: successfulFlashcards,
      totalCount: flashcards.length
    };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

