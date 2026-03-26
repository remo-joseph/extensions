// Normalize generated questions before transforming to Wayground payloads.
// This prevents one malformed question from causing the whole batch upload to fail.

function toTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeMCQ(question) {
  const cleanedOptions = Array.isArray(question.options)
    ? question.options
      .map(opt => toTrimmedString(opt))
      .filter(Boolean)
    : [];

  // MCQ requires at least two valid options. Otherwise treat as open response.
  if (cleanedOptions.length < 2) {
    return {
      ...question,
      type: 'open',
      options: [],
      correct_answer: ''
    };
  }

  const normalizedCorrectAnswer = toTrimmedString(question.correct_answer);
  const safeCorrectAnswer = cleanedOptions.includes(normalizedCorrectAnswer)
    ? normalizedCorrectAnswer
    : cleanedOptions[0];

  return {
    ...question,
    type: 'mcq',
    options: cleanedOptions,
    correct_answer: safeCorrectAnswer
  };
}

function normalizeFIB(question) {
  const answerText = toTrimmedString(question.correct_answer || question.answer);

  // BLANK without an answer is invalid for export; use OPEN instead.
  if (!answerText) {
    return {
      ...question,
      type: 'open',
      options: [],
      correct_answer: ''
    };
  }

  return {
    ...question,
    type: 'fib',
    correct_answer: answerText
  };
}

export function normalizeQuestionForExport(rawQuestion) {
  const question = rawQuestion && typeof rawQuestion === 'object' ? { ...rawQuestion } : {};

  // Ensure downstream transforms always receive a string question prompt.
  question.question = toTrimmedString(question.question);
  question.type = toTrimmedString(question.type).toLowerCase();

  if (question.type === 'fib') {
    return normalizeFIB(question);
  }

  if (question.type === 'mcq') {
    return normalizeMCQ(question);
  }

  return {
    ...question,
    type: 'open',
    options: [],
    correct_answer: ''
  };
}
