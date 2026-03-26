// Shared form component builders - eliminates duplication across UI functions

import { SUBJECTS, GRADE_LEVELS, QUESTION_COUNTS, DOK_LEVELS, FORMAT_CONFIG } from '../../shared/constants.js';

/**
 * Build subject select dropdown HTML
 */
export function buildSubjectSelect(selectedValue = 'Science') {
  const options = SUBJECTS.map(s => 
    `<option value="${s.value}"${s.value === selectedValue ? ' selected' : ''}>${s.label}</option>`
  ).join('');
  
  return `<select class="mini-select" id="subjectSelect">${options}</select>`;
}

/**
 * Build grade level select dropdown HTML
 */
export function buildGradeSelect(selectedValue = 'Middle School') {
  const options = GRADE_LEVELS.map(g => 
    `<option value="${g.value}"${g.value === selectedValue ? ' selected' : ''}>${g.label}</option>`
  ).join('');
  
  return `<select class="mini-select" id="gradeSelect">${options}</select>`;
}

/**
 * Build question/flashcard count select HTML
 */
export function buildCountSelect(selectedValue = 'Automatic', itemLabel = 'questions') {
  const options = QUESTION_COUNTS.map(count => {
    const label = count === 'Automatic' ? 'Automatic' : `${count} ${itemLabel}`;
    return `<option value="${count}"${count === selectedValue ? ' selected' : ''}>${label}</option>`;
  }).join('');

  return `<select class="mini-select" id="countSelect">${options}</select>`;
}

/**
 * Build question type pills (multi-select) HTML
 */
export function buildQuestionTypePills(selectedTypes = ['automatic']) {
  const types = [
    { id: 'automatic', label: 'Automatic' },
    { id: 'mcq', label: 'Multiple Choice' },
    { id: 'fib', label: 'Fill in Blank' },
    { id: 'open', label: 'Open Ended' }
  ];
  
  const pills = types.map(t => 
    `<button class="pill${selectedTypes.includes(t.id) ? ' selected' : ''}" data-type="${t.id}">${t.label}</button>`
  ).join('');
  
  return `
    <div class="mini-label">Question Types</div>
    <div class="pills-row" id="questionTypePills">${pills}</div>
  `;
}

/**
 * Build DOK level pills (multi-select) HTML
 */
export function buildDOKPills(selectedLevels = []) {
  const pills = DOK_LEVELS.map(dok => 
    `<button class="pill${selectedLevels.includes(dok) ? ' selected' : ''}" data-dok="${dok}">${dok}</button>`
  ).join('');
  
  return `
    <div class="mini-label">DOK Level (optional)</div>
    <div class="pills-row" id="dokPills">${pills}</div>
  `;
}

/**
 * Build custom instructions input HTML
 */
export function buildCustomInstructionsInput() {
  return `<input type="text" class="mini-input" id="customInstructions" placeholder="Custom instructions (optional)" style="width: 100%; margin-bottom: 12px;">`;
}

/**
 * Build format header with icon and back button HTML
 */
export function buildFormatHeader(activityType, sourceTitle, showBackBtn = true) {
  const format = FORMAT_CONFIG[activityType] || FORMAT_CONFIG.assessment;
  const truncatedTitle = sourceTitle && sourceTitle.length > 50 
    ? sourceTitle.substring(0, 50) + '...' 
    : (sourceTitle || '');
  
  return `
    <div class="format-header-row">
      <button class="content-back-btn${showBackBtn ? ' visible' : ''}" id="contentBackBtn">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M19 12H5M12 19l-7-7 7-7"/>
        </svg>
      </button>
      <div class="format-header">
        <div class="format-icon">
          <img src="${format.icon}" alt="${format.name}">
        </div>
        <div class="format-info">
          <p class="format-title">${format.name}</p>
          <p class="format-source" id="formatSource">${escapeHtml(truncatedTitle)}</p>
        </div>
      </div>
    </div>
  `;
}

/**
 * Get the CTA label based on activity type
 */
function getCreateButtonLabel(activityType) {
  switch (activityType) {
    case 'video': return 'Create interactive video';
    case 'assessment': return 'Create assessment';
    case 'passage': return 'Create passage';
    case 'flashcard': return 'Create flashcards';
    default: return 'Create questions';
  }
}

/**
 * Build the sticky footer with create button HTML
 */
export function buildCreateButton(activityType = 'assessment') {
  const label = getCreateButtonLabel(activityType);
  return `
    <div class="sticky-footer">
      <button class="btn btn-primary btn-full" id="createQuestionsBtn">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 5v14M5 12h14"></path>
        </svg>
        ${label}
      </button>
    </div>
  `;
}

/**
 * Build the complete generation form HTML
 * This consolidates the duplicated form markup from 5 different functions
 */
