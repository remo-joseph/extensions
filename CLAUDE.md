# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## Quick Reference

```bash
# Build & Development
npm install              # Install dependencies
npm run build            # Production build to /dist/
npm run dev              # Development build with watch mode
npm run test:e2e         # Run end-to-end tests (requires Chrome)

# Git (dual-remote setup)
git push origin main     # Quizizz org repo (primary)
git push personal main   # Personal repo

# Load in Chrome
# 1. chrome://extensions/ → Enable Developer mode
# 2. Load unpacked → select /dist folder
# 3. After changes: npm run build → refresh extension
```

**Key Entry Points:**
| Context | Entry Point | Output |
|---------|-------------|--------|
| Popup UI | `src/popup/index.js` | `dist/popup.js` |
| Background | `src/background/index.js` | `dist/background.js` |
| YouTube | `src/content/youtube.js` | `dist/content.js` |
| Google Workspace | `src/content/google-workspace.js` | `dist/google-workspace-content.js` |
| ChatGPT | `src/content/chatgpt.js` | `dist/chatgpt-content.js` |
| PDF | `src/content/pdf.js` | `dist/pdf-content.js` |

**Debug Logs:**
- Popup: Inspect popup → Console (filter: `[WG Extension]`)
- Background: `chrome://extensions/` → "Service worker" link

---

## Working with Claude — Important Instructions

### Git & Deployment
- **Do NOT push to GitHub** until explicitly asked. Always wait for the user to approve and request a push.
- After pushing, confirm which remote(s) were updated.

### Version Management (Chrome Web Store)
The extension version in `manifest.json` must be incremented before each Chrome Web Store upload (Chrome rejects same/lower versions).

**Versioning scheme:** `MAJOR.MINOR.PATCH` (e.g., `1.1.0`)
- **PATCH** (1.0.0 → 1.0.1): Bug fixes only
- **MINOR** (1.0.0 → 1.1.0): New features, significant improvements, production hardening
- **MAJOR** (1.0.0 → 2.0.0): Breaking changes or major rewrites

**Before Chrome Web Store upload:**
1. Bump version in `manifest.json`
2. Run `npm run build`
3. Zip the `dist/` folder
4. Upload to Chrome Web Store

### Communication
- **After completing a feature implementation**, ask: *"Should I update CLAUDE.md with any changes from this work?"*
- Keep the user informed of architectural decisions that may affect future work.

---

## Code Writing Principles

These principles guide all code changes in this repository:

### Architecture
- **Modular by default**: Split code by responsibility. Avoid mega-files; each module should have a clear, single purpose.
- **One source of truth for state**: No `window.*` globals. Use centralized state (`src/popup/state.js`) with explicit update methods.
- **Config-driven UI**: Build one renderer/form-builder and vary behavior via context/config—not copy-paste.
- **Reusable utilities only**: Shared helpers live in `utils/` and must be pure + testable where possible.

### Streaming & Data Flow
- **Single streaming pipeline**: One streaming handler/factory, consistent message schema everywhere.
- **Consistency > cleverness**: Same patterns for prompts/parsing/exports across all formats.

### Developer Experience
- **Make the "happy path" obvious**: A new developer (or future you) should know where to add things in <2 minutes.
- **Make errors first-class**: Handle failure states intentionally (auth fail, token expired, streaming interrupted).
- **Delete dead paths**: Remove unused functions once migrated; don't keep legacy code "just in case".

### Resource Management
- **Always clean up observers**: Store MutationObservers in module-level variables; disconnect before creating new ones.
- **Track all timers**: Store timeout/interval IDs; clear before setting new ones.
- **Use injection locks**: Prevent duplicate async operations with flags or Sets.
- **Validate before destructure**: Check objects exist before destructuring properties.
- **Wrap storage operations**: All `chrome.storage` calls in try-catch with graceful fallbacks.

### Performance
- **Performance by design**: Do heavy work in background, keep popup lean, don't re-render unnecessarily.

### UI Consistency
- **Keep UI predictable**: One shared layout + component set, consistent labels/states (loading/error/success), and identical interactions across all content types.

---

## Purpose of this repo
This is a **Manifest V3 Chrome Extension** for Wayground that generates educational resources (assessments/questions and flashcards) from:
- **YouTube videos**
- **Any webpage** (via Readability extraction)
- **PDF documents** (via backend file processing with `files` API)
- **Google Workspace** (Docs, Slides, Sheets, Forms — via Drive export with OAuth)
- **Google Slides presentations** (import slides as Wayground presentations with optional AI question generation)
- **User-selected text** (50+ words to capture direct selection in popup; generation requires 10+ words in background validation)
- **ChatGPT responses** (auto-detects educational content and offers import)

The extension uses a **modular architecture** with webpack bundling:
- **Popup UI**: `src/popup/` → bundled to `dist/popup.js`
- **Service Worker**: `src/background/` → bundled to `dist/background.js`
- **Content Scripts**: `src/content/` → bundled to `dist/content.js`, `dist/google-workspace-content.js`, `dist/chatgpt-content.js`, `dist/pdf-content.js`

---

### Git remotes / repository sync

This repo is synced to **two GitHub repositories**:

| Remote | URL | Purpose |
|--------|-----|---------|
| `origin` | `git@github.com:quizizz/wayground-extension-v2.git` | Quizizz org repo (primary) |
| `personal` | `git@github.com:prrranavv/wayground-extension-v2.git` | Personal repo |

**Push to either:**
```bash
git push origin main              # quizizz org repo
git push personal main            # personal repo
```

**Pull from either:**
```bash
git pull origin main
git pull personal main
```

**Note:** Primary development happens on `origin` (quizizz org). Use `personal` for backup/personal tracking.

---

### Build System

This extension uses **webpack** for bundling. The source code lives in `/src/` and builds to `/dist/`.

**To build:**
```bash
npm install       # Install dependencies
npm run build     # Production build to /dist/
npm run dev       # Development build with watch mode
```

**Development workflow:**
1. Run `npm run build` to create the `/dist/` folder
2. Load the `/dist/` folder as an unpacked extension in Chrome
3. Use `npm run dev` for hot reloading during development

### Loading the Extension in Chrome

1. Run `npm run build` to create/update the `/dist` folder
2. Go to `chrome://extensions/`
3. Enable **Developer mode** (toggle in top right)
4. Click **Load unpacked**
5. Select the `/dist` folder: `wg-extension/dist`

**After making changes:**
- Run `npm run build` again
- Click the refresh icon on the extension card in `chrome://extensions/`

**Note:** Always load `/dist`, not the root folder. The root contains source files; `/dist` contains the bundled extension.

**Directory structure:**
```
src/
├── popup/              # Popup UI modules
│   ├── index.js        # Entry point
│   ├── state.js        # Centralized state management
│   ├── streaming.js    # Streaming handlers
│   ├── feedback.js     # In-app feedback form (Google Forms integration)
│   └── ui/
│       ├── form-builder.js   # Reusable form components
│       ├── renderer.js       # Main UI rendering
│       └── templates.js      # HTML templates
├── background/         # Service worker modules
│   ├── index.js        # Entry point
│   ├── auth.js         # Authentication
│   ├── google-integration.js  # Google Drive/Slides/Forms token + content fetch
│   ├── google-oauth.js        # OAuth fallback flow for Google auth
│   ├── generation/     # AI generation
│   │   ├── prompts.js
│   │   ├── streaming.js
│   │   └── parser.js
│   ├── exports/        # Wayground export
│   │   ├── helpers.js
│   │   ├── quiz.js
│   │   ├── video.js
│   │   ├── passage.js
│   │   ├── flashcards.js
│   │   └── presentation.js
│   └── utils/
│       ├── wayground-tab.js
│       └── pdf-upload.js    # PDF upload (Google Drive → S3 and direct URL → S3)
├── content/
│   ├── youtube.js           # YouTube content script
│   ├── google-workspace.js  # Google Docs/Slides/Sheets/Forms integration
│   ├── chatgpt.js           # ChatGPT educational content detection
│   └── pdf.js               # PDF page "Create activity" button
└── shared/
    ├── constants.js        # Shared constants
    ├── config.js           # Config accessors (getWaygroundBase, getBackendUrl, getModel, etc.)
    ├── debug.js            # Debug logging utility (debugLog, errorLog, warnLog, DEBUG)
    └── preference-utils.js # User preference mapping utilities

test/
├── e2e/                    # End-to-end tests (Puppeteer + Jest)
│   ├── jest.config.js      # Jest configuration for e2e tests
│   ├── setup.js            # Auto-detects dev/prod from config.js, loads credentials
│   ├── helpers.js          # Shared test utilities (auth, frame recovery, env helpers)
│   ├── youtube-assessment.test.js
│   ├── youtube-flashcards.test.js
│   ├── googledoc-assessment.test.js
│   ├── googledoc-flashcards.test.js
│   ├── googledoc-passage.test.js
│   ├── googleslide-assessment.test.js
│   ├── googleslide-flashcards.test.js
│   ├── googleslide-passage.test.js
│   ├── googleform-import.test.js
│   ├── webpage-assessment.test.js
│   ├── webpage-flashcards.test.js
│   ├── webpage-passage.test.js
│   ├── pdf-flashcards.test.js
│   └── pdf-passage.test.js
├── TEST-CLAUDE.md          # Comprehensive test documentation
├── .env                    # Test environment variables (gitignored)
└── .env.example            # Template for test env vars
```

---

### Quick mental model (3 execution contexts)
- **Popup UI (extension page)**: `popup.html` + `src/popup/`
  - Renders UI, reads active tab/selection, starts streaming generation, shows output, triggers export/copy.
  - Entry point: `src/popup/index.js` → bundles to `dist/popup.js`
  - Runs inside an iframe overlay injected by the background script (not a standard browser popup).
- **Service worker (background)**: `src/background/`
  - Handles auth checks, token fetching, AI generation via Wayground backend proxy, export/publish to Wayground, overlay injection, and sign-in tab monitoring.
  - Entry point: `src/background/index.js` → bundles to `dist/background.js`
  - On extension icon click: injects iframe overlay into the active tab (instead of opening a standard popup).
  - On first install: opens `welcome.html` onboarding page.
- **Content scripts (web pages)**:
  - `src/content/youtube.js`: YouTube-only "Make it interactive" floating button next to video title. On click, sends `openPopup` message to background which injects the iframe overlay.
  - `src/content/google-workspace.js`: Google Docs/Slides/Forms integration; injects Wayground "Create activity" button in toolbar. Sheets are explicitly skipped.
  - `src/content/chatgpt.js`: ChatGPT integration; detects educational AI responses and injects a Wayground button into the action bar. Uses `__wgChatGPTScriptInjected` guard to prevent duplicate injection.
  - `src/content/pdf.js`: PDF page integration; injects "Create activity" button on pages displaying PDF files. Detects PDFs via `<embed type="application/pdf">` or `.pdf` URL extension. Button is a fixed-position pill (top-right), styled with beige background (`#F3EFDA`). Adjusts position if Kami extension is detected.

