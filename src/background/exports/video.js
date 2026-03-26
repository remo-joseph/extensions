// Export questions as an Interactive Video on Wayground

import { debugLog, errorLog } from '../../shared/debug.js';
import { getWaygroundBase } from '../../shared/config.js';
import { getWaygroundTab } from '../utils/wayground-tab.js';
import { normalizeQuestionForExport } from './question-normalizer.js';
import { 
  generateObjectId, 
  extractYouTubeVideoId,
  timestampToSeconds,
  createWaygroundQuiz, 
  addQuestionsToQuiz, 
  publishQuiz,
  buildDefaultTheme,
  buildDefaultSettings
} from './helpers.js';

/**
 * Transform a question for interactive video (with parent reference and timestamp)
 */
function transformQuestionForIV(question, questionType, parentId, index) {
  const normalizedQuestion = normalizeQuestionForExport(question);
  const questionId = generateObjectId();
  const theme = buildDefaultTheme();
  const comprehensionTimestamp = timestampToSeconds(normalizedQuestion.timestamp);
  
  // Log timestamp conversion for debugging
  if (normalizedQuestion.timestamp) {
    debugLog(`[WG Extension] Question ${index + 1} timestamp: "${normalizedQuestion.timestamp}" -> ${comprehensionTimestamp} seconds`);
  } else {
    errorLog(`[WG Extension] Question ${index + 1} missing timestamp!`);
  }
  
  const baseQuestion = {
    _id: questionId,
    time: 30000,
    parent: parentId,
    comprehensionTimestamp: comprehensionTimestamp,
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
  
  if (normalizedQuestion.type === 'fib') {
    return {
      ...baseQuestion,
      type: 'BLANK',
      structure: buildFIBStructure(normalizedQuestion, theme)
    };
  } else if (normalizedQuestion.type === 'open') {
    return {
      ...baseQuestion,
      type: 'OPEN',
      time: 60000,
      structure: buildOpenStructure(normalizedQuestion, theme)
    };
  } else {
    return {
      ...baseQuestion,
      type: 'MCQ',
      structure: buildMCQStructure(normalizedQuestion, theme)
    };
  }
}

function buildMCQStructure(question, theme) {
  const options = question.options || ['A', 'B', 'C', 'D'];
  let correctIndex = 0;
  
  if (question.correct_answer) {
    const idx = options.findIndex(opt => opt === question.correct_answer);
    if (idx !== -1) correctIndex = idx;
  }
  
  return {
    kind: 'MCQ',
    answer: correctIndex,
    options: options.map(opt => ({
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
    explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
    theme,
    graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
  };
}

function buildFIBStructure(question, theme) {
  const answerText = question.correct_answer || question.answer || '';
  
  return {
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
    explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
    theme,
    graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
  };
}

function buildOpenStructure(question, theme) {
  return {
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
    explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
    theme,
    graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
  };
}

/**
 * Build the COMPREHENSION_VIDEO parent question structure
 */
function buildComprehensionVideoQuestion(parentId, videoId, videoInfo, childQuestions) {
  const childIds = childQuestions.map(c => c._id);
  
  // Calculate duration: prefer videoInfo.duration, fall back to max question timestamp + buffer, or default 600s
  const maxTimestamp = Math.max(0, ...childQuestions.map(q => q.comprehensionTimestamp || 0));
  const estimatedDuration = videoInfo?.duration || (maxTimestamp > 0 ? maxTimestamp + 60 : 600);
  
  const theme = buildDefaultTheme();
  
  return {
    _id: parentId,
    type: 'COMPREHENSION_VIDEO',
    time: 900000,
    comprehensionQuestionIds: childIds,
    structure: {
      kind: 'COMPREHENSION_VIDEO',
      answer: [],
      settings: buildDefaultSettings(false),
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [{
          type: 'video',
          meta: {
            duration: estimatedDuration,
            endTime: estimatedDuration,
            startTime: 0,
            videoId: videoId
          },
          url: `www.youtube.com/watch?v=${videoId}`
        }],
        text: '',
        _id: generateObjectId()
      },
      options: [],
      explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
      theme,
      graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
    },
    index: -1,
    startedAt: '',
    v: 0,
    clones: [],
    cloned: false,
    published: false,
    deleted: false,
    isSuperParent: false,
    metaData: {},
    topics: [],
    standards: [],
    marksUpdated: false,
    state: '',
    metadata: {},
    children: childQuestions
  };
}

/**
 * Save questions as an Interactive Video draft (no publish)
 */
export async function saveAsInteractiveVideo(questions, questionType, quizTitle, videoInfo, subject = 'Science', gradeLevel = 'Middle School') {
  debugLog('[WG Extension] Saving as Interactive Video (draft)...', { 
    questionCount: questions.length, 
    questionType, 
    quizTitle,
    videoInfo,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Extract video ID
    const videoId = extractYouTubeVideoId(videoInfo.url);
    if (!videoId) {
      throw new Error('Could not extract YouTube video ID from URL');
    }
    
    // Step 1: Create video-quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'video-quiz'
    }, tabId);
    
    debugLog('[WG Extension] Video quiz created:', { quizId, versionId });
    
    // Step 2: Create COMPREHENSION_VIDEO parent question with children
    const parentId = generateObjectId();
    const childQuestions = questions.map((q, index) => 
      transformQuestionForIV(q, questionType, parentId, index)
    );
    
    const parentQuestion = buildComprehensionVideoQuestion(parentId, videoId, videoInfo, childQuestions);
    
    await addQuestionsToQuiz(tabId, quizId, versionId, [parentQuestion], -1);
    debugLog('[WG Extension] Interactive Video created successfully');
    
    // NO publish step - just save as draft
    
    // Clean up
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
 * Export questions as an Interactive Video (with publish)
 */
export async function exportAsInteractiveVideo(questions, questionType, quizTitle, videoInfo, subject = 'Science', gradeLevel = 'Middle School') {
  debugLog('[WG Extension] Exporting as Interactive Video...', { 
    questionCount: questions.length, 
    questionType, 
    quizTitle,
    videoInfo,
    subject,
    gradeLevel
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Extract video ID
    const videoId = extractYouTubeVideoId(videoInfo.url);
    if (!videoId) {
      throw new Error('Could not extract YouTube video ID from URL');
    }
    
    // Step 1: Create video-quiz
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'video-quiz'
    }, tabId);
    
    debugLog('[WG Extension] Video quiz created:', { quizId, versionId });
    
    // Step 2: Create COMPREHENSION_VIDEO parent question with children
    const parentId = generateObjectId();
    const childQuestions = questions.map((q, index) => 
      transformQuestionForIV(q, questionType, parentId, index)
    );
    
    const parentQuestion = buildComprehensionVideoQuestion(parentId, videoId, videoInfo, childQuestions);
    
    await addQuestionsToQuiz(tabId, quizId, versionId, [parentQuestion], -1);
    debugLog('[WG Extension] Interactive Video created successfully');
    
    // Step 3: Publish
    const publishResult = await publishQuiz(tabId, quizId, versionId);
    let publishWarning = null;
    if (publishResult?.success) {
      debugLog('[WG Extension] Interactive Video published successfully');
    } else {
      errorLog('[WG Extension] Interactive Video publish warning:', publishResult?.error);
      publishWarning = publishResult?.error || 'Interactive video was saved but publishing failed. You can publish it manually from Wayground.';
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
      publishWarning
    };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

