// Prompt template builders for AI generation

import { DOK_DESCRIPTIONS } from '../../shared/constants.js';

/**
 * Build DOK-related prompt sections
 */
function buildDOKSections(dokArray, questionCount) {
  const hasDOK = dokArray.length > 0;
  const isMultiDOK = dokArray.length > 1;
  
  if (!hasDOK) {
    return {
      descList: '',
      instructions: '',
      line: '',
      jsonExample: '',
      requirement: '',
      step: ''
    };
  }
  
  const descList = dokArray.map(dok => `${dok} (${DOK_DESCRIPTIONS[dok] || ''})`).join(', ');
  
  const instructions = isMultiDOK 
    ? `Create a MIX of questions at these DOK levels: ${descList}. Distribute the ${questionCount} questions roughly equally across the selected levels.`
    : `All questions should be at ${dokArray[0]} level (${DOK_DESCRIPTIONS[dokArray[0]] || ''}).`;
  
  return {
    descList,
    instructions,
    line: `DOK Levels: ${descList}\n`,
    jsonExample: `,
      "dok_level": "DOK 2"`,
    requirement: `- EVERY question MUST include a "dok_level" field with one of: ${dokArray.join(', ')}\n`,
    step: `Include the DOK level (dok_level) for this specific question (must be one of: ${dokArray.join(', ')})\n`
  };
}

/**
 * Build question types description for prompts
 */
function buildQuestionTypesDesc(questionTypes) {
  // If 'automatic' is selected, let AI choose the best mix
  if (questionTypes.includes('automatic')) {
    return 'Automatic — choose the best mix of Multiple Choice (4 options), Fill in the Blank, and Open-Ended based on the content';
  }
  const typesList = [];
  if (questionTypes.includes('mcq')) typesList.push('Multiple Choice (4 options)');
  if (questionTypes.includes('fib')) typesList.push('Fill in the Blank');
  if (questionTypes.includes('open')) typesList.push('Open-Ended');
  return typesList.join(', ') || 'Multiple Choice (4 options)';
}

/**
 * Check if question types is set to automatic
 */
function isAutomaticQuestionTypes(questionTypes) {
  return questionTypes.includes('automatic');
}

/**
 * Build source context description
 */
function buildSourceContextDesc(sourceContext) {
  const contextMap = {
    youtube: 'This content is from a YouTube video',
    chatgpt: 'This content is from a ChatGPT conversation with a teacher',
    googleWorkspace: 'This content is from a Google Docs/Slides document',
    selectedText: 'This content is text selected by the teacher from a webpage',
    webpage: 'This content is from a webpage',
    pdf: 'This content is from a PDF document'
  };
  return contextMap[sourceContext] || 'This content is from a webpage';
}

/**
 * Build prompt for YouTube video question generation
 */
/**
 * Format duration in seconds to MM:SS or HH:MM:SS string
 */