---

### Repository layout

**Root files:**
- `manifest.json`: Extension configuration (transformed during build — see note below)
- `popup.html`: The entire UI + design system CSS
- `welcome.html`: First-install onboarding page (pin-the-extension instructions)
- `welcome.js`: Welcome page event handler (closes tab on "Got it!" click)
- `config.js`: Backend/model configuration (gitignored - use `config.example.js` as template)
- `config.example.js`: Template for config.js
- `Readability.js`: Mozilla Readability library (third-party)
- `webpack.config.js`: Build configuration
- `package.json`: NPM dependencies
- Asset files: `wg-icon.png`, `wg-icon-bars.png`, `wg-logo.svg`, `wg-logo-dark.png`, `wg-logo-full.png`, `wg-loader-pink.json`

**Source code (`/src/`):**
- `popup/`: Popup UI modules (state, rendering, streaming, feedback)
- `background/`: Service worker modules (auth, generation, exports, Google OAuth)
- `content/`: Content scripts (youtube, google-workspace, chatgpt, pdf)
- `shared/`: Shared constants, configuration accessors, and analytics utilities

**Build output (`/dist/`):**
- Bundled JS files + copied assets — **load this folder as unpacked extension**

---

### Chrome extension configuration (`manifest.json`)
- **manifest_version**: 3
- **name**: "Wayground AI (BETA)" — update when dropping beta label
- **version**: `1.3.0` (must increment before each Chrome Web Store upload)
- **background**: `service_worker: background.js`
- **content scripts** (in source `manifest.json`, YouTube and ChatGPT only):
  - YouTube: `content.js` on `https://www.youtube.com/*`, `https://youtube.com/*`
  - ChatGPT: `chatgpt-content.js` on `https://chat.openai.com/*`, `https://chatgpt.com/*`
  - **Note:** Google Workspace content script is added at build time by webpack's CopyPlugin transform. The build adds:
    - `google-workspace-content.js` on `https://docs.google.com/document/*`, `https://docs.google.com/presentation/*`, `https://docs.google.com/forms/*`, `https://forms.google.com/*`
  - **PDF content script registration is dynamic**: `pdf-content.js` is registered via `chrome.scripting.registerContentScripts` in `src/background/index.js` after optional PDF permissions are granted. Script ID: `wg-pdf-content`; matches from `PDF_ORIGINS`.
- **web_accessible_resources**: `popup.html`, `welcome.html`, `welcome.js`, `popup.js`, `Readability.js`, `wg-loader-pink.json`, `wg-logo.svg`, `wg-logo-dark.png`, `wg-icon.png`, `wg-icon-bars.png`
- **permissions**:
  - `scripting`, `tabs`, `activeTab`, `storage`
- **host_permissions**:
  - Wayground (`https://wayground.com/*`, `https://www.wayground.com/*`)
  - Dev (temporary): `https://dev.quizizz.com/*` — **remove before Chrome Web Store upload**
  - YouTube
  - Google Workspace + Google APIs (`https://slides.googleapis.com/*`)
  - ChatGPT (`https://chat.openai.com/*`, `https://chatgpt.com/*`)
  - Note: `<all_urls>` is NOT needed - `activeTab` permission provides temporary access for Readability extraction
- **optional_host_permissions**:
  - PDF files (`*://*/*.pdf`, `*://*/*.PDF`) — requested on demand from popup; enables PDF fetch and dynamic PDF content-script registration

---

### Configuration (`config.js`)

The build system bundles `config.js` into both the popup and background scripts (via webpack entry arrays). The config requires:
- `CONFIG.WAYGROUND_BASE` - Base URL for all Wayground endpoints (dev: `https://dev.quizizz.com`, prod: `https://wayground.com`)
- `CONFIG.MODEL` - Model name (e.g. `gemini-2.0-flash`, `gpt-4o`, `claude-3-5-sonnet-20241022`)

**Setup:**
1. Copy `config.example.js` to `config.js`
2. Set `WAYGROUND_BASE` to `https://dev.quizizz.com` (dev) or `https://wayground.com` (prod)
3. Choose your preferred model
4. Run `npm run build`

**Important:**
- `config.js` is in `.gitignore` - keeps environment-specific config out of repo
- The config is bundled into both popup and background scripts during build
- `config.js` is also copied to `dist/` by webpack CopyPlugin
- No AI provider API keys needed - generation/authentication uses the user's Wayground session
- **Note:** `config.example.js` still includes a `BACKEND_URL` field for legacy reasons, but it is redundant — `getBackendUrl()` derives the backend URL from `WAYGROUND_BASE`. The `BACKEND_URL` field is ignored by config accessors.
- **Build-time validation**: If `config.js` is missing, the build fails with a helpful error message directing users to copy `config.example.js`
- **Runtime validation**: If CONFIG is somehow missing at runtime, accessors log a warning (once) pointing to `config.example.js`
- **Single source of truth**: `WAYGROUND_BASE` is the only URL that needs to change between dev and prod — all other URLs are derived from it via config accessors
- Optional analytics config in `config.example.js`: `GA_MEASUREMENT_ID` and `GA_API_SECRET` (leave empty to disable GA4 telemetry)

**Config accessors** (`src/shared/config.js`) — all derive from `WAYGROUND_BASE`:
- `getWaygroundBase()` - Returns the base URL (strips trailing slash)
- `getBackendUrl()` - Returns `${base}/_aiserver/main/public/v1`
- `getWaygroundApiUrl()` - Returns `${base}/_api/main`
- `getAuthServerUrl()` - Returns `${base}/_authserver/public/public/v1`
- `getOAuthUrl()` - Returns `${base}/admin/oauth/google-drive`
- `getWaygroundDomain()` - Extracts hostname from base URL (for tab matching)
- `getBackendDomain()` - Extracts hostname from backend URL
- `getModel()` - Returns model name with fallback
- `getGAMeasurementId()` - Returns GA4 Measurement ID (or `null`)
- `getGAApiSecret()` - Returns GA4 API secret (or `null`)
- All accessors call `validateConfig()` which logs a helpful warning if CONFIG is missing

**Supported models:**
- Google: `gemini-2.0-flash`, `gemini-2.5-flash`, `gemini-2.5-pro`
- OpenAI: `gpt-4o`, `gpt-4o-mini`, `gpt-4.1-mini`
- Anthropic: `claude-3-5-sonnet-20241022`, `claude-3-7-sonnet-20250219`

---

### Storage keys (`chrome.storage.local` / `chrome.storage.session`)
Used for cross-context handoff, caching, and analytics sessioning:
- **`wgSelectedText`**: raw selected text (from popup selection flow/storage fallback)
- **`wgSelectedExcerpt`**: first line excerpt for UI
- **`wgSelectedUrl`**: URL where selection happened
- **`wgSelectedTimestamp`**: ms epoch; popup only trusts selection within ~60s
- **`wgGoogleTokenCache`**: cached Google token response (background)
- **`wgGoogleTokenCacheTime`**: ms epoch; token cache TTL ~30 minutes
- **`wgChatGPTResponseText`**: full text from ChatGPT educational response
- **`wgChatGPTResponseExcerpt`**: first line excerpt for UI display
- **`wgChatGPTResponseUrl`**: ChatGPT conversation URL
- **`wgChatGPTResponseTimestamp`**: ms epoch; popup only trusts response within ~60s
- **`wgChatGPTAutoAssessment`**: flag to auto-trigger assessment flow
- **`wgUserPrefSubject`**: user's last-used subject (persisted across sessions)
- **`wgUserPrefGradeLevel`**: user's last-used grade level (persisted across sessions)
- **`wgOnboardingComplete`**: flag set after first-install welcome page is shown (prevents re-showing)
- **`wgAnalyticsClientId`**: GA4 client ID (persistent, `chrome.storage.local`)
- **`wgAnalyticsSessionData`**: analytics session data (`chrome.storage.session`, 30-minute inactivity TTL)

Note: Auth is checked fresh on every popup open (no caching).

---

### Centralized Timeout Values (`TIMEOUTS` constant)
All timeout values are centralized in `src/shared/constants.js` for easy tuning:

| Constant | Value | Purpose |
|----------|-------|---------|
| `TIMEOUTS.API_CALL` | 60000ms | Backend API call timeout |
| `TIMEOUTS.EXPORT_OPERATION` | 30000ms | Export to Wayground timeout |
| `TIMEOUTS.AUTO_SAVE` | 45000ms | Auto-save operation timeout |
| `TIMEOUTS.OAUTH_FLOW` | 120000ms | Google OAuth flow timeout |
| `TIMEOUTS.TAB_LOAD` | 10000ms | Tab loading timeout |
| `TIMEOUTS.UI_FEEDBACK` | 2000ms | UI feedback display duration (e.g., modal close) |
| `TIMEOUTS.SAFETY_NET` | 5000ms | Safety timeout for initialization |
| `TIMEOUTS.SIGN_IN_MONITOR` | 300000ms | Sign-in tab monitoring timeout (5 min) |
| `TIMEOUTS.IMPORT_POLL` | 5000ms | Presentation import poll interval |
| `TIMEOUTS.IMPORT_MAX_WAIT` | 180000ms | Presentation import max wait (3 min) |

**Usage:**
```javascript
import { TIMEOUTS } from '../shared/constants.js';
setTimeout(callback, TIMEOUTS.TAB_LOAD);
```

**Other key constants** (in `src/shared/constants.js`):
- `ACTIVITY_TYPES` — `ASSESSMENT`, `VIDEO`, `PASSAGE`, `FLASHCARD`, `PRESENTATION`
- `SUBJECTS` — 15 subjects (Mathematics, English, Science, etc.)
- `GRADE_LEVELS` — 6 levels (Elementary through Professional Development)
- `QUESTION_COUNTS` — `['Automatic', 2, 5, 10, 15, 20]`
- `DOK_LEVELS` — `['DOK 1', 'DOK 2', 'DOK 3', 'DOK 4']`
- `DOK_DESCRIPTIONS` — Detailed description for each DOK level (used in prompts)
- `FORMAT_CONFIG` — Icon URLs and display names per activity type (includes `presentation`)
- `PRESENTATION_INTENTS` — `[{ value: 'teach', label: 'Teach' }, { value: 'review', label: 'Review' }, { value: 'practice', label: 'Practice' }]`
- `PDF_ORIGINS` — `['*://*/*.pdf', '*://*/*.PDF']` (shared by popup permission request + background dynamic registration)
- `SELECTION_TTL_MS` — 60000ms (60s validity window for selected text)
- `CHATGPT_RESPONSE_TTL_MS` — 60000ms (60s validity window for ChatGPT responses)
- `GOOGLE_TOKEN_TTL_MS` — 1800000ms (30min cache TTL for Google tokens)
- `CHATGPT_EDUCATIONAL_KEYWORDS` — ~75 educational keywords/phrases (including phrasing variants)

---

### User Preferences (Smart Defaults)
The extension automatically sets subject/grade defaults based on user profile and remembers last-used preferences.

