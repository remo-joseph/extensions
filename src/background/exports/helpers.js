// Shared helpers for Wayground export operations

import { getWaygroundTab, waitForTabLoad } from '../utils/wayground-tab.js';
import { getWaygroundBase } from '../../shared/config.js';
import { TIMEOUTS } from '../../shared/constants.js';

// Export operation timeout (passed to injected scripts)
const EXPORT_TIMEOUT_MS = TIMEOUTS.EXPORT_OPERATION;

// Counter for generating unique ObjectIds within the same millisecond
let objectIdCounter = 0;
let lastObjectIdTimestamp = 0;

/**
 * Generate a MongoDB-style ObjectId
 * Uses milliseconds + counter to prevent collisions on rapid calls
 */
export function generateObjectId() {
  const now = Date.now();
  
  // Reset counter if we're in a new millisecond
  if (now !== lastObjectIdTimestamp) {
    objectIdCounter = 0;
    lastObjectIdTimestamp = now;
  } else {
    objectIdCounter++;
  }
  
  // Use milliseconds (first 11 hex chars) + counter (2 hex chars) + random (11 hex chars) = 24 chars
  const timestamp = now.toString(16).padStart(11, '0');
  const counter = objectIdCounter.toString(16).padStart(2, '0');
  const random = 'xxxxxxxxxxx'.replace(/x/g, () => 
    Math.floor(Math.random() * 16).toString(16)
  );
  return timestamp + counter + random;
}

/**
 * Convert grade level string to Wayground format
 */
export function gradeToWaygroundFormat(gradeLevel) {
  const gradeMapping = {
    'Elementary School': ['1', '5'],
    'Middle School': ['6', '8'],
    'High School': ['9', '12'],
    'University': ['13', '13'],
    'Vocational Training': ['15', '15'],
    'Professional Development': ['14', '14']
  };
  return gradeMapping[gradeLevel] || ['6', '8'];
}

/**
 * Extract YouTube video ID from URL
 */
export function extractYouTubeVideoId(url) {
  if (!url) return null;
  
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([^&\s?]+)/,
    /v=([^&\s]+)/
  ];
  
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }
  
  return null;
}

/**
 * Convert timestamp string (MM:SS or HH:MM:SS) to seconds
 */
export function timestampToSeconds(timestamp) {
  if (!timestamp) return 0;
  
  // Handle string timestamps like "02:30" or "1:02:30"
  if (typeof timestamp === 'string' && timestamp.includes(':')) {
    const parts = timestamp.split(':').map(p => parseInt(p.trim(), 10) || 0);
    
    if (parts.length === 2) {
      // MM:SS format
      return parts[0] * 60 + parts[1];
    } else if (parts.length === 3) {
      // HH:MM:SS format
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  
  // Handle numeric timestamps (already in seconds)
  const numeric = parseInt(timestamp, 10);
  if (!isNaN(numeric)) {
    return numeric;
  }
  
  return 0;
}

/**
 * Create a quiz on Wayground
 * @param {Object} config - Quiz configuration
 * @returns {Promise<{quizId: string, versionId: string}>}
 */
export async function createWaygroundQuiz(config, tabId) {
  const { title, subject, gradeLevel, type = 'quiz' } = config;
  const gradeArray = gradeToWaygroundFormat(gradeLevel);
  
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (quizTitle, subjects, grade, quizType, timeoutMs, baseUrl) => {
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

        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const response = await fetch(`${baseUrl}/_quizserver/main/v3/quiz`, {
            method: 'POST',
            headers,
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({
              name: quizTitle,
              subjects: subjects,
              grade: grade,
              type: quizType
            })
          });
          
          clearTimeout(timeoutId);
          
          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Failed to create quiz: ${response.status} - ${errorText}`);
          }
          
          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            throw new Error('Export timed out. Please try again.');
          }
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [title, [subject], gradeArray, type, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });
  
  const quizResult = result[0]?.result;
  if (!quizResult?.success) {
    throw new Error(quizResult?.error || 'Failed to create quiz');
  }
  
  const quizData = quizResult.data;
  const quizId = quizData.data?.quiz?._id;
  let versionId = quizData.data?.quiz?.draft?._id;
  
  // Try to extract version ID from versions array if draft ID not available
  if (!versionId && quizData.data?.quiz?.versions?.[0]?._id) {
    versionId = quizData.data.quiz.versions[0]._id;
  }
  
  if (!quizId || !versionId) {
    throw new Error('Invalid quiz response - missing quiz ID or version ID');
  }
  
  return { quizId, versionId };
}

/**
 * Add questions to a quiz
 */
export async function addQuestionsToQuiz(tabId, quizId, versionId, questions, index = 0) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (qId, vId, questionsData, idx, timeoutMs, baseUrl) => {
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
        
        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        
        try {
          const response = await fetch(`${baseUrl}/_quizserver/main/v3/quiz/${qId}/version/${vId}/questions`, {
            method: 'POST',
            headers,
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({
              questions: questionsData,
              index: idx
            })
          });
          
          clearTimeout(timeoutId);
          
          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Failed to add questions: ${response.status} - ${errorText}`);
          }
          
          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            throw new Error('Export timed out. Please try again.');
          }
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [quizId, versionId, questions, index, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });
  
  const addResult = result[0]?.result;
  if (!addResult?.success) {
    throw new Error(addResult?.error || 'Failed to add questions');
  }
  
  return addResult.data;
}

