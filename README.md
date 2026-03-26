# Wayground Chrome Extension

A Chrome extension that generates educational questions and flashcards from YouTube videos, web pages, Google Docs/Slides, and selected text using AI.

## Features

- **YouTube** — Floating button to generate questions from any video
- **Web Pages** — Extract content via Readability and generate questions
- **Google Docs/Slides** — Direct integration for document-based generation
- **Text Selection** — Select 50+ words anywhere to create questions
- **Flashcards** — Generate study flashcards from any content
- **Question Types** — MCQ, Fill in Blank, Open-ended with DOK level support
- **Export to Wayground** — Publish directly to your Wayground account

## Quick Start

```bash
# Install dependencies
npm install

# Build the extension
npm run build

# Load in Chrome:
# 1. Go to chrome://extensions/
# 2. Enable Developer mode
# 3. Click "Load unpacked"
# 4. Select the /dist folder
```

## Setup

1. Copy `config.example.js` to `config.js`
2. Add your Portkey API key
3. Run `npm run build`

## Project Structure

```
src/
├── popup/          # Popup UI (state, rendering, streaming)
├── background/     # Service worker (auth, generation, exports)
├── content/        # Content scripts (YouTube, selection)
└── shared/         # Shared constants

dist/               # Built extension (load this in Chrome)
```

## Development

```bash
npm run build       # Production build
npm run dev         # Watch mode for development
```

After changes, refresh the extension in `chrome://extensions/`.

## Tech Stack

- Manifest V3 Chrome Extension
- Webpack bundling
- Gemini AI via Portkey
- Readability.js for content extraction

## Documentation

See [CLAUDE.md](./CLAUDE.md) for detailed architecture and development guide.

## License

Private — Wayground Inc.
