// JSON parsing utilities for AI responses

import { debugLog, errorLog } from '../../shared/debug.js';

/**
 * Fix unescaped quotes in JSON strings
 */
export function fixUnescapedQuotes(jsonStr) {
  return jsonStr.replace(/"([^"\\]*(\\.[^"\\]*)*)"/g, (match, content) => {
    if (content.includes('"') && !content.includes('\\"')) {
      const escaped = content.replace(/"/g, '\\"');
      return `"${escaped}"`;
    }
    return match;
  });
}

/**
 * Parse questions JSON from AI response with multiple fallback strategies
 * @param {string} content - Raw AI response content
 * @returns {Promise<Object>} - Parsed questions object
 */
export async function parseQuestionsResponse(content) {
  let parsedQuestions;
  
  // Strategy 1: Try to extract JSON object from response
  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      let jsonStr = jsonMatch[0];
      jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1');
      jsonStr = fixUnescapedQuotes(jsonStr);
      parsedQuestions = JSON.parse(jsonStr);
      debugLog('[WG Extension] Successfully parsed JSON (Strategy 1)');
      // Preserve noContent flag if present
      if (parsedQuestions.noContent === true) {
        return parsedQuestions;
      }
      return parsedQuestions;
    }
  } catch (err) {
    debugLog('[WG Extension] Strategy 1 failed:', err.message);
  }
  
  // Strategy 2: Try parsing the entire content
  try {
    let jsonStr = content.trim();
    jsonStr = jsonStr.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
    jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1');
    jsonStr = fixUnescapedQuotes(jsonStr);
    parsedQuestions = JSON.parse(jsonStr);
    debugLog('[WG Extension] Successfully parsed JSON (Strategy 2)');
    // Preserve noContent flag if present
    if (parsedQuestions.noContent === true) {
      return parsedQuestions;
    }
    return parsedQuestions;
  } catch (err) {
    debugLog('[WG Extension] Strategy 2 failed:', err.message);
  }
  
  // Strategy 3: Try to find and parse just the questions array
  try {
    const arrayMatch = content.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      let arrayStr = arrayMatch[0];
      arrayStr = arrayStr.replace(/,(\s*])/g, '$1');
      const questionsArray = JSON.parse(arrayStr);
      debugLog('[WG Extension] Successfully parsed JSON (Strategy 3 - array only)');
      return { questions: questionsArray };
    }
  } catch (err) {
    debugLog('[WG Extension] Strategy 3 failed:', err.message);
  }
  
  // Strategy 4: Auto-close incomplete JSON
  try {
    let jsonStr = content.match(/\{[\s\S]*/)?.[0] || content;
    
    const openBraces = (jsonStr.match(/\{/g) || []).length;
    const closeBraces = (jsonStr.match(/\}/g) || []).length;
    const openBrackets = (jsonStr.match(/\[/g) || []).length;
    const closeBrackets = (jsonStr.match(/\]/g) || []).length;
    
    for (let i = 0; i < openBraces - closeBraces; i++) {
      jsonStr += '}';
    }
    for (let i = 0; i < openBrackets - closeBrackets; i++) {
      jsonStr += ']';
    }
    
    jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1');
    parsedQuestions = JSON.parse(jsonStr);
    debugLog('[WG Extension] Successfully parsed JSON (Strategy 4 - auto-close)');
    // Preserve noContent flag if present
    if (parsedQuestions.noContent === true) {
      return parsedQuestions;
    }
    return parsedQuestions;
  } catch (err) {
    debugLog('[WG Extension] Strategy 4 failed:', err.message);
  }
  
  throw new Error(`Failed to parse questions. Content preview: ${content.substring(0, 500)}...`);
}

/**
 * Parse flashcards JSON from AI response
 * @param {string} content - Raw AI response content
 * @returns {Promise<Object>} - Parsed flashcards object
 */
export async function parseFlashcardsResponse(content) {
  try {
    // Try to extract JSON from the response
    let jsonContent = content;
    
    // Remove markdown code blocks if present
    const codeBlockMatch = content.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (codeBlockMatch) {
      jsonContent = codeBlockMatch[1].trim();
    }
    
    // Try to find JSON object
    const jsonMatch = jsonContent.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      jsonContent = jsonMatch[0];
    }
    
    // Fix common JSON issues
    jsonContent = fixUnescapedQuotes(jsonContent);
    
    const parsed = JSON.parse(jsonContent);
    
    // Preserve noContent flag if present
    if (parsed.noContent === true) {
      return {
        noContent: true,
        message: parsed.message || "This content doesn't contain meaningful educational content to generate flashcards from.",
        set_title: parsed.set_title || 'Flashcard Set',
        flashcards: []
      };
    }
    
    return {
      set_title: parsed.set_title || 'Flashcard Set',
      flashcards: parsed.flashcards || []
    };
  } catch (error) {
    errorLog('[WG Extension] Failed to parse flashcards:', error);
    // Throw error instead of silently returning empty array
    // This allows the UI to show an appropriate error message
    throw new Error('Failed to parse flashcard response. Please try again.');
  }
}