export function buildGenerationForm(config) {
  const {
    activityType = 'assessment',
    sourceTitle = '',
    showBackBtn = true,
    showQuestionTypes = true,
    showDOK = true,
    showCustomInstructions = true,
    selectedSubject = 'Science',
    selectedGrade = 'Middle School',
    selectedCount = 'Automatic',
    selectedQuestionTypes = ['mcq'],
    selectedDOKs = []
  } = config;
  
  const isFlashcard = activityType === 'flashcard';
  const itemLabel = isFlashcard ? 'flashcards' : 'questions';

  return `
    <div class="card-content-scrollable">
      ${buildFormatHeader(activityType, '', showBackBtn)}

      <div class="mini-label">Subject & Grade</div>
      <div class="input-row">
        <div class="input-group half">
          ${buildSubjectSelect(selectedSubject)}
        </div>
        <div class="input-group half">
          ${buildGradeSelect(selectedGrade)}
        </div>
      </div>

      <div class="mini-label">Number of ${itemLabel}</div>
      <div class="input-row">
        <div class="input-group">
          ${buildCountSelect(selectedCount, itemLabel)}
        </div>
      </div>

      ${showQuestionTypes && !isFlashcard ? buildQuestionTypePills(selectedQuestionTypes) : ''}

      ${showDOK && !isFlashcard ? buildDOKPills(selectedDOKs) : ''}

      ${showCustomInstructions && !isFlashcard ? buildCustomInstructionsInput() : ''}
    </div>

    ${buildCreateButton(activityType)}
  `;
}

/**
 * Attach event listeners for form pills (question types and DOK)
 * Returns cleanup function
 */
export function attachPillListeners(onQuestionTypesChange, onDOKsChange) {
  const questionTypePills = document.getElementById('questionTypePills');
  const dokPills = document.getElementById('dokPills');
  
  const questionTypeHandler = (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    
    const clickedType = pill.getAttribute('data-type');
    
    if (clickedType === 'automatic') {
      // Clicking Automatic: select it and deselect all specific types
      const allPills = questionTypePills.querySelectorAll('.pill');
      allPills.forEach(p => {
        if (p.getAttribute('data-type') === 'automatic') {
          p.classList.add('selected');
        } else {
          p.classList.remove('selected');
        }
      });
    } else {
      // Clicking a specific type: deselect Automatic, toggle the clicked pill
      const autoPill = questionTypePills.querySelector('.pill[data-type="automatic"]');
      if (autoPill) autoPill.classList.remove('selected');
      pill.classList.toggle('selected');
      
      // If no specific types remain selected, re-select Automatic
      const specificSelected = Array.from(questionTypePills.querySelectorAll('.pill.selected'))
        .filter(p => p.getAttribute('data-type') !== 'automatic');
      if (specificSelected.length === 0) {
        if (autoPill) autoPill.classList.add('selected');
      }
    }
    
    const selectedTypes = Array.from(questionTypePills.querySelectorAll('.pill.selected'))
      .map(p => p.getAttribute('data-type'));
    onQuestionTypesChange(selectedTypes);
  };
  
  const dokHandler = (e) => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    
    pill.classList.toggle('selected');
    const selectedDOKs = Array.from(dokPills.querySelectorAll('.pill.selected'))
      .map(p => p.getAttribute('data-dok'));
    onDOKsChange(selectedDOKs);
  };
  
  if (questionTypePills) {
    questionTypePills.addEventListener('click', questionTypeHandler);
  }
  
  if (dokPills) {
    dokPills.addEventListener('click', dokHandler);
  }
  
  // Return cleanup function
  return () => {
    if (questionTypePills) {
      questionTypePills.removeEventListener('click', questionTypeHandler);
    }
    if (dokPills) {
      dokPills.removeEventListener('click', dokHandler);
    }
  };
}

/**
 * Get current form values from DOM
 */
export function getFormValues() {
  const countValue = document.getElementById('countSelect')?.value || 'Automatic';
  // Parse with validation - fallback to 'Automatic' if NaN
  const parsed = parseInt(countValue, 10);
  const questionCount = countValue === 'Automatic' ? 'Automatic' : (isNaN(parsed) ? 'Automatic' : parsed);

  return {
    subject: document.getElementById('subjectSelect')?.value || 'Science',
    gradeLevel: document.getElementById('gradeSelect')?.value || 'Middle School',
    questionCount,
    customInstructions: document.getElementById('customInstructions')?.value?.trim() || '',
    questionTypes: Array.from(document.querySelectorAll('#questionTypePills .pill.selected') || [])
      .map(p => p.getAttribute('data-type')),
    dokLevels: Array.from(document.querySelectorAll('#dokPills .pill.selected') || [])
      .map(p => p.getAttribute('data-dok'))
  };
}

/**
 * HTML escape utility
 */
export function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

