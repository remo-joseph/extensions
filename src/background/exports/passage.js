// Export questions as a Passage (reading comprehension) quiz on Wayground

import { debugLog, errorLog } from '../../shared/debug.js';
import { getWaygroundBase } from '../../shared/config.js';
import { getWaygroundTab } from '../utils/wayground-tab.js';
import { uploadGoogleFilePdf, uploadPdfFromUrl } from '../utils/pdf-upload.js';
import { getGoogleAccessToken } from '../google-integration.js';
import { normalizeQuestionForExport } from './question-normalizer.js';
import { 
  generateObjectId, 
  createWaygroundQuiz, 
  addQuestionsToQuiz,
  updateQuestionsInQuiz,
  addChildrenQuestions,
  publishQuiz,
  buildDefaultTheme,
  buildDefaultSettings
} from './helpers.js';

/**
 * Transform a question for passage (with parent reference)
 */
function transformQuestionForPassage(question, questionType, parentId, index) {
  const normalizedQuestion = normalizeQuestionForExport(question);
  const questionId = generateObjectId();
  const theme = buildDefaultTheme();
  
  const baseQuestion = {
    _id: questionId,
    time: 30000,
    parent: parentId,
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
    const answerText = normalizedQuestion.correct_answer || normalizedQuestion.answer || '';
    return {
      ...baseQuestion,
      type: 'BLANK',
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
          text: `<p>${normalizedQuestion.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
          _id: generateObjectId()
        },
        explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
        theme,
        graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
      }
    };
  } else if (normalizedQuestion.type === 'open') {
    return {
      ...baseQuestion,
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
          text: `<p>${normalizedQuestion.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
          _id: generateObjectId()
        },
        explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
        theme,
        graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
      }
    };
  } else {
    const options = normalizedQuestion.options || ['A', 'B', 'C', 'D'];
    let correctIndex = 0;
    if (normalizedQuestion.correct_answer) {
      const idx = options.findIndex(opt => opt === normalizedQuestion.correct_answer);
      if (idx !== -1) correctIndex = idx;
    }
    
    return {
      ...baseQuestion,
      type: 'MCQ',
      structure: {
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
          text: `<p>${normalizedQuestion.question.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
          _id: generateObjectId()
        },
        explain: { math: { latex: [], template: null }, type: '', hasMath: false, media: [], text: '' },
        theme,
        graphs: [], hints: [], order: 'asc', hasMath: false, queries: [], media: {}, elements: []
      }
    };
  }
}

/**
 * Build the COMPREHENSION (passage) parent question structure with URL embed
 */
function buildComprehensionPassageQuestion(parentId, pageUrl, pageTitle) {
  const theme = buildDefaultTheme();
  
  return {
    _id: parentId,
    type: 'COMPREHENSION',
    time: 120000,
    comprehensionQuestionIds: [],
    structure: {
      kind: 'COMPREHENSION',
      answer: [],
      settings: buildDefaultSettings(false),
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [{
          type: 'embed',
          url: pageUrl,
          meta: {
            kind: 'webpage',
            title: pageTitle,
            embeddable: false,
            banned: false
          }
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
    standardIds: []
  };
}

/**
 * Build the COMPREHENSION (passage) parent question structure with PDF attachment
 */
function buildComprehensionPassageQuestionWithPdf(parentId, pdfUrl, pageTitle) {
  const theme = buildDefaultTheme();
  
  return {
    _id: parentId,
    type: 'COMPREHENSION',
    time: 120000,
    comprehensionQuestionIds: [],
    structure: {
      kind: 'COMPREHENSION',
      answer: [],
      settings: buildDefaultSettings(false),
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [{
          type: 'pdf',
          url: pdfUrl,
          meta: {
            title: pageTitle
          }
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
    standardIds: []
  };
}

/**
 * Build an empty COMPREHENSION parent question (for text-based passages)
 * The text will be added via PATCH after creation
 */
function buildEmptyComprehensionQuestion(parentId) {
  const theme = buildDefaultTheme();
  const queryId = generateObjectId();
  
  return {
    _id: parentId,
    type: 'COMPREHENSION',
    time: 120000,
    comprehensionQuestionIds: [],
    structure: {
      kind: 'COMPREHENSION',
      answer: [],
      settings: buildDefaultSettings(false),
      marks: { correct: 0, incorrect: 0 },
      query: {
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: '',
        _id: queryId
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
 * Build the PATCH update payload to set passage text on a COMPREHENSION question
 * Sets text in both query.text and queries[0].text (required by Wayground)
 * @param {Object} createdQuestion - The question object returned by the server after POST
 * @param {string} passageText - HTML-formatted passage text
 * @returns {Object} - The update payload for the PATCH request
 */
function buildPassageTextUpdate(createdQuestion, passageText) {
  const queryId = createdQuestion?.structure?.query?._id || generateObjectId();
  
  return {
    ...createdQuestion,
    structure: {
      ...createdQuestion.structure,
      query: {
        ...createdQuestion.structure.query,
        text: passageText,
        media: []
      },
      queries: [{
        answerTime: -1,
        math: { latex: [], template: null },
        type: null,
        hasMath: false,
        media: [],
        text: passageText,
        _id: queryId
      }],
      media: [],
      elements: []
    }
  };
}

/**
 * Check if content is from a Google Workspace file that supports PDF export
 * Currently supports: Google Slides (presentation) and Google Docs (document)
 * @param {Object} contentInfo - Content info object
 * @returns {boolean}
 */
function isGoogleWorkspaceFile(contentInfo) {
  const docType = contentInfo?.docType;
  const url = contentInfo?.url || '';
  
  // Check for Google Slides
  if (docType === 'presentation' || url.includes('docs.google.com/presentation')) {
    return true;
  }
  
  // Check for Google Docs
  if (docType === 'document' || url.includes('docs.google.com/document')) {
    return true;
  }
  
  return false;
}

/**
 * Get a human-readable name for the Google file type
 * @param {Object} contentInfo - Content info object
 * @returns {string}
 */
function getGoogleFileTypeName(contentInfo) {
  const docType = contentInfo?.docType;
  if (docType === 'presentation') return 'Google Slides';
  if (docType === 'document') return 'Google Doc';
  return 'Google file';
}

/**
 * Upload a Google Workspace file as PDF and return the PDF URL
 * Supports: Google Slides (presentation) and Google Docs (document)
 * 
 * @param {Object} contentInfo - Content info with fileId, userId, and docType
 * @param {number} tabId - Wayground tab ID
 * @returns {Promise<{success: boolean, pdfUrl?: string, error?: string}>}
 */
async function uploadGoogleFileAsPdf(contentInfo, tabId) {
  const fileTypeName = getGoogleFileTypeName(contentInfo);
  debugLog(`[Passage] Uploading ${fileTypeName} as PDF...`);
  
  // Validate required fields
  if (!contentInfo?.fileId) {
    errorLog('[Passage] Missing fileId in contentInfo');
    return { success: false, error: 'Missing file ID' };
  }
  
  if (!contentInfo?.userId) {
    errorLog('[Passage] Missing userId in contentInfo');
    return { success: false, error: 'Missing user ID' };
  }
  
  // Get Google access token
  const tokenResult = await getGoogleAccessToken(contentInfo.userId);
  if (!tokenResult?.success) {
    errorLog('[Passage] Failed to get Google token:', tokenResult?.error);
    return { success: false, error: 'Failed to get Google access token. Please reconnect your Google account.' };
  }
  
  // Extract access token from result (handle various response formats)
  const accessToken = tokenResult.data?.accessToken || 
                      tokenResult.data?.data?.accessToken ||
                      (typeof tokenResult.data?.data === 'string' ? tokenResult.data.data : null);
  
  if (!accessToken) {
    errorLog('[Passage] No access token in response');
    return { success: false, error: 'No Google access token available' };
  }
  
  // Upload PDF
  const uploadResult = await uploadGoogleFilePdf(accessToken, contentInfo.fileId, tabId);
  if (!uploadResult.success) {
    errorLog(`[Passage] ${fileTypeName} PDF upload failed:`, uploadResult.error);
    return { success: false, error: uploadResult.error };
  }
  
  debugLog(`[Passage] ${fileTypeName} PDF uploaded successfully:`, uploadResult.pdfUrl);
  return { success: true, pdfUrl: uploadResult.pdfUrl };
}

/**
 * Build the appropriate parent question for a passage
 * Uses text content for selectedText/chatgpt, PDF attachment for Google Workspace files, URL embed for others
 * 
 * @param {string} parentId - Generated parent question ID
 * @param {Object} contentInfo - Content info object
 * @param {number} tabId - Wayground tab ID for PDF upload
 * @param {string|null} passageText - AI-formatted passage text HTML (for selectedText/chatgpt sources)
 * @returns {Promise<{question: Object, pdfWarning?: string, useTextPatch: boolean}>} - The parent question object, optional warning, and whether text PATCH is needed
 */
async function buildPassageParentQuestion(parentId, contentInfo, tabId, passageText = null) {
  const pageTitle = contentInfo?.title || 'Passage';
  let pdfWarning = null;
  
  // For text-based passages (selectedText/chatgpt), use empty parent + PATCH approach
  if (passageText) {
    debugLog('[Passage] Using text-based passage (selectedText/chatgpt)');
    return {
      question: buildEmptyComprehensionQuestion(parentId),
      pdfWarning: null,
      useTextPatch: true
    };
  }
  
  // Check if this is a Google Workspace file that supports PDF export
  if (isGoogleWorkspaceFile(contentInfo) && contentInfo?.fileId && contentInfo?.userId) {
    const fileTypeName = getGoogleFileTypeName(contentInfo);
    debugLog(`[Passage] ${fileTypeName} detected, uploading as PDF...`);

    const pdfResult = await uploadGoogleFileAsPdf(contentInfo, tabId);
    if (pdfResult.success && pdfResult.pdfUrl) {
      debugLog('[Passage] Using PDF attachment for passage');
      return {
        question: buildComprehensionPassageQuestionWithPdf(parentId, pdfResult.pdfUrl, pageTitle),
        pdfWarning: null,
        useTextPatch: false
      };
    }

    // Handle specific error cases for better UX
    if (pdfResult.error === 'PDF_TOO_LARGE') {
      pdfWarning = `The ${fileTypeName} is too large (max 50 MB). A link to the document was used instead.`;
      errorLog(`[Passage] ${pdfWarning}`);
    } else {
      // Fallback to URL embed for other errors
      errorLog(`[Passage] ${fileTypeName} PDF upload failed, falling back to URL embed:`, pdfResult.error);
    }
  }

  // Check if this is a PDF URL (from the PDF content script flow)
  if (contentInfo?.pdfUrl) {
    debugLog('[Passage] PDF URL detected, uploading PDF...');

    const pdfResult = await uploadPdfFromUrl(contentInfo.pdfUrl, tabId);
    if (pdfResult.success && pdfResult.pdfUrl) {
      debugLog('[Passage] Using PDF attachment for passage');
      return {
        question: buildComprehensionPassageQuestionWithPdf(parentId, pdfResult.pdfUrl, pageTitle),
        pdfWarning: null,
        useTextPatch: false
      };
    }

    // Handle specific error cases for better UX
    if (pdfResult.error === 'PDF_TOO_LARGE') {
      pdfWarning = 'The PDF is too large (max 50 MB). A link to the document was used instead.';
      errorLog(`[Passage] ${pdfWarning}`);
    } else {
      errorLog('[Passage] PDF upload failed, falling back to URL embed:', pdfResult.error);
    }
  }

  // Default: Use URL embed for non-Google/non-PDF content or as fallback
  const pageUrl = contentInfo?.url || '';
  return {
    question: buildComprehensionPassageQuestion(parentId, pageUrl, pageTitle),
    pdfWarning,
    useTextPatch: false
  };
}

/**
 * Save questions as a Passage quiz draft (no publish)
 * @param {Array} questions - Array of questions
 * @param {string} questionType - Question type
 * @param {string} quizTitle - Quiz title
 * @param {Object} contentInfo - Content info object
 * @param {string} subject - Subject
 * @param {string} gradeLevel - Grade level
 * @param {string|null} passageText - AI-formatted passage text HTML (for selectedText/chatgpt sources)
 */
export async function savePassageToWayground(questions, questionType, quizTitle = 'AI Generated Passage Quiz', contentInfo, subject = 'Science', gradeLevel = 'Middle School', passageText = null) {
  debugLog('[WG Extension] Saving passage quiz to Wayground (draft)...', {
    questionCount: questions.length,
    quizTitle,
    subject,
    gradeLevel,
    docType: contentInfo?.docType,
    isGoogleWorkspace: isGoogleWorkspaceFile(contentInfo),
    hasPassageText: !!passageText
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create the passage quiz (reading-quiz type)
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'reading-quiz'
    }, tabId);
    
    debugLog('[WG Extension] Passage quiz created:', { quizId, versionId });
    
    // Step 2: Create COMPREHENSION parent question
    const parentId = generateObjectId();
    const { question: parentQuestion, pdfWarning, useTextPatch } = await buildPassageParentQuestion(parentId, contentInfo, tabId, passageText);
    
    const addParentResult = await addQuestionsToQuiz(tabId, quizId, versionId, [parentQuestion], -1);
    
    // Get the actual parent question from the response
    const createdParent = addParentResult?.data?.questions?.[0];
    const createdParentId = createdParent?._id || parentId;
    debugLog('[WG Extension] Parent passage question created:', createdParentId);
    
    // Step 2b: If text-based passage, PATCH the parent question with formatted passage text
    if (useTextPatch && passageText && createdParent) {
      debugLog('[WG Extension] Patching passage text onto parent question...');
      const updatePayload = buildPassageTextUpdate(createdParent, passageText);
      await updateQuestionsInQuiz(tabId, quizId, versionId, [updatePayload]);
      debugLog('[WG Extension] Passage text patched successfully');
    }
    
    // Step 3: Add children questions
    const childQuestions = questions.map((q, index) => 
      transformQuestionForPassage(q, questionType, createdParentId, index)
    );
    
    await addChildrenQuestions(tabId, quizId, versionId, createdParentId, childQuestions);
    debugLog('[WG Extension] Children questions added successfully');
    
    // Clean up temporary tab
    if (created) {
      await chrome.tabs.remove(tabId);
    }
    
    const quizUrl = `${getWaygroundBase()}/admin/quiz/${quizId}`;
    return { success: true, quizUrl, quizId, versionId, pdfWarning };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

/**
 * Export questions as a Passage quiz (with publish)
 * @param {Array} questions - Array of questions
 * @param {string} questionType - Question type
 * @param {string} quizTitle - Quiz title
 * @param {Object} contentInfo - Content info object
 * @param {string} subject - Subject
 * @param {string} gradeLevel - Grade level
 * @param {string|null} passageText - AI-formatted passage text HTML (for selectedText/chatgpt sources)
 */
export async function exportPassageToWayground(questions, questionType, quizTitle = 'AI Generated Passage Quiz', contentInfo, subject = 'Science', gradeLevel = 'Middle School', passageText = null) {
  debugLog('[WG Extension] Exporting passage quiz to Wayground...', {
    questionCount: questions.length,
    quizTitle,
    subject,
    gradeLevel,
    docType: contentInfo?.docType,
    isGoogleWorkspace: isGoogleWorkspaceFile(contentInfo),
    hasPassageText: !!passageText
  });
  
  const { tabId, created } = await getWaygroundTab({ needsLoad: true });
  
  try {
    // Step 1: Create the passage quiz (reading-quiz type)
    const { quizId, versionId } = await createWaygroundQuiz({
      title: quizTitle,
      subject,
      gradeLevel,
      type: 'reading-quiz'
    }, tabId);
    
    debugLog('[WG Extension] Passage quiz created:', { quizId, versionId });
    
    // Step 2: Create COMPREHENSION parent question
    const parentId = generateObjectId();
    const { question: parentQuestion, pdfWarning, useTextPatch } = await buildPassageParentQuestion(parentId, contentInfo, tabId, passageText);
    
    const addParentResult = await addQuestionsToQuiz(tabId, quizId, versionId, [parentQuestion], -1);
    
    // Get the actual parent question from the response
    const createdParent = addParentResult?.data?.questions?.[0];
    const createdParentId = createdParent?._id || parentId;
    debugLog('[WG Extension] Parent passage question created:', createdParentId);
    
    // Step 2b: If text-based passage, PATCH the parent question with formatted passage text
    if (useTextPatch && passageText && createdParent) {
      debugLog('[WG Extension] Patching passage text onto parent question...');
      const updatePayload = buildPassageTextUpdate(createdParent, passageText);
      await updateQuestionsInQuiz(tabId, quizId, versionId, [updatePayload]);
      debugLog('[WG Extension] Passage text patched successfully');
    }
    
    // Step 3: Add children questions
    const childQuestions = questions.map((q, index) => 
      transformQuestionForPassage(q, questionType, createdParentId, index)
    );
    
    await addChildrenQuestions(tabId, quizId, versionId, createdParentId, childQuestions);
    debugLog('[WG Extension] Children questions added successfully');
    
    // Step 4: Publish
    const publishResult = await publishQuiz(tabId, quizId, versionId);
    let publishWarning = null;
    if (publishResult?.success) {
      debugLog('[WG Extension] Passage quiz published successfully');
    } else {
      errorLog('[WG Extension] Passage quiz publish warning:', publishResult?.error);
      publishWarning = publishResult?.error || 'Passage quiz was saved but publishing failed. You can publish it manually from Wayground.';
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
      publishWarning,
      pdfWarning
    };
    
  } catch (error) {
    if (created) {
      try { await chrome.tabs.remove(tabId); } catch (e) {}
    }
    throw error;
  }
}

