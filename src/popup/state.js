// Centralized state management for the popup

import { STORAGE_KEYS, SUBJECTS } from '../shared/constants.js';
import { mapProfileSubjectToExtension, mapGradesToBracket } from '../shared/preference-utils.js';
import { errorLog } from '../shared/debug.js';

class AppState {
  constructor() {
    // User state
    this.user = null;
    this.isAuthenticated = false;
    
    // Current context
    this.currentTab = null;
    this.pageType = null; // 'youtube', 'webpage', 'selection', 'google-workspace', 'google-form'
    this.activityType = null; // 'assessment', 'video', 'passage', 'flashcard'
    
    // Selected text data (if any)
    this.selectedTextData = null;
    
    // Form state
    this.formState = {
      subject: 'Science',
      gradeLevel: 'Middle School',
      questionCount: 'Automatic',
      questionTypes: ['automatic'],
      dokLevels: [],
      customInstructions: ''
    };
    
    // Streaming state
    this.streamingState = null;
    
    // Generated content
    this.generatedContent = {
      questions: [],
      flashcards: [],
      quizTitle: '',
      setTitle: '',
      videoInfo: null,
      contentInfo: null,
      passageText: null
    };
    
    // Saved quiz info (for auto-save on generation complete)
    this.savedQuiz = null;
    
    // Listeners for state changes
    this._listeners = new Set();
  }
  
  // Subscribe to state changes
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }
  
  // Notify listeners of state change
  _notify(key, value) {
    this._listeners.forEach(listener => listener(key, value, this));
  }
  
  // User methods
  setUser(user) {
    this.user = user;
    this.isAuthenticated = !!user;
    this._notify('user', user);
  }
  
  // Context methods
  setCurrentTab(tab) {
    this.currentTab = tab;
    this._notify('currentTab', tab);
  }
  
  setPageType(type) {
    this.pageType = type;
    this._notify('pageType', type);
  }
  
  setActivityType(type) {
    this.activityType = type;
    this._notify('activityType', type);
  }
  
  setSelectedTextData(data) {
    this.selectedTextData = data;
    this._notify('selectedTextData', data);
  }
  
  // Form state methods
  updateFormState(updates) {
    this.formState = { ...this.formState, ...updates };
    this._notify('formState', this.formState);
  }
  
  resetFormState() {
    this.formState = {
      subject: 'Science',
      gradeLevel: 'Middle School',
      questionCount: 'Automatic',
      questionTypes: ['automatic'],
      dokLevels: [],
      customInstructions: ''
    };
    this._notify('formState', this.formState);
  }

  // Initialize form defaults from saved preferences or user profile
  async initializeFormDefaults() {
    const HARDCODED_DEFAULTS = {
      subject: 'Science',
      gradeLevel: 'Middle School'
    };

    try {
      // Step 1: Load saved preferences from storage
      const savedPrefs = await chrome.storage.local.get([
        STORAGE_KEYS.USER_PREF_SUBJECT,
        STORAGE_KEYS.USER_PREF_GRADE
      ]);

      let subject = savedPrefs[STORAGE_KEYS.USER_PREF_SUBJECT] || null;
      let gradeLevel = savedPrefs[STORAGE_KEYS.USER_PREF_GRADE] || null;

      // Step 2: If no saved prefs, try profile-based defaults
      if (!subject && this.user?.subject_tags) {
        subject = mapProfileSubjectToExtension(this.user.subject_tags, SUBJECTS);
      }

      if (!gradeLevel && this.user?.grades) {
        gradeLevel = mapGradesToBracket(this.user.grades);
      }

      // Step 3: Fall back to hardcoded defaults
      subject = subject || HARDCODED_DEFAULTS.subject;
      gradeLevel = gradeLevel || HARDCODED_DEFAULTS.gradeLevel;

      // Update form state with resolved values
      this.formState = {
        ...this.formState,
        subject,
        gradeLevel
      };

      this._notify('formState', this.formState);

      return { subject, gradeLevel };
    } catch (error) {
      errorLog('[WG Extension] Error initializing form defaults:', error);
      return HARDCODED_DEFAULTS;
    }
  }

  // Streaming state methods
  setStreamingState(state) {
    this.streamingState = state;
    this._notify('streamingState', state);
  }
  
  updateStreamingState(updates) {
    if (this.streamingState) {
      this.streamingState = { ...this.streamingState, ...updates };
      this._notify('streamingState', this.streamingState);
    }
  }
  
  clearStreamingState() {
    this.streamingState = null;
    this._notify('streamingState', null);
  }
  
  // Generated content methods
  setGeneratedQuestions(questions, quizTitle, videoInfo = null, contentInfo = null, passageText = null) {
    this.generatedContent = {
      ...this.generatedContent,
      questions,
      quizTitle,
      videoInfo,
      contentInfo,
      passageText
    };
    this._notify('generatedContent', this.generatedContent);
  }
  
  setGeneratedFlashcards(flashcards, setTitle) {
    this.generatedContent = {
      ...this.generatedContent,
      flashcards,
      setTitle
    };
    this._notify('generatedContent', this.generatedContent);
  }
  
  clearGeneratedContent() {
    this.generatedContent = {
      questions: [],
      flashcards: [],
      quizTitle: '',
      setTitle: '',
      videoInfo: null,
      contentInfo: null,
      passageText: null
    };
    this._notify('generatedContent', this.generatedContent);
  }
  
  // Get export data
  getExportData() {
    return {
      questions: this.generatedContent.questions,
      flashcards: this.generatedContent.flashcards,
      quizTitle: this.generatedContent.quizTitle,
      setTitle: this.generatedContent.setTitle,
      videoInfo: this.generatedContent.videoInfo,
      contentInfo: this.generatedContent.contentInfo,
      passageText: this.generatedContent.passageText,
      subject: this.formState.subject,
      gradeLevel: this.formState.gradeLevel,
      activityType: this.activityType
    };
  }
  
  // Saved quiz methods (for auto-save on generation complete)
  setSavedQuiz(quizId, versionId) {
    this.savedQuiz = { quizId, versionId };
    this._notify('savedQuiz', this.savedQuiz);
  }
  
  clearSavedQuiz() {
    this.savedQuiz = null;
    this._notify('savedQuiz', null);
  }
  
  // Reset all state
  reset() {
    this.user = null;
    this.isAuthenticated = false;
    this.currentTab = null;
    this.pageType = null;
    this.activityType = null;
    this.selectedTextData = null;
    this.resetFormState();
    this.clearStreamingState();
    this.clearGeneratedContent();
    this._notify('reset', null);
  }
}

// Singleton instance
export const state = new AppState();

// For backwards compatibility with window.* globals during migration
if (typeof window !== 'undefined') {
  window.appState = state;
}

