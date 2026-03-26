// Shared constants across the extension

export const ACTIVITY_TYPES = {
  ASSESSMENT: 'assessment',
  VIDEO: 'video',
  PASSAGE: 'passage',
  FLASHCARD: 'flashcard',
  PRESENTATION: 'presentation'
};

export const DOK_LEVELS = ['DOK 1', 'DOK 2', 'DOK 3', 'DOK 4'];

export const DOK_DESCRIPTIONS = {
  'DOK 1': 'recall and reproduction - basic facts, definitions, and simple procedures',
  'DOK 2': 'skills and concepts - application of concepts, organizing and comparing information',
  'DOK 3': 'strategic thinking - complex reasoning, analysis, and evaluation',
  'DOK 4': 'extended thinking - investigation, research, and complex problem-solving'
};

export const GRADE_LEVELS = [
  { value: 'Elementary School', label: 'Elementary (1st-5th)' },
  { value: 'Middle School', label: 'Middle (6th-8th)' },
  { value: 'High School', label: 'High (9th-12th)' },
  { value: 'University', label: 'University' },
  { value: 'Vocational Training', label: 'Vocational Training' },
  { value: 'Professional Development', label: 'Professional Development' }
];

export const SUBJECTS = [
  { value: 'Mathematics', label: 'Mathematics' },
  { value: 'English', label: 'English' },
  { value: 'World Languages', label: 'World Languages' },
  { value: 'Science', label: 'Science' },
  { value: 'Physics', label: 'Physics' },
  { value: 'Chemistry', label: 'Chemistry' },
  { value: 'Biology', label: 'Biology' },
  { value: 'Social Studies', label: 'Social Studies' },
  { value: 'Geography', label: 'Geography' },
  { value: 'History', label: 'History' },
  { value: 'Arts', label: 'Arts' },
  { value: 'Computers', label: 'Computers' },
  { value: 'Physical Ed', label: 'Physical Ed' },
  { value: 'Fun', label: 'Fun' },
  { value: 'Professional Development', label: 'Professional Development' }
];

export const QUESTION_COUNTS = ['Automatic', 2, 5, 10, 15, 20];

export const FORMAT_CONFIG = {
  video: { name: 'Video', icon: 'https://cf.quizizz.com/image/Video.png' },
  assessment: { name: 'Assessment', icon: 'https://cf.quizizz.com/image/Assessment.png' },
  flashcard: { name: 'Flashcards', icon: 'https://cf.quizizz.com/image/Flashcard.png' },
  passage: { name: 'Passage', icon: 'https://cf.quizizz.com/image/Passage.png' },
  presentation: { name: 'Presentation', icon: 'https://cf.quizizz.com/image/Presentation.png' }
};

export const PRESENTATION_INTENTS = [
  { value: 'teach', label: 'Teach' },
  { value: 'review', label: 'Review' },
  { value: 'practice', label: 'Practice' }
];

export const STORAGE_KEYS = {
  SELECTED_TEXT: 'wgSelectedText',
  SELECTED_EXCERPT: 'wgSelectedExcerpt',
  SELECTED_URL: 'wgSelectedUrl',
  SELECTED_TIMESTAMP: 'wgSelectedTimestamp',
  GOOGLE_TOKEN_CACHE: 'wgGoogleTokenCache',
  GOOGLE_TOKEN_CACHE_TIME: 'wgGoogleTokenCacheTime',
  // ChatGPT-specific storage keys
  CHATGPT_RESPONSE_TEXT: 'wgChatGPTResponseText',
  CHATGPT_RESPONSE_EXCERPT: 'wgChatGPTResponseExcerpt',
  CHATGPT_RESPONSE_URL: 'wgChatGPTResponseUrl',
  CHATGPT_RESPONSE_TIMESTAMP: 'wgChatGPTResponseTimestamp',
  CHATGPT_AUTO_ASSESSMENT: 'wgChatGPTAutoAssessment',
  // User preference keys (persisted across sessions)
  USER_PREF_SUBJECT: 'wgUserPrefSubject',
  USER_PREF_GRADE: 'wgUserPrefGradeLevel',
  // Onboarding
  ONBOARDING_COMPLETE: 'wgOnboardingComplete',
  // Analytics
  ANALYTICS_CLIENT_ID: 'wgAnalyticsClientId',
  ANALYTICS_SESSION_DATA: 'wgAnalyticsSessionData'
};