function formatDuration(seconds) {
  if (!seconds || isNaN(seconds)) return null;
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function buildVideoPrompt(config) {
  const {
    videoUrl,
    title,
    gradeLevel,
    questionCount,
    questionTypes = ['mcq'],
    dokLevels = [],
    customInstructions = '',
    sourceContext = 'youtube',
    duration = null
  } = config;

  const dokArray = Array.isArray(dokLevels) ? dokLevels : (dokLevels ? [dokLevels] : []);
  const isAutomatic = questionCount === 'Automatic';
  const effectiveCount = isAutomatic ? 10 : questionCount; // Use 10 for DOK distribution if automatic
  const dok = buildDOKSections(dokArray, effectiveCount);
  const qTypesDesc = buildQuestionTypesDesc(questionTypes);
  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const countInstruction = isAutomatic
    ? 'an appropriate number of'
    : questionCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- If the content already contains questions, import them as-is (preserving their format and structure)\n- Otherwise, generate enough questions to adequately cover the key concepts (typically 5-15 questions depending on content length and complexity)\n- Base the number on content depth: shorter videos need fewer questions, longer/complex videos need more'
    : '';

  const sourceDesc = buildSourceContextDesc(sourceContext);
  
  // Format duration for prompt
  const formattedDuration = formatDuration(duration);
  const durationLine = formattedDuration ? `Video Duration: ${formattedDuration}\n` : '';
  const durationConstraint = formattedDuration 
    ? `\n- CRITICAL: All timestamps MUST be within the video duration (0:00 to ${formattedDuration}). Do NOT generate timestamps beyond ${formattedDuration}.`
    : '';

  // Build JSON example with optional DOK field
  const jsonExample = dok.jsonExample
    ? `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A",
      "timestamp": "02:30"${dok.jsonExample}
    },
    {
      "question": "Fill in the blank: The process of ____ converts light energy to chemical energy.",
      "type": "fib",
      "correct_answer": "photosynthesis",
      "timestamp": "05:15"${dok.jsonExample}
    },
    {
      "question": "Why do you think this concept is important?",
      "type": "open",
      "timestamp": "08:00"${dok.jsonExample}
    }`
    : `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A",
      "timestamp": "02:30"
    },
    {
      "question": "Fill in the blank: The process of ____ converts light energy to chemical energy.",
      "type": "fib",
      "correct_answer": "photosynthesis",
      "timestamp": "05:15"
    },
    {
      "question": "Why do you think this concept is important?",
      "type": "open",
      "timestamp": "08:00"
    }`;

  return `You are an educational content creator. A teacher is creating a quiz from a YouTube video to share with students.

CONTEXT: ${sourceDesc}.

Video: ${videoUrl}
Video Title: ${title}
${durationLine}Grade Level: ${gradeLevel}
${dok.line}Number of Questions: ${isAutomatic ? 'Automatic (decide based on content)' : questionCount}
Question Types: ${qTypesDesc}
${instructionsSection}${countGuidance}
${dok.instructions}

QUESTION IMPORT RULE (HIGHEST PRIORITY):
- If the source content already contains questions (e.g., quiz questions, comprehension questions, review questions, practice problems, test questions, discussion questions), you MUST import them as-is instead of generating new questions.
- Preserve the original question types EXACTLY as they appear in the source. For example, if the source has open-ended questions but the teacher selected "Multiple Choice" only, still import them as open-ended ("open"). Do NOT convert question types to match the requested types.
- Import the questions verbatim — preserve the original wording, options, and correct answers.
- You may add minimal context to a question only if it would be completely unanswerable without it, but do not rephrase or restructure questions.
- If the source contains questions, import ALL of them regardless of the "Number of Questions" setting.
- Only generate NEW questions if the source content does NOT contain any existing questions.

IMPORTANT — TEACHER & STUDENT CONTEXT:
- A teacher is creating this activity from the video to share as a quiz with students.
- Students will be watching this video and answering questions at key timestamps.
- Focus on the learning objectives from the video and create questions accordingly.
- The questions should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.
- When generating new questions (only if no existing questions found): ${isAutomaticQuestionTypes(questionTypes) ? 'Choose the best mix of question types (Multiple Choice, Fill in Blank, and/or Open-Ended) based on the content. Use your judgment to pick the most appropriate types for each question.' : `Create a mix of the requested question types: ${qTypesDesc}`}${durationConstraint}

For each question, include:
1. The question text
2. The question type (type: "mcq", "fib", or "open")
3. For Multiple Choice: provide 4 options and indicate the correct answer
4. For Fill in Blank: provide the correct answer/phrase
5. For Open-Ended: no options needed
6. Include the approximate timestamp in the video where this concept is discussed (format: MM:SS)${formattedDuration ? ` - must be between 0:00 and ${formattedDuration}` : ''}
${dok.step ? `7. ${dok.step}` : ''}

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "quiz_title": "Short descriptive title for this quiz",
  "questions": [
    ${jsonExample}
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- quiz_title MUST be under 50 characters (including spaces)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
${dok.requirement}- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of questions based on content (if questions exist, import them; otherwise generate 5-15 questions based on complexity)' : `\n- Generate exactly ${questionCount} questions (not more, not less)`}`;
}

/**
 * Build prompt for content-based question generation (webpages, selected text)
 */
export function buildContentPrompt(config) {
  const {
    title,
    content,
    url,
    siteName,
    gradeLevel,
    questionCount,
    questionTypes = ['mcq'],
    dokLevels = [],
    customInstructions = '',
    activityType = 'assessment',
    sourceContext = 'webpage'
  } = config;

  const dokArray = Array.isArray(dokLevels) ? dokLevels : (dokLevels ? [dokLevels] : []);
  const isAutomatic = questionCount === 'Automatic';
  const effectiveCount = isAutomatic ? 10 : questionCount; // Use 10 for DOK distribution if automatic
  const dok = buildDOKSections(dokArray, effectiveCount);
  const qTypesDesc = buildQuestionTypesDesc(questionTypes);

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const countInstruction = isAutomatic
    ? 'an appropriate number of'
    : questionCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- If the content already contains questions, import them as-is (preserving their format and structure)\n- Otherwise, generate enough questions to adequately cover the key concepts (typically 5-15 questions depending on content length and complexity)\n- Base the number on content depth: shorter content needs fewer questions, longer/complex content needs more'
    : '';

  const sourceDesc = buildSourceContextDesc(sourceContext);

  // Build question type instructions for the prompt
  const questionTypeInstructions = `
For each question, include:
1. The question text
2. The question type (type: "mcq", "fib", or "open")
3. For Multiple Choice: provide 4 options and indicate the correct answer
4. For Fill in Blank: provide the correct answer/phrase
5. For Open-Ended: no options needed
${dok.step ? `6. ${dok.step}` : ''}`;

  const jsonExample = dok.jsonExample
    ? `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"${dok.jsonExample}
    }`
    : `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"
    }`;

  return `You are an educational content creator. A teacher is creating a quiz from the following material to share with students.

CONTEXT: ${sourceDesc}.

Page Title: ${title}
Source: ${siteName || url || 'Content'}
Grade Level: ${gradeLevel}
${dok.line}Number of Questions: ${isAutomatic ? 'Automatic (decide based on content)' : questionCount}
Question Types: ${qTypesDesc}
${instructionsSection}${countGuidance}
${dok.instructions}

QUESTION IMPORT RULE (HIGHEST PRIORITY):
- If the source content already contains questions (e.g., quiz questions, comprehension questions, review questions, practice problems, test questions, discussion questions), you MUST import them as-is instead of generating new questions.
- Preserve the original question types EXACTLY as they appear in the source. For example, if the source has open-ended questions but the teacher selected "Multiple Choice" only, still import them as open-ended ("open"). Do NOT convert question types to match the requested types.
- Import the questions verbatim — preserve the original wording, options, and correct answers.
- You may add minimal context to a question only if it would be completely unanswerable without it, but do not rephrase or restructure questions.
- If the source contains questions, import ALL of them regardless of the "Number of Questions" setting.
- Only generate NEW questions if the source content does NOT contain any existing questions.

IMPORTANT — TEACHER & STUDENT CONTEXT:
- A teacher is creating this activity from the given material to share as a quiz with students.
- Students will NOT have access to the source material. They will only see the question text and the answer options (for multiple choice).
- Focus on the learning objectives from the material and create questions accordingly.
- Every question MUST be self-contained — include enough context in the question text so a student can answer it without seeing the original material.
- Do NOT reference "the passage", "the text", "the article", "the activity", or "the document" in questions — students won't see it.
- The questions should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.
- When generating new questions (only if no existing questions found): ${isAutomaticQuestionTypes(questionTypes) ? 'Choose the best mix of question types (Multiple Choice, Fill in Blank, and/or Open-Ended) based on the content. Use your judgment to pick the most appropriate types for each question.' : `Create a mix of the requested question types: ${qTypesDesc}`}
- When importing existing questions, make sure to add relevant context so each question is doable for a student who hasn't seen the source material.

CONTENT:
"""
${content}
"""

IMPORTANT GUARDRAILS:
- If the content is meaningless, gibberish, contains only navigation elements, or lacks educational value, respond with ONLY this JSON:
  {"noContent": true, "message": "This page doesn't contain meaningful educational content to generate questions from. Please try a different page with more substantive content."}
- Only generate questions if the content has clear educational or informational value

${questionTypeInstructions}

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "quiz_title": "Short descriptive title for this quiz",
  "questions": [
    ${jsonExample}
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- quiz_title MUST be under 50 characters (including spaces) - make it descriptive and helpful for teachers to identify the quiz
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
${dok.requirement}- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of questions based on content (if questions exist, import them; otherwise generate 5-15 questions based on complexity)' : `\n- Generate exactly ${questionCount} questions (not more, not less)`}`;
}

/**
 * Build prompt for passage-based question generation
 */
export function buildPassagePrompt(config) {
  const {
    title,
    content,
    url,
    siteName,
    gradeLevel,
    questionCount,
    questionTypes = ['mcq'],
    dokLevels = [],
    customInstructions = '',
    sourceContext = 'webpage'
  } = config;

  const dokArray = Array.isArray(dokLevels) ? dokLevels : (dokLevels ? [dokLevels] : []);
  const isAutomatic = questionCount === 'Automatic';
  const effectiveCount = isAutomatic ? 10 : questionCount; // Use 10 for DOK distribution if automatic
  const dok = buildDOKSections(dokArray, effectiveCount);
  const qTypesDesc = buildQuestionTypesDesc(questionTypes);

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const countInstruction = isAutomatic
    ? 'an appropriate number of'
    : questionCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- If the content already contains questions, import them as-is (preserving their format and structure)\n- Otherwise, generate enough questions to adequately cover the key concepts (typically 5-15 questions depending on content length and complexity)\n- Base the number on content depth: shorter passages need fewer questions, longer/complex passages need more'
    : '';

  const sourceDesc = buildSourceContextDesc(sourceContext);

  // For text-based sources (selectedText, chatgpt), ask AI to also return formatted passage text
  const includePassageText = sourceContext === 'selectedText' || sourceContext === 'chatgpt';

  const passageTextInstruction = includePassageText ? `

PASSAGE FORMATTING TASK:
In addition to generating questions, you MUST also create a clean reading passage from the source content. Students will see this passage and answer comprehension questions based on it.

WHAT TO INCLUDE in the passage:
- The core educational/informational content — facts, explanations, concepts, arguments, narratives
- Preserve the substance and meaning of the original content accurately

WHAT TO REMOVE from the passage:
- Teacher instructions, lesson plans, activity directions (e.g. "Bellringer Activity", "Student Task", "Turn and talk", "Project as students enter")
- Timing notes (e.g. "5-7 minutes", "3-4 min")
- Objectives, learning goals, or standards labels
- Navigation elements, headers/footers, UI artifacts
- Meta-commentary about the content itself
- Any scaffolding meant for the teacher, not the student

FORMATTING:
- Reshape the content into a well-structured reading passage that flows naturally for a student reader
- Give the passage a clear, descriptive title relevant to the topic (NOT the original activity/lesson name)
- Use clear paragraphs, headings where appropriate, and proper formatting
- Output as HTML using ONLY these supported tags:
  <h1><strong>...</strong></h1> for the passage title
  <h2><strong>...</strong></h2> for section headings
  <p>...</p> for paragraphs
  <strong>...</strong> for bold text
  <em>...</em> for italic text
  <u>...</u> for underlined text
  <ol><li><p>...</p></li></ol> for numbered lists
  <ul><li><p>...</p></li></ul> for bullet lists
- Do NOT use any other HTML tags (no <div>, <span>, <h3>-<h6>, <br>, <a>, <img>, etc.)
- Every text block must be wrapped in a tag (paragraphs in <p>, list items in <li><p>)
- The formatted passage will be stored as "passage_text" in the JSON response` : '';

  const passageTextJsonField = includePassageText ? `
  "passage_text": "<h1><strong>Passage Title</strong></h1><p>Formatted passage content here...</p>",` : '';

  return `You are an educational content creator. A teacher is creating a reading comprehension activity from the following material to share with students.

CONTEXT: ${sourceDesc}.

Page Title: ${title}
Source: ${siteName || url || 'Content'}
Grade Level: ${gradeLevel}
${dok.line}Number of Questions: ${isAutomatic ? 'Automatic (decide based on content)' : questionCount}
Question Types: ${qTypesDesc}
${instructionsSection}${countGuidance}
${dok.instructions}

QUESTION IMPORT RULE (HIGHEST PRIORITY):
- If the source content already contains questions (e.g., quiz questions, comprehension questions, review questions, practice problems, test questions, discussion questions), you MUST import them as-is instead of generating new questions.
- Preserve the original question types EXACTLY as they appear in the source. For example, if the source has open-ended questions but the teacher selected "Multiple Choice" only, still import them as open-ended ("open"). Do NOT convert question types to match the requested types.
- Import the questions verbatim — preserve the original wording, options, and correct answers.
- You may add minimal context to a question only if it would be completely unanswerable without it, but do not rephrase or restructure questions.
- If the source contains questions, import ALL of them regardless of the "Number of Questions" setting.
- Only generate NEW questions if the source content does NOT contain any existing questions.

IMPORTANT — TEACHER & STUDENT CONTEXT:
- A teacher is creating this activity from the given material to share as a reading comprehension quiz with students.
- Students WILL see the passage alongside the questions (as a reading comprehension activity).
- Focus on the learning objectives from the material and create comprehension questions accordingly.
- Create questions that test understanding of the passage content.
- The questions should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.
- When generating new questions (only if no existing questions found): ${isAutomaticQuestionTypes(questionTypes) ? 'Choose the best mix of question types (Multiple Choice, Fill in Blank, and/or Open-Ended) based on the content. Use your judgment to pick the most appropriate types for each question.' : `Create a mix of the requested question types: ${qTypesDesc}`}
- When importing existing questions, make sure to add relevant context so each question is clearly tied to the passage content.
${passageTextInstruction}

PASSAGE CONTENT:
"""
${content}
"""

IMPORTANT GUARDRAILS:
- If the content is meaningless, gibberish, contains only navigation elements, or lacks educational value, respond with ONLY this JSON:
  {"noContent": true, "message": "This content doesn't contain meaningful educational content to generate reading comprehension questions from. Please try different content."}
- Only generate questions if the content has clear educational or informational value

For each question, include:
1. The question text
2. The question type (type: "mcq", "fib", or "open")
3. For Multiple Choice: provide 4 options and indicate the correct answer
4. For Fill in Blank: provide the correct answer/phrase
5. For Open-Ended: no options needed
${dok.step ? `6. ${dok.step}` : ''}

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "quiz_title": "Short descriptive title for this passage quiz",${passageTextJsonField}
  "questions": [
    {
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"${dok.jsonExample}
    }
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- quiz_title MUST be under 50 characters (including spaces)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
${dok.requirement}- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of questions based on content (if questions exist, import them; otherwise generate 5-15 questions based on complexity)' : `\n- Generate exactly ${questionCount} questions (not more, not less)`}${includePassageText ? '\n- The passage_text field MUST contain the full formatted passage as valid HTML using ONLY the supported tags listed above' : ''}`;
}

/**
 * Build prompt for flashcard generation
 */
export function buildFlashcardsPrompt(config) {
  const {
    title,
    content,
    gradeLevel,
    cardCount,
    customInstructions = '',
    sourceContext = 'webpage'
  } = config;

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const isAutomatic = cardCount === 'Automatic';
  const countInstruction = isAutomatic
    ? 'an appropriate number of'
    : cardCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- If flashcards are already present in the content, import them as-is (preserving their format and structure)\n- Otherwise, generate enough flashcards to adequately cover the key concepts (typically 8-20 flashcards depending on content length and complexity)\n- Base the number on content depth: shorter content needs fewer flashcards, longer/complex content needs more'
    : '';

  const sourceDesc = buildSourceContextDesc(sourceContext);

  return `You are an educational content creator. Read the following content and generate ${countInstruction} flashcards to help students study key concepts.

CONTEXT: ${sourceDesc}.

Content Title: ${title}
Grade Level: ${gradeLevel}
Number of Flashcards: ${isAutomatic ? 'Automatic (decide based on content)' : cardCount}
${instructionsSection}${countGuidance}

IMPORTANT: The flashcards should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.

CONTENT:
"""
${content}
"""

For each flashcard:
1. Create a clear term, concept, or question for the front
2. Provide a concise, accurate definition or answer for the back
3. Focus on key vocabulary, concepts, and important facts from the content
4. If flashcards are already present in the content, import them as-is rather than generating new ones

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "set_title": "Short descriptive title for this flashcard set",
  "flashcards": [
    {
      "front": "Term or question",
      "back": "Definition or answer"
    }
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- set_title MUST be under 50 characters (including spaces)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of flashcards based on content (if flashcards exist, import them; otherwise generate 8-20 flashcards based on complexity)' : `\n- Generate exactly ${cardCount} flashcards (not more, not less)`}`;
}

/**
 * Build prompt for Google Forms import (imports questions as-is)
 */
export function buildFormsImportPrompt(config) {
  const {
    title,
    content,
    gradeLevel
  } = config;

  return `You are an educational content importer. A teacher has shared a Google Form with questions. Your job is to IMPORT these questions exactly as they are written - do NOT modify, rephrase, or generate new questions.

CONTEXT: This content is from a Google Form created by a teacher.

Form Title: ${title}
Grade Level: ${gradeLevel}

FORM CONTENT:
"""
${content}
"""

IMPORTANT INSTRUCTIONS:
1. IMPORT each question EXACTLY as written in the form - preserve the original wording
2. Identify the question type based on the form structure:
   - Questions with multiple options → "mcq" (multiple choice)
   - Questions asking for a short text response → "open" (open-ended), unless an explicit answer key is present
   - Questions asking for a longer response or paragraph → "open" (open-ended)
   - Rating/scale questions → "mcq" with the scale options
3. For multiple choice questions, import ALL the options exactly as written
4. For the correct answer: if indicated in the form, preserve it; otherwise leave "correct_answer" empty
5. Do NOT add, remove, or modify any questions - this is an IMPORT, not generation

IMPORTANT GUARDRAILS:
- If the form has no questions or only informational sections, respond with ONLY this JSON:
  {"noContent": true, "message": "This form doesn't contain any questions to import. Please try a form with questions."}

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "quiz_title": "${title.length > 47 ? title.substring(0, 47) + '...' : title}",
  "questions": [
    {
      "question": "The exact question text from the form",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"
    }
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- quiz_title should be the form title (max 50 characters)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
- Ensure all commas are present between array elements
- Do not include trailing commas after the last element
- Import ALL questions from the form - do not skip any`;
}

/**
 * Build prompt for YouTube video flashcard generation
 */
export function buildVideoFlashcardsPrompt(config) {
  const {
    videoUrl,
    title,
    gradeLevel,
    cardCount,
    customInstructions = ''
  } = config;

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const isAutomatic = cardCount === 'Automatic';
  const countInstruction = isAutomatic
    ? 'an appropriate number of'
    : cardCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- Generate enough flashcards to adequately cover the key concepts from the video (typically 8-20 flashcards depending on video length and complexity)\n- Base the number on content depth: shorter videos need fewer flashcards, longer/complex videos need more'
    : '';

  return `You are an educational content creator. Watch this YouTube video and generate ${countInstruction} flashcards to help students study key concepts.

CONTEXT: This content is from a YouTube video.

Video: ${videoUrl}
Video Title: ${title}
Grade Level: ${gradeLevel}
Number of Flashcards: ${isAutomatic ? 'Automatic (decide based on content)' : cardCount}
${instructionsSection}${countGuidance}

IMPORTANT: The flashcards should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.

For each flashcard:
1. Create a clear term, concept, or question for the front
2. Provide a concise, accurate definition or answer for the back
3. Focus on key vocabulary, concepts, and important facts from the video
4. Cover the main topics and takeaways from the video content

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "set_title": "Short descriptive title for this flashcard set",
  "flashcards": [
    {
      "front": "Term or question",
      "back": "Definition or answer"
    }
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- set_title MUST be under 50 characters (including spaces)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of flashcards based on video content (typically 8-20 flashcards depending on complexity)' : `\n- Generate exactly ${cardCount} flashcards (not more, not less)`}`;
}

/**
 * Build prompt for PDF document question generation
 * Content is provided via the files array in the API payload, not inline
 */
export function buildPdfPrompt(config) {
  const {
    title,
    pdfUrl,
    gradeLevel,
    questionCount,
    questionTypes = ['mcq'],
    dokLevels = [],
    customInstructions = '',
    activityType = 'assessment'
  } = config;

  const dokArray = Array.isArray(dokLevels) ? dokLevels : (dokLevels ? [dokLevels] : []);
  const isAutomatic = questionCount === 'Automatic';
  const effectiveCount = isAutomatic ? 10 : questionCount;
  const dok = buildDOKSections(dokArray, effectiveCount);
  const qTypesDesc = buildQuestionTypesDesc(questionTypes);
  const isPassage = activityType === 'passage';

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const countInstruction = isAutomatic ? 'an appropriate number of' : questionCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- If the document already contains questions, import them as-is (preserving their format and structure)\n- Otherwise, generate enough questions to adequately cover the key concepts (typically 5-15 questions depending on content length and complexity)\n- Base the number on content depth: shorter documents need fewer questions, longer/complex documents need more'
    : '';

  const passageNote = isPassage
    ? '\n- These questions will accompany the document as reading comprehension questions.\n- Create questions that test understanding of the passage content.'
    : '';

  const questionTypeInstructions = `
For each question, include:
1. The question text
2. The question type (type: "mcq", "fib", or "open")
3. For Multiple Choice: provide 4 options and indicate the correct answer
4. For Fill in Blank: provide the correct answer/phrase
5. For Open-Ended: no options needed
${dok.step ? `6. ${dok.step}` : ''}`;

  const jsonExample = dok.jsonExample
    ? `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"${dok.jsonExample}
    }`
    : `{
      "question": "The question text here",
      "type": "mcq",
      "options": ["Option A", "Option B", "Option C", "Option D"],
      "correct_answer": "Option A"
    }`;

  return `You are an educational content creator. A teacher is creating a quiz from the attached PDF document to share with students.

CONTEXT: This content is from a PDF document.

Document Title: ${title}
Document URL: ${pdfUrl}
Grade Level: ${gradeLevel}
${dok.line}Number of Questions: ${isAutomatic ? 'Automatic (decide based on content)' : questionCount}
Question Types: ${qTypesDesc}
${instructionsSection}${countGuidance}
${dok.instructions}

QUESTION IMPORT RULE (HIGHEST PRIORITY):
- If the document already contains questions (e.g., quiz questions, comprehension questions, review questions, practice problems, test questions, discussion questions), you MUST import them as-is instead of generating new questions.
- Preserve the original question types EXACTLY as they appear in the source. For example, if the document has open-ended questions but the teacher selected "Multiple Choice" only, still import them as open-ended ("open"). Do NOT convert question types to match the requested types.
- Import the questions verbatim — preserve the original wording, options, and correct answers.
- You may add minimal context to a question only if it would be completely unanswerable without it, but do not rephrase or restructure questions.
- If the document contains questions, import ALL of them regardless of the "Number of Questions" setting.
- Only generate NEW questions if the document does NOT contain any existing questions.

IMPORTANT — TEACHER & STUDENT CONTEXT:
- A teacher is creating this activity from the PDF to share as a quiz with students.
- Students will NOT have access to the PDF${isPassage ? ' (but will see the PDF as a reading passage alongside the questions)' : ''}. They will only see the question text and the answer options (for multiple choice).
- Focus on the learning objectives from the document and create questions accordingly.
- Every question MUST be self-contained — include enough context in the question text so a student can answer it${isPassage ? ' based on the passage' : ' without seeing the original document'}.${isPassage ? '' : '\n- Do NOT reference "the passage", "the text", "the document", or "the PDF" in questions — students won\'t see it.'}
- The questions should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.${passageNote}
- When generating new questions (only if no existing questions found): ${isAutomaticQuestionTypes(questionTypes) ? 'Choose the best mix of question types (Multiple Choice, Fill in Blank, and/or Open-Ended) based on the content. Use your judgment to pick the most appropriate types for each question.' : `Create a mix of the requested question types: ${qTypesDesc}`}
- When importing existing questions, make sure to add relevant context so each question is doable for a student.
- Analyze the FULL document content to generate comprehensive questions

${questionTypeInstructions}

IMPORTANT GUARDRAILS:
- If the document is empty, corrupted, or lacks educational value, respond with ONLY this JSON:
  {"noContent": true, "message": "This PDF doesn't contain meaningful educational content to generate questions from. Please try a different document."}
- Only generate questions if the content has clear educational or informational value

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "quiz_title": "Short descriptive title for this quiz",
  "questions": [
    ${jsonExample}
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- quiz_title MUST be under 50 characters (including spaces) - make it descriptive and helpful for teachers to identify the quiz
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
${dok.requirement}- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of questions based on content (if questions exist, import them; otherwise generate 5-15 questions based on complexity)' : `\n- Generate exactly ${questionCount} questions (not more, not less)`}`;
}

/**
 * Build prompt for PDF document flashcard generation
 * Content is provided via the files array in the API payload, not inline
 */
export function buildPdfFlashcardsPrompt(config) {
  const {
    title,
    pdfUrl,
    gradeLevel,
    cardCount,
    customInstructions = ''
  } = config;

  const instructionsSection = customInstructions
    ? `\n\nADDITIONAL INSTRUCTIONS FROM USER:\n${customInstructions}\n`
    : '';

  const isAutomatic = cardCount === 'Automatic';
  const countInstruction = isAutomatic ? 'an appropriate number of' : cardCount;
  const countGuidance = isAutomatic
    ? '\n\nIMPORTANT FOR AUTOMATIC MODE:\n- Generate enough flashcards to adequately cover the key concepts from the document (typically 8-20 flashcards depending on content length and complexity)\n- Base the number on content depth: shorter documents need fewer flashcards, longer/complex documents need more'
    : '';

  return `You are an educational content creator. Analyze the attached PDF document and generate ${countInstruction} flashcards to help students study key concepts.

CONTEXT: This content is from a PDF document.

Document Title: ${title}
Document URL: ${pdfUrl}
Grade Level: ${gradeLevel}
Number of Flashcards: ${isAutomatic ? 'Automatic (decide based on content)' : cardCount}
${instructionsSection}${countGuidance}

IMPORTANT: The flashcards should be appropriate for ${gradeLevel} students in terms of vocabulary, complexity, and concepts.

For each flashcard:
1. Create a clear term, concept, or question for the front
2. Provide a concise, accurate definition or answer for the back
3. Focus on key vocabulary, concepts, and important facts from the document
4. If flashcards are already present in the content, import them as-is rather than generating new ones

Return your response as valid JSON with this exact structure (no markdown, no code blocks, no extra text):
{
  "set_title": "Short descriptive title for this flashcard set",
  "flashcards": [
    {
      "front": "Term or question",
      "back": "Definition or answer"
    }
  ]
}

CRITICAL JSON FORMATTING REQUIREMENTS:
- Return ONLY valid JSON, no markdown code blocks, no explanations before or after
- set_title MUST be under 50 characters (including spaces)
- ALL quotes inside string values MUST be escaped with backslash: use \\" for quotes inside strings
- Ensure all commas are present between array elements
- Do not include trailing commas after the last element${isAutomatic ? '\n- Generate an appropriate number of flashcards based on document content (typically 8-20 flashcards depending on complexity)' : `\n- Generate exactly ${cardCount} flashcards (not more, not less)`}`;
}