/**
 * Try to extract completed questions incrementally from partial JSON
 * Used for streaming to show questions as they arrive
 * @param {string} accumulated - Accumulated response content
 * @param {number} lastIndex - Last index processed
 * @returns {Object} - Partial result with questions found so far
 */
export function tryExtractQuestions(accumulated, lastIndex = 0) {
  const result = { questions: [], quizTitle: '' };
  
  try {
    // Check for noContent response early
    const noContentMatch = accumulated.match(/"noContent"\s*:\s*true/i);
    if (noContentMatch) {
      // Try to extract the message if present
      const messageMatch = accumulated.match(/"message"\s*:\s*"([^"]+)"/);
      result.noContent = true;
      result.message = messageMatch ? messageMatch[1] : "This content doesn't contain meaningful educational content to generate questions from.";
      return result;
    }
    
    // Try to find quiz_title
    const titleMatch = accumulated.match(/"quiz_title"\s*:\s*"([^"]+)"/);
    if (titleMatch) {
      result.quizTitle = titleMatch[1];
    }
    
    // Look for complete question objects
    const questionsMatch = accumulated.match(/"questions"\s*:\s*\[([\s\S]*)/);
    if (questionsMatch) {
      const questionsStr = questionsMatch[1];
      
      // Find complete question objects by matching balanced braces
      let braceCount = 0;
      let startIndex = -1;
      let questions = [];
      
      for (let i = 0; i < questionsStr.length; i++) {
        const char = questionsStr[i];
        if (char === '{') {
          if (braceCount === 0) startIndex = i;
          braceCount++;
        } else if (char === '}') {
          braceCount--;
          if (braceCount === 0 && startIndex !== -1) {
            try {
              const questionStr = questionsStr.substring(startIndex, i + 1);
              const question = JSON.parse(questionStr);
              if (question.question) {
                questions.push(question);
              }
            } catch (e) {
              // Incomplete or invalid JSON, skip
            }
            startIndex = -1;
          }
        }
      }
      
      result.questions = questions;
    }
  } catch (e) {
    // Parsing failed, return empty result
  }
  
  return result;
}

/**
 * Try to extract completed flashcards incrementally from partial JSON
 * @param {string} accumulated - Accumulated response content
 * @returns {Object} - Partial result with flashcards found so far
 */
export function tryExtractFlashcards(accumulated) {
  const result = { flashcards: [], setTitle: '' };
  
  try {
    // Check for noContent response early
    const noContentMatch = accumulated.match(/"noContent"\s*:\s*true/i);
    if (noContentMatch) {
      // Try to extract the message if present
      const messageMatch = accumulated.match(/"message"\s*:\s*"([^"]+)"/);
      result.noContent = true;
      result.message = messageMatch ? messageMatch[1] : "This content doesn't contain meaningful educational content to generate flashcards from.";
      return result;
    }
    
    // Try to find set_title
    const titleMatch = accumulated.match(/"set_title"\s*:\s*"([^"]+)"/);
    if (titleMatch) {
      result.setTitle = titleMatch[1];
    }
    
    // Look for complete flashcard objects
    const cardsMatch = accumulated.match(/"flashcards"\s*:\s*\[([\s\S]*)/);
    if (cardsMatch) {
      const cardsStr = cardsMatch[1];
      
      let braceCount = 0;
      let startIndex = -1;
      let flashcards = [];
      
      for (let i = 0; i < cardsStr.length; i++) {
        const char = cardsStr[i];
        if (char === '{') {
          if (braceCount === 0) startIndex = i;
          braceCount++;
        } else if (char === '}') {
          braceCount--;
          if (braceCount === 0 && startIndex !== -1) {
            try {
              const cardStr = cardsStr.substring(startIndex, i + 1);
              const card = JSON.parse(cardStr);
              if (card.front && card.back) {
                flashcards.push(card);
              }
            } catch (e) {
              // Incomplete or invalid JSON, skip
            }
            startIndex = -1;
          }
        }
      }
      
      result.flashcards = flashcards;
    }
  } catch (e) {
    // Parsing failed, return empty result
  }
  
  return result;
}