**Priority order for form defaults:**
1. **Saved preferences** (`chrome.storage.local`) - highest priority
2. **Profile-based defaults** (from user API `subject_tags`/`grades`)
3. **Hardcoded defaults** (Science / Middle School) - fallback

**How it works:**
- On popup open: `state.initializeFormDefaults()` loads preferences in priority order
- On generate click: Current subject/grade saved to storage for next session
- Profile mapping: First subject from `subject_tags` → extension subject; min grade from `grades` → grade bracket

**Grade bracket mapping:**
- Grades 1-5 → Elementary School
- Grades 6-8 → Middle School
- Grades 9-12 → High School
- Grade 13 → University
- Grade 14 → Professional Development
- Grade 15 → Vocational Training

**Validation:**
- `mapGradesToBracket()` filters out negative grades, NaN values, and non-numbers
- Returns `null` if no valid grades remain after filtering

**Files involved:**
- `src/shared/preference-utils.js`: Mapping functions (`mapProfileSubjectToExtension`, `mapGradesToBracket`)
- `src/popup/state.js`: `initializeFormDefaults()` method
- `src/popup/ui/renderer.js`: Saves preferences in `handleCreateClick()`

---

### Authentication check (`checkAuthentication()` in `src/background/auth.js`)
Authentication is handled by the background service worker. The popup sends a `checkAuthentication` message to background, which manages tab creation and script execution.

**Implementation details:**
- Background uses `getWaygroundTab({ needsLoad: true })` to find or create a Wayground tab
- Executes `fetch('/user?subscriptionData=true')` in tab context with credentials
- Returns user object with `id`, `firstName`, `lastName`, `email`, `occupation`
- Wrapped in try-catch for graceful error handling - returns `{ authenticated: false }` instead of throwing
- Ensures tab cleanup happens even on errors (finally block)
- Tab load includes 300ms delay after ready for JS initialization

**URL verification:**
- `getWaygroundTab()` (in `utils/wayground-tab.js`) validates existing tabs are still on Wayground domain
- Creates a new Wayground tab to `/admin` path if no valid tab exists
- Uses `isWaygroundUrl()` helper to validate URLs against configured domain (supports `www.` prefix)

**Error handling:**
- Script execution failures return unauthenticated state (allows user to sign in)
- Tab removal failures are caught silently (tab may already be closed)
- URL verification failures return unauthenticated state gracefully

### Popup UI delivery model (iframe overlay)
The extension does **not** use Chrome's standard popup mechanism. Instead:
- On extension icon click, background injects a fixed-position iframe overlay into the active tab
- The iframe loads `chrome.runtime.getURL('popup.html')` inside the page context
- Overlay is positioned top-right with `z-index: 2147483647` (max z-index)
- Popup communicates height via `postMessage({ type: 'wg-resize', height })` from ResizeObserver
- Background validates message origin before resizing
- Escape key closes the overlay
- Overlay iframe is **reloaded on re-open** (ensures fresh state)
- Close button at top-right corner of the overlay

### First-install onboarding (`welcome.html`)
- On `chrome.runtime.onInstalled` with `reason === 'install'`, background opens `welcome.html`
- Welcome page teaches users to pin the extension to the toolbar
- Marks `STORAGE_KEYS.ONBOARDING_COMPLETE` in storage to prevent re-showing
- "Got it!" button closes the tab via `window.close()`

### Sign-in tab monitoring (`monitorSignInTab()` in `src/background/index.js`)
After the user clicks "Sign in" from the unauthenticated popup:
- Background opens a Wayground sign-in tab and starts monitoring it
- Watches for URL changes indicating successful login (auth pages → non-auth page)
- On login detection: verifies authentication, closes sign-in tab, re-injects overlay on original tab
- 5-minute timeout (`TIMEOUTS.SIGN_IN_MONITOR`) to prevent indefinite monitoring
- `cleanupSignInMonitor()` cancels any active monitor

### Inter-context messaging contracts
#### One-shot messages: `chrome.runtime.sendMessage`
From popup → background:
- **`{ action: 'checkAuthentication' }`** / **`{ action: 'checkAuthenticationWithUserId' }`**
  - Background checks Wayground session by fetching user data in a Wayground tab context. Returns `{ authenticated, user }`.
- **`{ action: 'openSignInTab', originalTabId, path }`**
  - Opens a Wayground sign-in tab and starts monitoring for login completion. Auto-returns to extension overlay after login.
- **`{ action: 'saveToWayground', questions, questionType, quizTitle, videoInfo?, contentInfo?, subject, gradeLevel, activityType }`**
  - Background creates quiz and uploads questions WITHOUT publishing (saves as draft). Returns `{ success, quizUrl, quizId, versionId, pdfWarning? }`.
- **`{ action: 'exportToWayground', questions, questionType, quizTitle, videoInfo?, subject, gradeLevel }`**
  - Background creates quiz, uploads questions, AND publishes; may create an "Interactive Video" variant if `videoInfo` and timestamps exist.
- **`{ action: 'saveFlashcardsToWayground', flashcards, setTitle, subject, gradeLevel }`**
  - Background creates flashcard set WITHOUT publishing. Returns `{ success, quizUrl, quizId, versionId, warning?, savedCount, totalCount }`.
- **`{ action: 'exportFlashcardsToWayground', flashcards, setTitle, subject, gradeLevel }`**
  - Background creates flashcard set and publishes to Wayground.
- **`{ action: 'publishQuiz', quizId, versionId }`**
  - Background publishes an already-saved quiz by ID.
- **`{ action: 'importPresentation', presentationId, userId, subject, gradeLevel, generateQuestions, lessonType }`**
  - Imports a Google Slides presentation into Wayground. Orchestrates: get Google token → fetch slide page IDs → create presentation quiz → trigger import → poll until complete → update question drafts with slide images → return editor URL.
  - Returns `{ success, lessonUrl }` on success, `{ success: false, error }` on failure.
- **`{ action: 'openPopup' }`**
  - Injects the extension overlay iframe into the active tab.
  - Returns `{ success: true }` on success, `{ success: false, error }` on failure
- **`{ action: 'trackAnalytics', event, params? }`**
  - Tracks analytics events from content scripts/background-safe contexts. Returns `{ success: true }`.
- **`{ action: 'registerPdfContentScript' }`**
  - Registers PDF content script dynamically after optional PDF permission grant. Returns `{ success, error? }`.

**Google Workspace messages (popup ↔ background):**
- **`{ action: 'getGoogleAccessToken', userId }`**
  - Gets Google access token from Wayground's token endpoint. Returns `{ success, data, needsOAuth }`.
- **`{ action: 'validateGoogleToken', accessToken }`**
  - Validates a Google access token with Google's tokeninfo API. Returns `{ valid }`.
- **`{ action: 'getGoogleDocContent', accessToken, fileId, docType }`**
  - Fetches document content from Google Drive/Slides/Forms API. Returns `{ success, content, title }`.

**Google OAuth messages (popup ↔ background):**
- **`{ action: 'getGoogleAccessTokenWithOAuth', userId }`**
  - Gets token with OAuth fallback — tries primary fetch first, falls back to OAuth flow if needed.
- **`{ action: 'initiateGoogleOAuth', userId }`**
  - Starts the OAuth popup flow for Google authentication.

**Default handler for unknown actions:**
- If an unknown `action` is received, returns `{ error: 'Unknown action: ...' }` to prevent sender from hanging

#### Streaming: `chrome.runtime.connect({ name: 'questionStream' })`
Popup opens a port to background. Popup sends:

- **`{ action: 'createQuestionsStreaming', option, questionTypes, dokLevels, questionCount, gradeLevel, subject, videoInfo? | contentInfo?, customInstructions, activityType }`**

Background responds with port messages of these shapes:
- **`{ type: 'start', message }`** (informational; not always surfaced)
- **`{ type: 'question', question, index, quizTitle }`** for assessment/video/passage flows
- **`{ type: 'flashcard', flashcard, index, setTitle }`** for flashcard flow
- **`{ type: 'done', questions, questionType, dokLevels, quizTitle }`** for questions
- **`{ type: 'done', isFlashcard: true, flashcards, setTitle }`** for flashcards
- **`{ type: 'error', error }`**
- **`{ type: 'noContent', message }`** (used when extraction fails or content is insufficient)

---

### Content acquisition flows
#### YouTube (`src/content/youtube.js` + popup)
- Content script injects a **"Make it interactive"** button (dark purple, `#3B142A`) next to the video title with `wg-icon-bars.png` icon
- On button click: sends `openPopup` message to background, which injects the iframe overlay on the page
- **Button injection** uses robust fallback selectors via `findTitleContainer()`:
  1. `#above-the-fold #title h1` (primary path)
  2. `ytd-watch-metadata #title h1` (stable custom element)
  3. `#title h1` (if `#above-the-fold` changes)
  4. `h1` containing `yt-formatted-string[title]` (tied to actual title element)
  5. `ytd-watch-metadata h1` (most generic fallback)
- **Injection lock** (`isInjecting` flag) prevents duplicate buttons during async operations
- **SPA navigation handling**: MutationObserver on `document.body` detects URL changes, removes button, and reinitializes with 1s delay
- Fallback behavior: if `openPopup` fails, content script attempts to open `popup.html` in a new tab/window
- Popup detects YouTube watch pages via tab URL and extracts video info via `chrome.scripting.executeScript`:
  - `title`: Video title from page or document title
  - `videoId`: Extracted from URL params
  - `url`: Full YouTube URL
  - `duration`: Video length in seconds — primary: `<video>.duration` element, fallback: parse `.ytp-time-duration` text; validates duration is finite

#### Webpages via Readability (`src/popup/` + `Readability.js`)
- Popup injects `Readability.js` into the current page, clones the DOM, and runs:
  - `new Readability(documentClone).parse()`
- Uses `article.textContent` for prompt input (and `article.title`, `siteName`, etc. for metadata).

#### Selected text (popup via `chrome.scripting.executeScript`)
- Popup detects selected text on the current page via `chrome.scripting.executeScript`.
- Direct page selection requires 50+ words to be accepted in popup.
- Popup also supports storage fallback via `wgSelectedText`, `wgSelectedExcerpt`, `wgSelectedUrl`, `wgSelectedTimestamp` if recent selection data already exists.
- Selection data is valid for ~60 seconds.
- Minimum 10 words required for generation (validation happens in background).

#### Google Workspace (`src/background/google-integration.js` + `google-oauth.js`)
Supports Google Docs, Slides, Sheets, and Forms via content script (`src/content/google-workspace.js`).

**Content script behavior:**
- Detects Google Workspace URLs and injects Wayground button into the toolbar
- Extracts document ID from URL for API calls
- Communicates with background for token acquisition