// Selection valid for 60 seconds
export const SELECTION_TTL_MS = 60000;

// ChatGPT response TTL (same as selection)
export const CHATGPT_RESPONSE_TTL_MS = 60000;

// Educational keywords for ChatGPT response detection
// Broad patterns to capture teacher content generation intent
export const CHATGPT_EDUCATIONAL_KEYWORDS = [
  // Assessment-related
  'quiz', 'quizzes',
  'assessment', 'assessments',
  'exit ticket', 'exit tickets',
  'warm up', 'warm-up', 'warmup',
  'bell ringer', 'bell-ringer', 'bellringer',
  'do now',
  'pre-test', 'pretest', 'post-test', 'posttest',
  // Question formats
  'multiple choice', 'multiple-choice',
  'fill in the blank', 'fill-in-the-blank',
  'true or false', 'true/false',
  'short answer',
  'open ended', 'open-ended',
  'matching',
  // Educational activity types
  'formative assessment',
  'summative assessment',
  'check for understanding',
  'comprehension check',
  'review questions',
  'practice problems',
  'test questions',
  'exam questions',
  // Lesson planning & curriculum
  'lesson plan',
  'learning objective',
  'study guide',
  'vocabulary list',
  'vocab words',
  'key terms',
  'glossary',
  // Reading & passages
  'reading passage',
  'reading comprehension',
  'text passage',
  'excerpt',
  // Flashcards & study materials
  'flashcard', 'flashcards',
  'flash card', 'flash cards',
  'study material',
  'review sheet',
  'cheat sheet',
  // Discussion & writing
  'discussion question',
  'writing prompt',
  'essay prompt',
  'journal prompt',
  // Worksheets & activities
  'worksheet',
  'activity',
  'exercise',
  'practice',
  'homework',
  'assignment',
  'classwork',
  // Teaching materials
  'rubric',
  'grading criteria',
  'answer key',
  'solutions',
  // Grade levels (indicates educational content)
  'grade level',
  'elementary', 'middle school', 'high school',
  'k-12', 'k12',
  // Subject indicators
  'for students',
  'for my class',
  'for my students',
  'teach', 'teaching',
  'educate', 'educational',
  'curriculum',
  'standard', 'standards'
];

// PDF origin patterns for optional host permissions
// Used by popup (permission request) and background (content script registration)
export const PDF_ORIGINS = ['*://*/*.pdf', '*://*/*.PDF'];

// Google token cache valid for 30 minutes
export const GOOGLE_TOKEN_TTL_MS = 1800000;

// Centralized timeout values (in milliseconds)
export const TIMEOUTS = {
  API_CALL: 60000,        // Backend API call timeout
  EXPORT_OPERATION: 30000, // Export to Wayground timeout
  AUTO_SAVE: 45000,       // Auto-save operation timeout
  OAUTH_FLOW: 120000,     // Google OAuth flow timeout
  TAB_LOAD: 10000,        // Tab loading timeout
  UI_FEEDBACK: 2000,      // UI feedback display duration (e.g., modal close)
  SAFETY_NET: 5000,       // Safety timeout for init
  SIGN_IN_MONITOR: 300000, // Sign-in tab monitoring timeout (5 min)
  IMPORT_POLL: 5000,       // Presentation import poll interval
  IMPORT_MAX_WAIT: 180000  // Presentation import max wait (3 min)
};

