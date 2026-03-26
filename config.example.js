// Configuration for the Wayground Extension
// Copy this file to config.js

self.CONFIG = {
  // Backend URL for AI generation
  BACKEND_URL: 'https://wayground.com/_aiserver/main/public/v1',

  // Model to use for generation
  // Supported: gemini-2.0-flash, gemini-2.5-flash, gpt-4o, claude-3-5-sonnet-20241022
  MODEL: 'gemini-2.5-flash',

  // Base URL for Wayground - all other Wayground URLs derive from this
  // For dev testing: 'https://dev.quizizz.com'
  WAYGROUND_BASE: 'https://wayground.com',

  // Google Analytics 4 (Measurement Protocol)
  // Get these from GA4 Admin > Data Streams > Measurement Protocol API secrets
  // Leave empty to disable analytics
  GA_MEASUREMENT_ID: '',   // e.g. 'G-XXXXXXXXXX'
  GA_API_SECRET: ''        // Generate in GA4 Admin
};