**Button injection** uses robust fallback chains via `findInsertionPoint()`:
- **Docs/Slides**: Inserts after `#docs-presence-container` (most stable, doesn't rebuild on click). Fallbacks to `.docs-revisions-appbarbutton-container`, elements with `[id*="commentsbutton"]`, or `.onegoogle-material-minibar`
- **Forms (edit mode)**: Inserts before `[data-menu-action-id="freebird-extension-menu"]` (Extensions button). Fallbacks to `[data-action-id="publish"]`, `[aria-label*="Publish"]`, or `[role="toolbar"]`/`[role="banner"]`/`header`
- **Forms (responder)**: Inserts after `[role="heading"][aria-level="1"]`, fallback to `h1` or first section div

**Button styling:**
- Docs/Slides and Forms (edit): Dark purple pill button (`#3B142A`, hover `#4d1a38`) with "Create activity" text
- Forms responder mode and generic fallback: "Import to Wayground"
- Docs/Slides: 32px height, 14px padding; Forms: 36px height, 16px padding
- Forms responder: 32px height, centered with 12px margin-top

**Stability optimizations:**
- MutationObserver watches only the titlebar area (not entire `document.body`)
- Debouncing with `requestAnimationFrame` and `reinjectionScheduled` flag
- 800ms delay before re-injection to allow Google's DOM updates to complete
- `isInjecting` flag prevents duplicate injections during async operations
- DOM position verification via `getBoundingClientRect()` after injection to detect hidden buttons
- Retry injection with exponential backoff (up to 10 attempts, initial 1500ms then 1000ms)

**Token acquisition (primary flow via `google-integration.js`):**
- Background obtains a Google access token by calling Wayground's endpoint:
  - `POST ${getAuthServerUrl()}/auth/google/get-tokens`
- Token caching: cached for 30 minutes (`GOOGLE_TOKEN_TTL_MS`) in `chrome.storage.local`
- Validates via:
  - `GET https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=...`
- Returns `{ success, data, needsOAuth }` — if `needsOAuth: true`, popup triggers OAuth flow

**OAuth fallback flow (via `google-oauth.js`):**
- If primary token fetch fails or returns `needsOAuth`, initiates OAuth popup flow
- Opens OAuth tab at `${getOAuthUrl()}` (config-driven URL)
- Watches for two postMessage formats: `google_drive_auth_response` or `{ success, message: 'ok', data: { tokens } }`
- Injects `__wgOAuthListenerActive` flag to prevent duplicate listeners in OAuth tab
- Re-injects listener when tab navigates back to OAuth domain
- 120-second timeout (`TIMEOUTS.OAUTH_FLOW`)
- `getGoogleAccessTokenWithOAuth()` orchestrates: try token → validate → OAuth if needed → retry token

**Content download functions** (in `google-integration.js`):
- `getGoogleContent(accessToken, fileId, docType)` — Router that dispatches to type-specific function:
  - `getGoogleDocContent()` — Google Docs via Drive API export as text/plain
  - `getGoogleSlidesContent()` — Google Slides via Slides API (`/slides/v1/presentations/{id}`), extracts text from shapes and tables
  - `getGoogleFormsContent()` — Google Forms via Forms API (`/forms/v1/forms/{id}`), extracts title, description, questions, options, scales
- `extractGoogleFileId(url)` — Extracts file ID from Google Workspace URL
- `getGoogleDocType(url)` — Returns `'document'`, `'presentation'`, `'form'`, or `'unknown'`
- `getGoogleSlidesPageIds(accessToken, presentationId)` — Fetches presentation metadata from Slides API, returns `{ success, title, pageIds }` where `pageIds` is an array of slide `objectId`s

#### Google Forms auto-import (`src/popup/ui/renderer.js`)
- When a Google Form is detected, the popup skips activity selection and auto-imports
- `renderGoogleFormImport()` orchestrates: get token → validate → fetch form content → stream generation
- Uses `sourceContext: 'googleForm'` and a dedicated `buildFormsImportPrompt()` that preserves original form questions
- Supports OAuth fallback for token acquisition
- Back button is hidden during Google Form import (`isGoogleFormImport` flag)

#### ChatGPT responses (`src/content/chatgpt.js`)
- Content script runs on `chat.openai.com` and `chatgpt.com`.
- Detects assistant messages with educational content using keyword matching and pattern detection.
- When educational content is detected, injects a Wayground button into ChatGPT's action bar (next to copy, thumbs up/down).
- On click, stores the response text in `chrome.storage.local` and opens the popup.
- Popup reads the stored ChatGPT response (valid for ~60s) and can generate questions/flashcards from it.
- Uses MutationObserver to handle streaming responses and SPA navigation.
- **Important**: ChatGPT responses are stored as `selectedTextData` with `source: 'chatgpt'` property. When determining `sourceContext` for prompts (`src/popup/ui/renderer.js`), the code must check `selectedTextData?.source === 'chatgpt'` first before treating it as regular selected text, otherwise the LLM prompt will incorrectly describe the content source.

**Educational content detection criteria** (defined in `CHATGPT_EDUCATIONAL_KEYWORDS` in `constants.js`):
- **Assessment keywords**: quiz, assessment, exit ticket, warm up, bell ringer, do now, pre-test, post-test
- **Question format keywords**: multiple choice, fill in the blank, true or false, short answer, open ended, matching
- **Educational activity keywords**: formative assessment, summative assessment, check for understanding, comprehension check, review questions, practice problems, test questions, exam questions
- **Lesson planning keywords**: lesson plan, learning objective, study guide, vocabulary list, key terms, glossary
- **Reading keywords**: reading passage, reading comprehension, text passage, excerpt
- **Study material keywords**: flashcard, flash card, study material, review sheet, cheat sheet
- **Discussion/writing keywords**: discussion question, writing prompt, essay prompt, journal prompt
- **Worksheet keywords**: worksheet, activity, exercise, practice, homework, assignment, classwork
- **Teaching material keywords**: rubric, grading criteria, answer key, solutions
- **Grade level indicators**: grade level, elementary, middle school, high school, k-12
- **Subject indicators**: for students, for my class, for my students, teach, teaching, curriculum, standard
- **Pattern matching**: Numbered question patterns like "1. What is...?" or "Question 1:" / "Q1:"
- **Keyword list size**: current list is ~75 entries/variants

#### PDF documents (`src/content/pdf.js` + popup)
- PDF support uses optional permissions + dynamic registration:
  - Popup requests `PDF_ORIGINS` via `chrome.permissions.request`
  - Background registers/unregisters `wg-pdf-content` using `chrome.scripting.registerContentScripts` / `unregisterContentScripts`
  - `syncPdfContentScript()` runs on install/update and on permission add/remove
- Once registered, content script runs on pages matching `*://*/*.pdf` and `*://*/*.PDF`
- Detects PDF pages via `<embed type="application/pdf">` element or `.pdf` URL extension
- Injects a fixed-position "Create activity" pill button (beige `#F3EFDA`, top-right corner)
- Detects Kami extension (`.kami-open-root`) and adjusts button position to avoid overlap
- On click: sends `openPopup` message to background to inject the iframe overlay
- Uses `isInjecting` flag and `retryTimeoutId` for cleanup (same patterns as other content scripts)
- Popup detects PDF pages via `getPageType()` which checks URL pathname for `.pdf` extension
- **No content extraction**: Unlike webpages, no Readability extraction runs. Instead, the PDF URL is sent to the backend via the `files` array in the API payload
- `contentInfo` for PDFs: `{ title, content: null, pdfUrl: currentTab.url, url, siteName: 'PDF Document' }`
- `sourceContext: 'pdf'` is set for prompt generation
- Script injection (`getSelectedTextData`) is skipped for PDF pages (same as Google Workspace)

---

### Generation (AI) architecture
All LLM calls are performed in `src/background/generation/` via the **Wayground backend proxy**:
- Endpoint: `${getBackendUrl()}/extension/generate` (config-driven)
- Authentication: Uses Wayground session cookies + CSRF token (no API key needed)
- Executed in authenticated tab context via `chrome.scripting.executeScript`
- **Non-streaming**: Full response received from backend, then questions/flashcards emitted one-by-one with 50ms delay for UI feedback

**Content validation (in `streaming.js`):**
- Minimum 10 words required to generate questions or flashcards
- **Exception**: PDF content skips word count validation (content extraction happens server-side via `files` array)
- If content is too short, returns clear error: "Not enough text to generate questions/flashcards. Please select more content (at least a few sentences)."
- Content is sent to the LLM in full (no truncation)

**Module structure:**
- `src/background/generation/prompts.js`: All prompt templates — `buildVideoPrompt()`, `buildContentPrompt()`, `buildPassagePrompt()`, `buildFlashcardsPrompt()`, `buildVideoFlashcardsPrompt()`, `buildFormsImportPrompt()`, `buildPdfPrompt()`, `buildPdfFlashcardsPrompt()`
- `src/background/generation/streaming.js`: Backend proxy API calls and response handling
- `src/background/generation/parser.js`: JSON parsing with error recovery (4 strategies for questions, regex extraction for flashcards)

**Key generation functions** (in `streaming.js`):
- `callBackendProxy(prompt, apiOptions)` - Core function that executes API call in authenticated tab context. `apiOptions` supports `{ files, maxTokens }` for PDF file processing.
- `generateQuestionsStreaming(...)` (video-based)
- `generateQuestionsFromContentStreaming(...)` (content-based — routes to passage/content/forms prompts)
- `generateFlashcardsStreaming(...)` (flashcard sets — detects YouTube vs content)
- `streamAPICall(port, prompt, ...)` (shared response handler for questions - emits one-by-one after full response)
- `streamFlashcardsAPICall(port, prompt, ...)` (shared response handler for flashcards)

**Request timeout:**
- Backend proxy calls use a 60-second timeout (`API_TIMEOUT_MS` in `streaming.js`)
- Uses `AbortController` to abort fetch on timeout
- Returns specific error codes: `REQUEST_TIMEOUT` (isTimeout), `NETWORK_ERROR` (isNetworkError)
- Translates to user-friendly messages: "Generation timed out..." or "Network error..."

**Content size validation:**
- Backend enforces 50,000 character limit on prompts
- If content exceeds limit, API returns `{ code: 'too_big' }` validation error
- `callBackendProxy()` detects this error code and throws user-friendly message: "The content is too long to process. Please try with a shorter selection, a shorter video, or a smaller document."

**Source context** (`sourceContext` parameter):
- Passed to prompt generation functions to inform the LLM about the content source
- Values: `'youtube'`, `'webpage'`, `'selectedText'`, `'chatgpt'`, `'googleWorkspace'`, `'googleForm'`, `'pdf'`
- Determined in `src/popup/ui/renderer.js` based on `selectedTextData?.source`, `pageType`, and content extraction method
- Critical: ChatGPT responses stored as `selectedTextData` with `source: 'chatgpt'` must be checked first to avoid misclassifying as regular selected text
- `'googleForm'` triggers a dedicated `buildFormsImportPrompt()` that imports/preserves original form questions rather than generating new ones
- `'pdf'` triggers `buildPdfPrompt()` or `buildPdfFlashcardsPrompt()` — content is sent via `files` array (not inline), with `maxTokens: 20000`

**YouTube timestamp constraints:**
- For YouTube videos, the prompt includes video duration (e.g., "Video Duration: 11:17")
- Explicit instruction: "All timestamps MUST be within the video duration (0:00 to 11:17)"
- Prevents AI from generating timestamps beyond the video length
- Duration passed from `videoInfo.duration` (extracted from YouTube page) to `buildVideoPrompt()`
- Helper function `formatDuration()` converts seconds to `MM:SS` or `HH:MM:SS` format

**Parsing:**
- `parseFlashcardsResponse(...)` and `parseQuestionsResponse(...)` handle response parsing
- Response is parsed after full receipt from backend proxy
- **Flashcard parser throws on failure**: If parsing fails, throws an error instead of silently returning empty array (allows UI to show appropriate error message)

**Silent retry on parse failure:**
- If JSON parsing fails, the system silently retries once (`MAX_SILENT_RETRIES = 1`)
- No "retrying..." message shown to user — transparent recovery
- If retry also fails, error is shown to user
- **Iterative retry pattern**: Uses `while` loop instead of recursion to prevent stack overflow
- Implemented in `streamAPICall` and `streamFlashcardsAPICall` in `streaming.js`

```javascript
// Iterative retry pattern (prevents stack overflow)
let retryCount = 0;
while (retryCount <= MAX_SILENT_RETRIES) {
  try {
    const result = await callBackendProxy(prompt);
    // ... process result
    return; // Success - exit loop
  } catch (error) {
    if (retryCount < MAX_SILENT_RETRIES) {
      retryCount++;
      continue; // Silent retry
    }
    // Max retries reached - show error
    port.postMessage({ type: 'error', error: error.message });
    return;
  }
}
```

**NoContent handling:**
- LLM prompts explicitly instruct the model to return `{"noContent": true, "message": "..."}` for low-quality or non-educational content.
- Parsers detect `noContent` responses and send a `{ type: 'noContent', message }` port message to the popup.
- This prevents UI crashes when the LLM determines content is insufficient for question/flashcard generation.
- Both `streamAPICall` and `streamFlashcardsAPICall` validate that `questions`/`flashcards` arrays exist before sending `done` messages.

---

### Export to Wayground (server-side via authenticated browser tab)
Exports run inside a Wayground tab context using `chrome.scripting.executeScript` so that:
- requests include `credentials: 'include'`
- CSRF token can be read from `document.cookie` (`x-csrf-token=...`)

**Export modules** (in `src/background/exports/`):
- `quiz.js`: Standard quiz export (`saveToWayground` + `exportToWayground`)
- `video.js`: Interactive video export (`saveAsInteractiveVideo` + `exportAsInteractiveVideo`)
- `passage.js`: Passage-based quiz export (`savePassageToWayground` + `exportPassageToWayground`)
- `flashcards.js`: Flashcard set export (`saveFlashcardsToWayground` + `exportFlashcardsToWayground`)
- `presentation.js`: Google Slides → Wayground presentation import (`importPresentationFromSlides`)
- `helpers.js`: Shared utilities (grade mapping, object ID generation, version ID extraction, `publishQuizById`, `createWaygroundQuiz`, etc.)

**Save vs Export pattern:**
Each export module has two functions:
- `save*()` - Creates quiz and uploads questions WITHOUT publishing. Returns `{ success, quizUrl, quizId, versionId }` (+ optional `pdfWarning` for passage, `warning`/`savedCount`/`totalCount` for flashcards)
- `export*()` - Creates quiz, uploads questions, AND publishes

**Input validation:**
- `validateQuestions(questions)` in `quiz.js` - Validates array exists, is non-empty, and each question has non-empty `question` text
- `validateFlashcards(flashcards)` in `flashcards.js` - Validates array exists, is non-empty, and each card has non-empty `front` and `back` text
- Validation runs at the start of all save/export functions, throwing clear error messages for specific failures

**Version ID handling** (`helpers.js`):
- Version ID is extracted from API response (`quizData.data.quiz.versions[0]._id`)
- Falls back to `draft._id` if available
- No longer uses hex derivation (which could overflow on `f` → `10`)

**Publish by ID** (`publishQuizById()` in `helpers.js`):
- Publishes an already-saved quiz given `quizId` and `versionId`
- Used by "View on Wayground" button after auto-save

#### Quiz save/export (`exports/quiz.js`)
High-level steps (all URLs use `getWaygroundBase()` — config-driven):
- **Create quiz**:
  - `POST ${base}/_quizserver/main/v3/quiz`
  - Body includes: `name`, `subjects`, `grade`, `type: 'quiz'`
- **Upload questions**:
  - `POST ${base}/_quizserver/main/v3/quiz/{quizId}/version/{versionId}/questions`
- **Publish** (only for `exportToWayground`, skipped for `saveToWayground`):
  - `POST ${base}/_quizserver/main/v2/quiz/{quizId}/version/{versionId}/publish`
- Returns `{ success, quizUrl, quizId, versionId }`
- Export timeout: `TIMEOUTS.EXPORT_OPERATION` (30s) with AbortController

#### Question types and Wayground format
Three question types are supported, each with different Wayground `type` values:
- **MCQ** (`type: "mcq"` in AI response → `type: "MCQ"` in Wayground)
  - 4 options, `correct_answer` matches one option
  - `answer` field is the index of correct option
- **Fill in Blank** (`type: "fib"` → `type: "BLANK"`)
  - Question text contains `____` where answer goes
  - Answer is 1-2 words max
  - Single option containing the answer text
  - Special settings: `questionDisplayVariant: 'box'`, `answerLength`, `ignoreAccentMarksForEvaluation`
  - **Validation rule:** `fib` must include a non-empty `correct_answer`; otherwise export normalization downgrades it to `open` to avoid full-batch save failure
- **Open Ended** (`type: "open"` → `type: "OPEN"`)
  - No options, no correct answer
  - `hasCorrectAnswer: false`

Transform/normalization functions in `src/background/exports/helpers.js` and `src/background/exports/question-normalizer.js` handle conversion to Wayground format.

#### Interactive video export (`exports/video.js`)
Used when:
- `videoInfo` exists and at least one question includes a `timestamp`.
This builds a video-style quiz payload and publishes similarly.

**Video duration handling:**
- Duration is calculated with fallback chain: `videoInfo.duration` → max question timestamp + 60s → 600s default
- Ensures interactive video timeline matches actual video length
- Duration extracted from YouTube page's video element for accuracy

#### Passage export with PDF attachment (`exports/passage.js`)
For Google Workspace files (Slides, Docs) and direct PDF URLs, the passage export automatically uploads the content as a PDF instead of embedding the URL:

**Supported file types for PDF export:**
| File Type | docType | PDF Export |
|-----------|---------|------------|
| Google Slides | `presentation` | Yes (via Drive API export) |
| Google Docs | `document` | Yes (via Drive API export) |
| PDF URLs | N/A (`pdfUrl` set) | Yes (via direct URL download) |
| Google Forms | `form` | No (uses URL embed) |
| Webpages | N/A | No (uses URL embed) |

**PDF upload flow** (via `src/background/utils/pdf-upload.js`):

Two upload paths exist:
- **Google Workspace** (`uploadGoogleFilePdf`): Download from Google Drive API → upload to S3
  1. Download file as PDF from Google Drive API: `GET /drive/v3/files/{fileId}/export?mimeType=application/pdf`
  2. Get signed upload URL from Quizizz media server: `POST https://media.quizizz.com/_mdserver/main/getUploadURL`
  3. Upload PDF to S3 via signed URL (PUT request)
- **Direct PDF URL** (`uploadPdfFromUrl`): Download in service worker → transfer to Wayground tab → upload to S3
  1. Download PDF via `fetch()` in service worker context (after optional PDF origin permissions are granted)
  2. Convert ArrayBuffer to base64 for serialization across `chrome.scripting.executeScript` boundary
  3. In Wayground tab: decode base64 → get signed URL from media server → upload to S3

Both create passage with `type: "pdf"` media attachment instead of `type: "embed"`.

**Why the split-context pattern for direct PDF URLs:**
- PDFs from third-party domains (e.g., `thebiologist.rsb.org.uk`) don't send CORS headers, so `fetch()` from a Wayground tab context fails
- The service worker gets cross-origin access from optional PDF origin permissions, so it downloads the PDF
- `ArrayBuffer` is NOT serializable through `chrome.scripting.executeScript` args, so the PDF data is base64-encoded for transfer
- The Wayground tab context is needed for the media server upload (requires session cookies + CSRF token)
- Base64 encoding uses chunked `String.fromCharCode` (8192-byte chunks) to avoid call stack overflow on large files

**Key helper functions in `passage.js`:**
- `isGoogleWorkspaceFile(contentInfo)` - Detects Slides (`presentation`) or Docs (`document`)
- `getGoogleFileTypeName(contentInfo)` - Returns human-readable name for logging
- `uploadGoogleFileAsPdf(contentInfo, tabId)` - Orchestrates Google Workspace PDF upload
- `buildPassageParentQuestion(parentId, contentInfo, tabId)` - Builds parent question with PDF or URL embed (checks Google Workspace first, then `pdfUrl`, then falls back to URL embed)

**Key functions in `pdf-upload.js`:**
- `uploadGoogleFilePdf(accessToken, fileId, tabId)` - Google Drive → S3 upload (runs in Wayground tab context)
- `uploadPdfFromUrl(pdfUrl, tabId)` - Direct URL → S3 upload (download in service worker, upload in Wayground tab context)

**File size limit**: Maximum 50 MB for PDF files. Larger files automatically fall back to URL embed.

**Fallback behavior**: If PDF upload fails (size limit exceeded, network error, etc.), automatically falls back to URL embed with a user-visible warning message.

#### Flashcards export (`exports/flashcards.js`)
Creates a Wayground resource with `type: 'flashcard'` and uploads card content.

**Batch upload:**
- Flashcards are uploaded in batches of 5 cards per request
- Tracks batch errors and successful count separately
- Returns `{ success, quizUrl, quizId, versionId, warning?, savedCount, totalCount }`
- If some batches fail: includes `warning` message with count of failed flashcards

#### Presentation import (`exports/presentation.js`)
Imports Google Slides as a Wayground presentation. Unlike other exports, this is a **multi-step import** (not AI generation):

1. **Get Google access token** via `getGoogleAccessTokenWithOAuth(userId)`
2. **Fetch slide page IDs** via `getGoogleSlidesPageIds(accessToken, presentationId)`
3. **Create empty presentation quiz** via `createWaygroundQuiz()` with `type: 'presentation'`
4. **Trigger Google Slides import**: `POST /v2/lesson/${quizId}/import/GOOGLE_SLIDES` with `presentationId`, `googleOAuthToken`, `selectedPages`
5. **Poll import status**: `GET /v2/lesson/${quizId}/import` every 5s (`TIMEOUTS.IMPORT_POLL`) until `importStatus === 'COMPLETE'` or 3min timeout (`TIMEOUTS.IMPORT_MAX_WAIT`)
6. **Build question drafts**: Map `pageBackgroundMapping` (image URLs) into `SLIDEV2` type question drafts
7. **Update question drafts**: `PUT /v2/version/${versionId}/question-drafts`
8. **Return editor URL**: `/presentation/${quizId}/edit?review-ai-q-gen=true&generate-questions=true&source=unified-byoc&lessonType=${lessonType}` (conditional params based on `generateQuestions` toggle)

**Key functions:**
- `importPresentationFromSlides(config)` — Main orchestrator
- `buildSingleQuestionDraft(pageId, imageUrl, index)` — Creates `SLIDEV2` question draft with slide image as background `MEDIA` element

Grade mapping:
- `gradeToWaygroundFormat(gradeLevel)` maps UI grade labels to Wayground's grade array (e.g. `['6','8']` for Middle School).

**Full grade mapping table:**

| UI Label | Wayground Format |
|----------|-----------------|
| Elementary School | `['1', '5']` |
| Middle School | `['6', '8']` |
| High School | `['9', '12']` |
| University | `['13']` |
| Professional Development | `['14']` |
| Vocational Training | `['15']` |
| Default | `['6', '8']` |

---

### Popup UI architecture (`popup.html` + `src/popup/`)
The popup UI is a single-page app rendered by writing `innerHTML` for each state and attaching listeners.

**Module structure:**
- `src/popup/index.js`: Entry point, initialization
- `src/popup/state.js`: Centralized state management (`AppState` class)
- `src/popup/streaming.js`: Streaming port handlers and UI updates
- `src/popup/feedback.js`: In-app feedback form (Google Forms integration)
- `src/popup/ui/renderer.js`: Main UI rendering — `renderActivitySelection()`, `renderGenerationForm()`, `renderPresentationForm()`, `renderStreamingUI()`, `renderError()`, `renderNoContent()`, `renderSignIn()`, `renderGoogleFormImport()`
- `src/popup/ui/form-builder.js`: Reusable form components (selects, pills, format header, NaN-safe parsing). `attachPillListeners()` returns a cleanup function to prevent listener accumulation.
- `src/popup/ui/templates.js`: HTML templates for various states

#### Primary UI states
- **Unauthenticated**: sign-in wall (header hidden)
- **Activity type selection**: choose “Assessment”, “Flashcards”, etc. (varies by context)
- **Input/config form** (for Assessment/Video/Passage/Flashcards):
  - Format header with icon + back button (no horizontal tabs)
  - Subject + grade
  - Question count
  - Question types (MCQ / Fill in blank / Open ended — stored as `questionTypes` array with values `'mcq'`, `'fib'`, `'open'`)
  - DOK selection (multi-select: DOK 1-4)
  - Custom instructions
- **Presentation form** (for Google Slides import -- `renderPresentationForm()`):
  - Presentation-specific header UI (no back button)
  - "Auto-generate questions" toggle (default ON) in bordered card
  - Intent pills inside the toggle card: Teach, Review, Practice (single-select, default: Teach)
  - Pills collapse when toggle is OFF
  - "Import slides" CTA button in sticky footer
  - On success: auto-opens Wayground editor tab + shows success screen with back (icon-only) and "View on Wayground" (primary) buttons matching `questions-cta-row` pattern
- **Streaming loader**:
  - Lottie animation + rotating status words while generation runs
  - Header with skeleton title appears when first question/flashcard arrives
  - Questions stream in using flashcard-style design from the start
- **Output screens**:
  - **Assessment output**: header (title + count) + flashcard-style question cards (front=question, back=options+correct)
  - **Flashcard output**: header (title + count) + large flip-card viewer with navigation
  - Both use `.format-header-row` pattern with back button, icon, title, and item count

#### Centralized state management (`src/popup/state.js`)
The `AppState` class manages all popup state in one place:
- `state.user`: Current Wayground user info
- `state.currentTab`: Active browser tab
- `state.pageType`: Detected page type (`youtube`, `webpage`, `selection`, `google-workspace`, `google-form`, `chatgpt`, `pdf`)
- `state.streamingState`: Streaming session data (expectedCount, dokLevels, questions/flashcards, etc.)
- `state.generatedContent`: Generated content (questions, flashcards, quiz/set titles, metadata)
- `state.formState`: Form state (subject, gradeLevel, questionCount, questionTypes, dokLevels, customInstructions)
- `state.savedQuiz`: Auto-saved quiz info `{ quizId, versionId }` (set after generation completes)

State is accessed via the singleton `state` export and updated via setter methods.

**Auto-save on generation complete:**
- When generation finishes, `autoSaveQuestions()` or `autoSaveFlashcards()` is called
- Quiz is saved to Wayground as a draft (no publish)
- `state.setSavedQuiz(quizId, versionId)` stores the IDs for later use by View/Edit buttons

#### Feedback system (`src/popup/feedback.js`)
In-app feedback form accessible from the three-dot menu in the popup header.
- **Integration**: Submits to Google Forms (no backend required)
- **Rating**: 5-level emoji scale
- **Fields**: Email (optional), rating, feedback text
- **Form submission**: Direct POST to Google Forms endpoint
- Located in popup three-dot menu for easy access without disrupting workflow.

---

### Design system (CSS) — `popup.html`
Shadcn-inspired token system with plain CSS. All styles defined in `popup.html`.

**Key patterns:**
- Colors: `hsl(var(--token))` syntax (e.g., `--primary`, `--muted`, `--destructive`)
- Layout: `.card` → `.card-content-scrollable` → `.sticky-footer` (use `min-height: 0` for scroll)
- Buttons: `.btn` + `.btn-primary` / `.btn-outline` / `.btn-ghost` / `.btn-sm` / `.btn-icon-only`
- Headers: `.format-header-row` with `.format-header`, `.format-icon`, `.format-title`
- Cards: `.question-flashcard` (toggle `.revealed`), `.flashcard-flip-container`
- Loader: `.calm-loader` with Lottie (`wg-loader-pink.json`), destroy on first content
- Icon-only buttons: `.btn-icon-only` - 40x40px square buttons with centered icon

**Output footer layout** (`.questions-cta-row`):
- Copy button: `.btn-outline.btn-icon-only` (copy icon, shows check on success)
- Edit button: `.btn-outline.btn-icon-only` (pencil icon)
- View button: `.btn-primary` (eye icon + "View on Wayground" text)
- Status text: `.cta-status-text` (small green text: "Saved to your library!")

**Output icons** (from `FORMAT_CONFIG` in `constants.js`):
- Assessment: `https://cf.quizizz.com/image/Assessment.png`
- Flashcards: `https://cf.quizizz.com/image/Flashcard.png`
- Passage: `https://cf.quizizz.com/image/Passage.png`
- Video: `https://cf.quizizz.com/image/Video.png`
- Presentation: `https://cf.quizizz.com/image/Presentation.png`

**Key CSS animations:**
- `@keyframes wordRotate` — Rotating loader status text ("Reading...", "Exploring...", etc.)
- `@keyframes slideIn` — Question card stream-in animation
- `@keyframes pulse-border` — Brand highlight pulse for onboarding

**Status display:**
- `.cta-status-text` — Auto-save status (green check + "Saved to your library!")
- `.cta-status-text.has-warning` — Warning style for PDF fallback messages

---

### How to add a new activity type (pattern)
To add a new generator/output type end-to-end:
- **Popup** (`src/popup/`):
  - Add UI affordance in activity selection in `ui/renderer.js`.
  - Update `ui/templates.js` if new templates needed.
  - Ensure `activityType` value is passed to the port message `createQuestionsStreaming`.
  - Add/adjust output rendering + export/copy behavior in `streaming.js`.
- **Background** (`src/background/`):
  - In `index.js` port handler, route new `activityType` to generation function.
  - Add prompt template in `generation/prompts.js`.
  - Add streaming handler in `generation/streaming.js`.
  - If export is needed, add new export module in `exports/` and wire into `index.js`.
- **CSS**:
  - Prefer reusing primitives: `.format-header`, `.card-content-scrollable`, `.sticky-footer`, `.btn` variants, `.badge`.

---

### Debug Logging (`src/shared/debug.js`)
The extension uses a centralized debug utility to control log verbosity:

```javascript
import { debugLog, errorLog, warnLog } from '../shared/debug.js';

debugLog('Some debug info');  // Only logs when DEBUG=true
errorLog('An error occurred'); // Always logs (console.error)
warnLog('A warning');          // Always logs (console.warn)
```

**Configuration:**
- `DEBUG` flag in `src/shared/debug.js` controls debug output (also exported for consumer checks)
- Set `DEBUG = true` for development, `false` for production
- `errorLog()` and `warnLog()` always output regardless of DEBUG flag
- All logs are prefixed with `[WG Extension]`

**Files using debug utility:**
- `src/background/index.js`
- `src/background/auth.js`
- `src/background/generation/streaming.js`
- `src/background/generation/parser.js`
- `src/background/google-integration.js`
- `src/background/google-oauth.js`
- `src/background/exports/quiz.js`
- `src/background/exports/video.js`
- `src/background/exports/flashcards.js`
- `src/background/exports/passage.js`
- `src/background/exports/presentation.js`
- `src/background/utils/wayground-tab.js`
- `src/background/utils/pdf-upload.js`
- `src/popup/index.js`
- `src/popup/streaming.js`
- `src/popup/feedback.js`
- `src/popup/state.js`
- `src/popup/ui/renderer.js`
- `src/content/youtube.js`
- `src/content/google-workspace.js`
- `src/content/chatgpt.js`
- `src/shared/analytics.js`

### Debugging tips
- **Console logs**:
  - Popup logs appear in the page's devtools since the popup runs inside an iframe overlay on the active tab. Right-click the overlay → Inspect to see popup console.
  - Background logs appear in service worker logs (chrome://extensions → "Service worker").
  - Content script logs appear in the page's devtools console.
  - All modules use `[WG Extension]` prefix for easy filtering.
  - Enable verbose logging by setting `DEBUG = true` in `src/shared/debug.js`.
- **Auth issues**:
  - Many operations depend on an authenticated Wayground session in a Wayground tab.
  - CSRF is taken from `document.cookie` (`x-csrf-token`).
  - Check `src/background/auth.js` for authentication logic.
- **Streaming issues**:
  - If parsing fails mid-stream, you'll often see `error` port messages or no `done`.
  - Check `src/background/generation/streaming.js` for streaming logic.
  - Check `src/background/generation/parser.js` for JSON parsing with error recovery.
- **Extraction issues**:
  - Readability extraction requires injecting `Readability.js` first; confirm injection succeeds.
- **Source maps**:
  - Webpack generates `.map` files in `/dist/` for easier debugging of bundled code.

---

### Troubleshooting Quick Reference

| Problem | Likely Cause | Solution |
|---------|--------------|----------|
| "Sign in" screen shows even when logged in | Wayground tab navigated away or no session | Open wayground.com in another tab, sign in, retry |
| "Generation timed out" error | Backend took >60 seconds | Try with less content or retry later |
| "Connection was lost" error | Background service worker restarted | Click "Try Again" to retry generation |
| "You appear to be offline" | No internet connection | Check network and retry |
| "No active tab found" error | No active browser tab (edge case) | Open a webpage and click extension again |
| "Invalid video information" error | Video info not extracted properly | Refresh YouTube page and try again |
| Auth check hangs/times out | Tab not fully loaded or navigated to different domain | Check `isWaygroundTab()` validation in `index.js` |
| Export fails silently | Missing CSRF token or expired session | Ensure Wayground tab has valid session; check `x-csrf-token` cookie |
| Streaming shows no questions | LLM returned `noContent` or parsing failed | Check background console for `noContent` message or JSON parse errors |
| "Not enough text" error | Content < 10 words | Select more content (minimum ~2-3 sentences) |
| "Content is too long" error | Content > 50,000 characters | Select shorter content, use a shorter video, or choose a smaller document |
| ChatGPT button not appearing | Content not detected as educational | Check `CHATGPT_EDUCATIONAL_KEYWORDS` in constants.js |
| Google Docs shows auth error | Google token expired or user not connected | User needs Google account linked in Wayground settings |
| Google OAuth popup doesn't complete | OAuth flow interrupted or blocked | Check popup blockers; verify OAuth callback handling in `google-oauth.js` |
| Questions have wrong source context | ChatGPT source not checked before selectedText | Ensure `selectedTextData?.source === 'chatgpt'` is checked first in renderer.js |
| Popup UI overflows/scrolls weird | Missing `min-height: 0` on flex container | Add to `.card-content-scrollable` parent |
| "Extension context invalidated" error | Extension updated/reloaded while popup open | Close and reopen popup; this is a Chrome limitation |
| Flashcards missing after export | Some batches failed during upload | Check console for "batch(es) failed" message; retry export |
| Extension overlay not appearing | Active tab may block iframe injection | Check if page has restrictive CSP; try on a different page |
| Overlay appears but popup is blank | Popup failed to initialize | Check popup console for errors; try reloading the page |
| Sign-in monitoring doesn't return | User navigated away or timeout | Monitor has 5-min timeout; user can re-click extension icon |
| PDF too large warning | Google Slides/Docs or PDF URL > 50 MB | Extension falls back to URL embed automatically; warning shown to user |
| PDF button not appearing | Page not detected as PDF | Check if URL ends in `.pdf` or page has `<embed type="application/pdf">` |

---

### Known UX/implementation conventions
- **Single-file UI**: Most UI views are template strings assigned to `contentEl.innerHTML`.
- **Event binding**: Always re-bind listeners after `innerHTML` writes.
- **Flex + scrolling**: Use `min-height: 0` and `.card-content-scrollable` to avoid overflow bugs.
- **Consistency**: Output headers should always use the `.format-header` block (Assessment/Flashcard icons).
- **Module organization**: Keep related functionality together (e.g., all export logic in `exports/`).
- **Constants**: Use `src/shared/constants.js` for shared values to avoid magic strings.
- **Auto-save on generation**: When generation completes, quiz is automatically saved to Wayground as draft (no publish). User sees "Saved to your library!" status message.
- **Output footer buttons** (in order): Copy (icon-only), Edit (icon-only), View on Wayground (primary with eye icon).
- **View on Wayground**: Publishes the already-saved quiz and opens `/admin/quiz/{quiz-id}`.
- **Edit**: Just opens `/admin/quiz/{quiz-id}/edit` (no API call needed, quiz already saved).
- **Copy feedback**: Copy buttons show a tick icon for 1.5 seconds, then revert to copy icon. Icon-only buttons, no text.
- **URL extraction with validation**: Quiz IDs are extracted using `extractQuizIdFromUrl()` which validates MongoDB ObjectId format (24 hex chars) and falls back to opening URL directly if extraction fails.
- **Loader animation**: Uses Lottie animation (`wg-loader-pink.json`) with canvas renderer. Destroy animation immediately when content starts streaming.
- **Dynamic sizing**: YouTube iframe modal can resize via `postMessage({ type: 'wg-resize', height })` from popup.
- **Error handling**: User-friendly error messages for common failures (offline, timeout, auth expired, rate limit, server error). Offline detection runs before generation starts.
- **Port disconnect recovery**: If the streaming port disconnects mid-generation, show error UI with retry option instead of stuck loading state. Uses `generationComplete` flag to distinguish normal completion from mid-generation disconnects.
- **Pill listener cleanup**: `attachPillListeners()` returns a cleanup function stored in `pillCleanupFn`; called before navigation to prevent listener accumulation.
- **Auto-save response handling**: Save responses can include `pdfWarning` (for assessment/passage) or `warning` (for flashcard batch failures). Status UI shows warnings in `.has-warning` style.
- **Google Forms auto-import**: Google Forms skip activity selection entirely; background button is hidden during import.
- **Iframe overlay model**: Extension uses injected iframe overlay (not standard Chrome popup). Background handles injection, Escape key closes, iframe reloads on re-open for fresh state.
- **No horizontal activity tabs**: The generation form uses a format header (icon + title) with a back button instead of horizontal tabs. Users pick the activity type on the selection screen, not via tabs within the form.
- **Google Slides presentation import**: On Google Slides, shows a dedicated Presentation card (suggested/featured) in activity selection. The presentation form has its own toggle + intent pills UI and triggers a multi-step background import (not AI streaming). Auto-opens the Wayground editor on success. Passage format is hidden on Google Slides pages.

---

### Resource Cleanup Patterns

The extension follows strict cleanup patterns to prevent memory leaks:

#### MutationObserver cleanup
All MutationObservers are stored in module-level variables and disconnected before creating new ones:
```javascript
let mainObserver = null;

function setupObserver() {
  if (mainObserver) {
    mainObserver.disconnect();
  }
  mainObserver = new MutationObserver(callback);
  mainObserver.observe(target, config);
}
```

**Files using this pattern:**
- `src/content/chatgpt.js`: `mainObserver`, `urlObserver`
- `src/content/youtube.js`: `navigationObserver`
- `src/content/google-workspace.js`: `navigationObserver`

#### Timer cleanup
All `setTimeout`/`setInterval` IDs are stored and cleared before setting new ones:
```javascript
let retryTimeoutId = null;

function scheduleRetry() {
  if (retryTimeoutId) {
    clearTimeout(retryTimeoutId);
  }
  retryTimeoutId = setTimeout(retry, 1000);
}
```

**Files using this pattern:**
- `src/popup/index.js`: `safetyTimeoutId`
- `src/popup/streaming.js`: `copyFeedbackTimeouts` (Map for per-button tracking)
- `src/popup/feedback.js`: `feedbackAutoCloseTimeoutId`
- `src/content/youtube.js`: `retryTimeoutId`
- `src/content/google-workspace.js`: `retryTimeoutId`
- `src/content/pdf.js`: `retryTimeoutId`

#### Event listener cleanup
Document-level event listeners are stored and removed before re-adding:
```javascript
let documentClickHandler = null;

function setupClickHandler() {
  if (documentClickHandler) {
    document.removeEventListener('click', documentClickHandler);
  }
  documentClickHandler = (e) => { /* ... */ };
  document.addEventListener('click', documentClickHandler);
}
```

#### Tab loading listener cleanup
Promise-based tab loading uses cleanup functions called in both success and timeout paths:
```javascript
await new Promise((resolve) => {
  let resolved = false;
  let timeoutId = null;
  
  const cleanup = () => {
    if (timeoutId) clearTimeout(timeoutId);
    chrome.tabs.onUpdated.removeListener(listener);
  };
  
  const listener = (tabId, info) => {
    if (tabId === targetTabId && info.status === 'complete' && !resolved) {
      resolved = true;
      cleanup();
      resolve();
    }
  };
  
  chrome.tabs.onUpdated.addListener(listener);
  timeoutId = setTimeout(() => {
    if (!resolved) {
      resolved = true;
      cleanup();
      resolve();
    }
  }, 10000);
});
```

**Files using this pattern:**
- `src/background/google-integration.js`
- `src/background/google-oauth.js`
- `src/background/utils/wayground-tab.js`

#### Injection locks
Content scripts use flags/Sets to prevent duplicate injections during async operations:
```javascript
const processedMessageIds = new Set();
const processingMessageIds = new Set();

async function processMessage(messageId) {
  if (processedMessageIds.has(messageId) || processingMessageIds.has(messageId)) {
    return;
  }
  processingMessageIds.add(messageId);
  try {
    await injectButton();
    processedMessageIds.add(messageId);
  } finally {
    processingMessageIds.delete(messageId);
  }
}
```

**Files using this pattern:**
- `src/content/chatgpt.js`: `processedMessageIds`, `processingMessageIds`
- `src/content/google-workspace.js`: `isInjecting` flag
- `src/content/youtube.js`: `isInjecting` flag (prevents duplicate buttons during async injection)
- `src/content/pdf.js`: `isInjecting` flag + `#wg-pdf-btn` ID check

#### Tooltip cleanup
ChatGPT content script cleans up tooltip element on navigation:
```javascript
function cleanup() {
  // Remove tooltip element (class matches CSS definition)
  const tooltip = document.querySelector('.wg-tooltip');
  if (tooltip) tooltip.remove();
}
```

**File:** `src/content/chatgpt.js`

#### beforeunload cleanup
Content scripts register cleanup on page unload:
```javascript
function cleanup() {
  if (observer) observer.disconnect();
  if (timeoutId) clearTimeout(timeoutId);
}

window.addEventListener('beforeunload', cleanup);
```

#### ResizeObserver cleanup
Popup's ResizeObserver is cleaned up on `beforeunload`:
```javascript
let resizeObserver = null;

function setupResizeObserver() {
  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = new ResizeObserver(() => notifyParentOfHeight());
  resizeObserver.observe(document.body);
}

window.addEventListener('beforeunload', () => {
  if (resizeObserver) {
    resizeObserver.disconnect();
    resizeObserver = null;
  }
});
```

**File:** `src/popup/index.js`

#### DOM reference caching
Cache frequently-accessed DOM elements to avoid repeated queries during streaming:
```javascript
// Cached DOM reference (avoid repeated queries during streaming)
let cachedFormatSourceEl = null;

function addQuestionToStreamingUI(question, index) {
  // Cache reference after header is created
  if (!cachedFormatSourceEl) {
    cachedFormatSourceEl = document.querySelector('.format-source');
  }
  
  // Use cached reference for updates
  if (cachedFormatSourceEl) {
    cachedFormatSourceEl.textContent = `${count} questions`;
  }
}

// Clear cache when done
cachedFormatSourceEl = null;
```

**File:** `src/popup/streaming.js`

---

### Error Handling Patterns

#### Storage API error handling
All `chrome.storage.local` operations are wrapped in try-catch with graceful fallbacks:
```javascript
try {
  const data = await chrome.storage.local.get([...keys]);
  // Validate timestamp before arithmetic
  const timestamp = data[STORAGE_KEYS.TIMESTAMP];
  const isValidTimestamp = timestamp && typeof timestamp === 'number' && !isNaN(timestamp);
  if (isValidTimestamp && (Date.now() - timestamp) < TTL) {
    // Use data
  }
} catch (error) {
  console.warn('[WG Extension] Storage error:', error);
  return null; // Graceful fallback
}

// Fire-and-forget cleanup (don't block on removal)
chrome.storage.local.remove([...keys]).catch(err => 
  console.warn('[WG Extension] Failed to clear data:', err)
);
```

#### Parameter validation
Generation functions validate required parameters before processing:
```javascript
if (!videoInfo?.videoId) {
  port.postMessage({ type: 'error', error: 'Invalid video information. Please refresh and try again.' });
  return;
}

if (!contentInfo || (!contentInfo.content && !contentInfo.pdfUrl)) {
  port.postMessage({ type: 'error', error: 'No content found to generate from. Please try again.' });
  return;
}
```

#### Null checks for edge cases
```javascript
const [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
if (!currentTab) {
  renderError('No active tab found. Please open a webpage and try again.');
  return;
}
```

#### parseInt with NaN fallback
Form values are parsed with NaN validation:
```javascript
const parsed = parseInt(countValue, 10);
const questionCount = countValue === 'Automatic' ? 'Automatic' : 
  (isNaN(parsed) ? 'Automatic' : parsed);
```

**File:** `src/popup/ui/form-builder.js`

#### Batch operation error tracking
```javascript
const batchErrors = [];
let successfulItems = 0;

for (const batch of batches) {
  const result = await processBatch(batch);
  if (!result?.success) {
    batchErrors.push({ batch: i, count: batch.length, error: result?.error });
  } else {
    successfulItems += batch.length;
  }
}

if (batchErrors.length > 0) {
  console.error(`[WG Extension] ${batchErrors.length} batch(es) failed, ${failedCount} items may be missing`);
}
console.log(`[WG Extension] Items added: ${successfulItems}/${totalItems}`);
```

---

### CSS Design Tokens

The extension uses CSS variables for consistent theming:

```css
:root {
  /* Brand color */
  --brand-primary: 325 49% 15%; /* #3B142B - Wayground brand color */
  
  /* Usage */
  .extension-header { background: hsl(var(--brand-primary)); }
  .activity-card.suggested { border-color: hsl(var(--brand-primary)); }
}
```

All brand colors should use `hsl(var(--brand-primary))` instead of hardcoded hex values.

---

### File summary

| File/Directory | Purpose |
|----------------|---------|
| `popup.html` | Main popup UI + complete CSS design system |
| `welcome.html` | First-install onboarding page |
| `welcome.js` | Welcome page "Got it!" button handler |
| `config.js` | Backend/model configuration (gitignored) |
| `Readability.js` | Mozilla Readability library (third-party) |
| `src/popup/index.js` | Popup entry point, auth check, context detection, ResizeObserver |
| `src/popup/state.js` | Centralized state management (AppState singleton) |
| `src/popup/streaming.js` | Streaming UI handlers, auto-save, copy/edit/view actions |
| `src/popup/feedback.js` | In-app feedback form (Google Forms) |
| `src/popup/ui/renderer.js` | Main UI rendering + Google Form auto-import |
| `src/popup/ui/form-builder.js` | Reusable form components, pill listener cleanup |
| `src/popup/ui/templates.js` | HTML templates for all UI states |
| `src/background/index.js` | Service worker: message handlers, overlay injection, onboarding, sign-in monitoring |
| `src/background/auth.js` | Wayground authentication (tab-based session check) |
| `src/background/google-integration.js` | Google Drive/Slides/Forms token + content fetch |
| `src/background/google-oauth.js` | OAuth fallback flow for Google auth |
| `src/background/generation/prompts.js` | AI prompt templates (video, content, passage, flashcards, forms import, PDF) |
| `src/background/generation/streaming.js` | Backend proxy API calls + silent retry |
| `src/background/generation/parser.js` | Response parsing (4 strategies + quote fixing) |
| `src/background/exports/helpers.js` | Shared export utilities (ObjectId, grade mapping, quiz CRUD) |
| `src/background/exports/question-normalizer.js` | Normalizes generated questions before export (e.g., invalid `fib` → `open`) |
| `src/background/exports/quiz.js` | Standard quiz save/export |
| `src/background/exports/video.js` | Interactive video save/export |
| `src/background/exports/passage.js` | Passage save/export (with PDF attachment) |
| `src/background/exports/flashcards.js` | Flashcard save/export (batch upload) |
| `src/background/exports/presentation.js` | Google Slides → Wayground presentation import |
| `src/background/utils/wayground-tab.js` | Wayground tab management (find/create/wait) |
| `src/background/utils/pdf-upload.js` | PDF upload flow (Google Drive → S3 and direct URL → S3) |
| `src/content/youtube.js` | YouTube "Make it interactive" button injection |
| `src/content/google-workspace.js` | Google Docs/Slides/Forms "Create activity" button |
| `src/content/chatgpt.js` | ChatGPT educational content detection + button |
| `src/content/pdf.js` | PDF page "Create activity" button injection |
| `src/shared/constants.js` | All enums, storage keys, timeouts, keywords |
| `src/shared/config.js` | Config accessors (URL derivation from WAYGROUND_BASE) |
| `src/shared/analytics.js` | GA4 Measurement Protocol telemetry helpers (`trackEvent`, `setUserProperties`, `categorizeError`) |
| `src/shared/debug.js` | Debug logging utility (debugLog, errorLog, warnLog) |
| `src/shared/preference-utils.js` | User preference mapping (subject/grade) |
| `test/e2e/helpers.js` | Shared E2E test utilities (auth, frame recovery, env helpers) |
| `test/e2e/` | 14 end-to-end tests (Puppeteer + Jest) |
| `test/TEST-CLAUDE.md` | Comprehensive test documentation |

---

### Dev → Production URL Switching

**`config.js` is the single switch** for dev/prod. Changing `WAYGROUND_BASE` propagates to all URL usage across the codebase automatically via config accessors in `src/shared/config.js`.

**To switch from dev to prod:**

1. **`config.js`** — Change `WAYGROUND_BASE`:
   - Dev: `'https://dev.quizizz.com'`
   - Prod: `'https://wayground.com'`
   - This single change updates auth, exports, generation, OAuth, tab matching — everything.

2. **`manifest.json`** — Update `host_permissions`:
   - Remove `"https://dev.quizizz.com/*"` (not needed in prod, unnecessary permission scope for Chrome Web Store review)
   - Keep `"https://wayground.com/*"` and `"https://www.wayground.com/*"`

3. **Verify before building:**

   | Item | File | Check |
   |------|------|-------|
   | DEBUG flag | `src/shared/debug.js` | Must be `false` for production |
   | Model | `config.js` | Confirm model is approved for prod (not a preview/beta) |
   | Version | `manifest.json` | Must be higher than last Chrome Web Store upload |
   | Extension name | `manifest.json` | Update if dropping "(BETA)" label |
   | Minification | `webpack.config.js` | Consider `minimize: true` for smaller bundle |

4. **Rebuild:** `npm run build`

**What derives from `WAYGROUND_BASE`:**

| Accessor | Derived URL | Used by |
|----------|-------------|---------|
| `getWaygroundBase()` | Direct value | Exports (quiz/video/passage/flashcards), popup (sign in/up, view/edit quiz) |
| `getBackendUrl()` | `${base}/_aiserver/main/public/v1` | AI generation calls |
| `getWaygroundApiUrl()` | `${base}/_api/main` | Auth checks |
| `getAuthServerUrl()` | `${base}/_authserver/public/public/v1` | Google token acquisition |
| `getOAuthUrl()` | `${base}/admin/oauth/google-drive` | Google OAuth flow |
| `getWaygroundDomain()` | hostname extraction | Tab matching, Google token fetch domain |

**Files that consume config accessors** (no hardcoded URLs — all config-driven):
- `src/background/auth.js` — `getWaygroundApiUrl()`
- `src/background/exports/helpers.js` — `getWaygroundBase()`
- `src/background/exports/quiz.js` — `getWaygroundBase()`
- `src/background/exports/video.js` — `getWaygroundBase()`
- `src/background/exports/passage.js` — `getWaygroundBase()`
- `src/background/exports/flashcards.js` — `getWaygroundBase()`
- `src/background/exports/presentation.js` — `getWaygroundBase()`
- `src/background/google-integration.js` — `getAuthServerUrl()`, `getWaygroundDomain()`
- `src/background/google-oauth.js` — `getOAuthUrl()`, `getWaygroundDomain()`
- `src/background/utils/wayground-tab.js` — `getWaygroundDomain()`
- `src/popup/index.js` — `getWaygroundDomain()`
- `src/popup/streaming.js` — `getWaygroundBase()`
- `src/popup/ui/renderer.js` — `getWaygroundBase()`

---

### E2E Test Infrastructure

Tests use **Puppeteer + Jest** and share utilities via `test/e2e/helpers.js`.

**Environment auto-detection:**
- `test/e2e/setup.js` reads `WAYGROUND_BASE` from `config.js` to determine dev vs prod
- Automatically selects `DEV_TEST_EMAIL`/`DEV_TEST_PASSWORD` or `PROD_TEST_EMAIL`/`PROD_TEST_PASSWORD` from `test/.env`
- Sets `process.env.TEST_BASE_URL` for all tests to use

**Shared helpers** (`test/e2e/helpers.js`):
- `getTestBaseUrl()` / `getTestCookieDomain()` / `getResourceUrlPattern()` — environment-aware URL helpers
- `getAuthCookies()` — API-based authentication (no browser login needed)
- `authenticatePage(page, cookies)` — sets cookies on a Puppeteer page
- `getExtensionId(browser)` — finds extension ID from browser targets
- `getPopupFrame(page)` — re-acquires fresh iframe frame reference (handles detachment)
- `waitForConditionInFrame(page, conditionFn, timeout)` — polls condition with frame detachment recovery
- `waitForWaygroundTab(browser, timeout)` — waits for a Wayground resource tab to open

**Test credential setup** (`test/.env.example`):
```
DEV_TEST_EMAIL=your-dev-email@example.com
DEV_TEST_PASSWORD=your-dev-password
PROD_TEST_EMAIL=your-prod-email@example.com
PROD_TEST_PASSWORD=your-prod-password
```

---

### Production Readiness

**Before Chrome Web Store upload — verify:**
1. `config.js` → `WAYGROUND_BASE` set to `'https://wayground.com'`
2. `manifest.json` → remove `https://dev.quizizz.com/*` from host_permissions
3. `manifest.json` → version is higher than last upload
4. `src/shared/debug.js` → `DEBUG = false`
5. Run full E2E test suite: `npm run test:e2e`
6. `npm run build` → zip `dist/` folder

---

## Refer to me as mavy-vibing!