/**
 * Update questions in a quiz (PATCH)
 * Used to update comprehension parent question with passage text
 */
export async function updateQuestionsInQuiz(tabId, quizId, versionId, updates) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (qId, vId, updatesData, timeoutMs, baseUrl) => {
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
        
        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        
        try {
          const response = await fetch(`${baseUrl}/_quizserver/main/v3/quiz/${qId}/version/${vId}/questions`, {
            method: 'PATCH',
            headers,
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({
              updates: updatesData
            })
          });
          
          clearTimeout(timeoutId);
          
          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Failed to update questions: ${response.status} - ${errorText}`);
          }
          
          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            throw new Error('Export timed out. Please try again.');
          }
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [quizId, versionId, updates, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });
  
  const updateResult = result[0]?.result;
  if (!updateResult?.success) {
    throw new Error(updateResult?.error || 'Failed to update questions');
  }
  
  return updateResult.data;
}

/**
 * Add children questions to a parent (for passages)
 */
export async function addChildrenQuestions(tabId, quizId, versionId, parentId, children) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (qId, vId, pId, childQuestions, timeoutMs, baseUrl) => {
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
        
        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        
        try {
          const response = await fetch(`${baseUrl}/_quizserver/main/v3/quiz/${qId}/version/${vId}/questions/${pId}/children`, {
            method: 'POST',
            headers,
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({
              questions: childQuestions
            })
          });
          
          clearTimeout(timeoutId);
          
          if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Failed to add children: ${response.status} - ${errorText}`);
          }
          
          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            throw new Error('Export timed out. Please try again.');
          }
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [quizId, versionId, parentId, children, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });
  
  const addResult = result[0]?.result;
  if (!addResult?.success) {
    throw new Error(addResult?.error || 'Failed to add children questions');
  }
  
  return addResult.data;
}

/**
 * Publish a quiz (requires tabId)
 */
export async function publishQuiz(tabId, quizId, versionId) {
  const result = await chrome.scripting.executeScript({
    target: { tabId },
    func: async (qId, vId, timeoutMs, baseUrl) => {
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
        
        // Create AbortController for timeout
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        
        try {
          const response = await fetch(`${baseUrl}/_quizserver/main/v2/quiz/${qId}/version/${vId}/publish`, {
            method: 'POST',
            headers,
            credentials: 'include',
            signal: controller.signal,
            body: JSON.stringify({ premiumUse: false })
          });
          
          clearTimeout(timeoutId);
          
          if (!response.ok) {
            const errorText = await response.text();
            return { success: false, error: errorText };
          }
          
          const data = await response.json();
          return { success: true, data };
        } catch (fetchErr) {
          clearTimeout(timeoutId);
          if (fetchErr.name === 'AbortError') {
            return { success: false, error: 'Export timed out. Please try again.' };
          }
          throw fetchErr;
        }
      } catch (err) {
        return { success: false, error: err.message };
      }
    },
    args: [quizId, versionId, EXPORT_TIMEOUT_MS, getWaygroundBase()]
  });
  
  return result[0]?.result;
}

/**
 * Publish a quiz by ID (handles getting tab)
 */
export async function publishQuizById(quizId, versionId) {
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    const result = await publishQuiz(tabId, quizId, versionId);
    
    // Clean up temporary tab
    if (created) {
      await chrome.tabs.remove(tabId);
    }
    
    if (result?.success) {
      return { success: true, quizId };
    } else {
      throw new Error(result?.error || 'Failed to publish quiz');
    }
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

/**
 * Build a default theme object for questions
 */
export function buildDefaultTheme() {
  return {
    titleFontFamily: 'Quicksand',
    fontFamily: 'Quicksand',
    fontColor: { text: '#5D2057' },
    background: { color: '#FFFFFF', image: '', video: '' },
    shape: { largeShapeColor: '#E9E0F3', smallShapeColor: '#9A4292' }
  };
}

/**
 * Build default settings for questions
 */
export function buildDefaultSettings(hasCorrectAnswer = true) {
  return {
    hasCorrectAnswer,
    fibDataType: 'string',
    canSubmitCustomResponse: false,
    doesOptionHaveMultipleTargets: false
  };
}

