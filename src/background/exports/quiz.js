// Export questions as a standard Wayground quiz

import { debugLog, errorLog } from '../../shared/debug.js';
import { getWaygroundBase } from '../../shared/config.js';
import { getWaygroundTab } from '../utils/wayground-tab.js';
import { normalizeQuestionForExport } from './question-normalizer.js';
import { 
  generateObjectId, 
  createWaygroundQuiz, 
  addQuestionsToQuiz, 
  publishQuiz,
  buildDefaultTheme,
  buildDefaultSettings
} from './helpers.js';

/**
 * Transform a question to Wayground format
 */
function transformQuestionForWayground(question, questionType, index) {
  const normalizedQuestion = normalizeQuestionForExport(question);
  const questionId = generateObjectId();
  const theme = buildDefaultTheme();
  
  // Determine question type
  if (normalizedQuestion.type === 'fib') {
    return buildFIBQuestion(normalizedQuestion, questionId, index, theme);
  } else if (normalizedQuestion.type === 'open') {
    return buildOpenQuestion(normalizedQuestion, questionId, index, theme);
  } else {
    return buildMCQQuestion(normalizedQuestion, questionId, index, theme);
  }
}

function buildMCQQuestion(question, questionId, index, theme) {
  const options = question.options || ['A', 'B', 'C', 'D'];
  let correctIndex = 0;
  
  if (question.correct_answer) {
    const idx = options.findIndex(opt => opt === question.correct_answer);
    if (idx !== -1) correctIndex = idx;
  }
  
  return {
    _id: questionId,
    type: 'MCQ',
    time: 30000,
    structure: {
      kind: 'MCQ',
      answer: correctIndex,
      options: options.map((opt, i) => ({
        _id: generateObjectId(),
        math: { latex: [], template: null },
        type: 'text',
        hasMath: false,
        media: [],
        text: `<p>${opt.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`
      })),
      settings: buildDefaultSettings(true),
      marks: { correct: 1, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: `<p>${question.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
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

function buildFIBQuestion(question, questionId, index, theme) {
  const answerText = question.correct_answer || question.answer || '';
  
  return {
    _id: questionId,
    type: 'BLANK',
    time: 30000,
    structure: {
      kind: 'BLANK',
      answer: [answerText],
      options: [{
        _id: generateObjectId(),
        text: answerText,
        type: 'text',
        math: { latex: [], template: null },
        hasMath: false,
        media: []
      }],
      settings: buildDefaultSettings(true),
      marks: { correct: 1, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: `<p>${question.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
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

function buildOpenQuestion(question, questionId, index, theme) {
  return {
    _id: questionId,
    type: 'OPEN',
    time: 60000,
    structure: {
      kind: 'OPEN',
      answer: [],
      options: [],
      settings: buildDefaultSettings(false),
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: `<p>${question.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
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
 * Validate questions array before export
 * @throws {Error} If questions are invalid
 */
function validateQuestions(questions) {
  if (!questions || !Array.isArray(questions)) {
    throw new Error('No questions to export');
  }
  
  if (questions.length === 0) {
    throw new Error('No questions to export');
  }
  
  // Validate each question has required fields
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q || typeof q !== 'object') {
      throw new Error(`Invalid question at index ${i}`);
    }
    if (!q.question || typeof q.question !== 'string' || q.question.trim() === '') {
      throw new Error(`Question ${i + 1} is missing question text`);
    }
  }
}

/**
 * Save questions to Wayground as a draft quiz (no publish)
 */
export async function saveToWayground(questions, questionType, quizTitle, subject = 'Science', gradeLevel = 'Middle School') {
  // Validate questions before proceeding
  validateQuestions(questions);
  
  debugLog('[WG Extension] Saving to Wayground (draft)...', { 
    questionCount: questions.length, 
    questionType, 
    quizTitle,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create the quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'quiz'
    }, tabId);
    
    debugLog('[WG Extension] Quiz created:', { quizId, versionId });
    
    // Step 2: Transform and add questions
    const transformedQuestions = questions.map((q, index) => 
      transformQuestionForWayground(q, questionType, index)
    );
    
    await addQuestionsToQuiz(tabId, quizId, versionId, transformedQuestions);
    debugLog('[WG Extension] Questions added successfully');
    
    // NO publish step - just save as draft
    
    // Clean up temporary tab
    if (created) {
      await chrome.tabs.remove(tabId);
    }
    
    const quizUrl = `${getWaygroundBase()}/admin/quiz/${quizId}`;
    return { success: true, quizUrl, quizId, versionId };

  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

/**
 * Export questions to Wayground as a standard quiz (with publish)
 */
export async function exportToWayground(questions, questionType, quizTitle, subject = 'Science', gradeLevel = 'Middle School') {
  // Validate questions before proceeding
  validateQuestions(questions);
  
  debugLog('[WG Extension] Exporting to Wayground...', { 
    questionCount: questions.length, 
    questionType, 
    quizTitle,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create the quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'quiz'
    }, tabId);
    
    debugLog('[WG Extension] Quiz created:', { quizId, versionId });
    
    // Step 2: Transform and add questions
    const transformedQuestions = questions.map((q, index) => 
      transformQuestionForWayground(q, questionType, index)
    );
    
    await addQuestionsToQuiz(tabId, quizId, versionId, transformedQuestions);
    debugLog('[WG Extension] Questions added successfully');
    
    // Step 3: Publish the quiz
    const publishResult = await publishQuiz(tabId, quizId, versionId);
    let publishWarning = null;
    if (publishResult?.success) {
      debugLog('[WG Extension] Quiz published successfully');
    } else {
      errorLog('[WG Extension] Quiz publish warning:', publishResult?.error);
      publishWarning = publishResult?.error || 'Quiz was saved but publishing failed. You can publish it manually from Wayground.';
    }
    
    // Clean up temporary tab
    if (created) {
      await chrome.tabs.remove(tabId);
    }
    
    const quizUrl = `${getWaygroundBase()}/admin/quiz/${quizId}`;
    return {
      success: true,
      quizUrl,
      quizId,
      publishWarning // Include warning if publish failed
    };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

