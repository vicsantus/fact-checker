# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## 0.2.2 - 2026-11-03

### Fixed

- **"Too many requests" (429) during videos.** All AI calls now go through one background queue:
  - one call at a time, at least 4 s apart;
  - when the AI asks to wait, the whole queue pauses for that long and the call is retried (up to 4 times), instead of failing;
  - the card shows when it will try again.
- **Retries no longer multiply.** The per-request retry was removed; retrying happens only in the queue.
- **Audio mode turned on during ordinary pauses in speech.** It doubled the calls (transcription + check). It now starts only when the video has no captions at all, or when captions stay empty for 90 s.
- **A page could freeze** when a video had no audio track yet (a tight loop in the audio recorder).

### Changed

- Video chunks are sent every 60 s instead of 30 s.
- While a chunk waits in the queue, newer chunks of the same video are merged into it.
- At most 2 audio pieces per video wait for transcription at any time.

## 0.2.1 - 2026-11-03

### Fixed

- **Gemini checks failed with a misleading "out of credit" message.**
  - The cause: Google Search grounding is not available on the Gemini API free tier for 3.x models, so a free-tier key gets a 429 with "limit: 0" on every check.
  - The error now says billing must be turned on and how to do it.
  - The Gemini tutorial includes the billing step and a budget-alert tip.
  - Gemini is no longer labeled "free".
- **429 errors are told apart.** Each one gets its own message: billing needed, daily limit, out of credit, or too many requests. The old "out of credit" catch-all is gone.
- **Short rate limits retry by themselves.** A 429 that asks to wait up to 60 s is retried once after waiting.
- **Keys survived only one `npm run dev`.** Dev browsers now use a persistent profile in `.dev-profile/`, and Firefox keeps the temporary add-on's storage.

### Changed

- **Settings page has a Save button.** Keys are no longer stored on paste. A wrong key is never saved. After a successful save the tab closes by itself.
- **Separate key for audio transcription.** When the selected AI cannot transcribe audio, an optional Gemini key field appears in the settings (transcription works on Gemini's free tier).
- **Transcription uses `gemini-3.5-flash-lite`**, so it doesn't share quota with the checks.
- **Errors show the AI provider's own message** under the friendly one, in check cards and in the settings.
- **The settings page opens on install only when no key is saved yet.**

## 0.2.0 - 2026-11-03

### Added

- **More video sites.**
  - Vimeo, read through standard text tracks.
  - Twitch, through audio transcription.
  - Any other site with an HTML5 video (Instagram, Facebook, TikTok, X, news sites) through a new "Check the video on this page" menu item and the Alt+Shift+F shortcut. These are injected on demand with `activeTab`, so no all-sites permission is needed.
- **Audio transcription for videos without captions**, using a Gemini or OpenAI key. It kicks in automatically after 15 seconds without captions on any site.
- **Unlimited history** stored in IndexedDB, with a History page: search, verdict and source filters, pagination, delete and JSON export.
- **Five languages**: English, Portuguese (Brazil), Spanish, French and German.
  - Covers the interface, the key tutorials, the menus and the AI's explanations.
  - The language follows the browser by default and can be changed in the settings.
- **Sponsorship**: an optional, clearly labeled "Sponsored" card, loaded from a JSON you host, plus a "Support the project" donation link. Both show only in the extension's own pages.
- `unlimitedStorage`, `activeTab` and `scripting` permissions.
- Localized manifest description and keyboard command (`_locales`).

### Changed

- The AI prompt is now in English, and the answer JSON uses English keys (`claim`, `verdict`, `explanation`, `sources`). Explanations come back in the user's language.
- The side panel shows the 50 most recent checks; older ones live in History.
- The in-page panel uses its own font, so site styles no longer leak into it.
- The README is in English.
- The license is MIT under the project author's name, replacing the template license.

### Removed

- The 200-check limit.
- Leftover README template files.

## 0.1.0 - 2026-11-03

### Added

- Live fact-checking of YouTube videos and live streams from their captions, in a panel docked next to the player.
- "Check with Fact-Checker" context menu for selected text, with results in the native sidebar or side panel.
- Seven AI providers with web search: Gemini, Claude, ChatGPT, Grok, Perplexity, Mistral and OpenRouter.
- Onboarding for non-technical users:
  - step-by-step key tutorials;
  - key format detection with automatic provider switch;
  - an instant key test with friendly errors.
- Firefox (MV2) and Chrome (MV3) builds from a single WXT + TypeScript codebase.
