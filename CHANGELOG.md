# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## 0.3.0 - 2026-12-08

### Added

- **5-minute blocks for videos whose whole transcript is available.**
  - Applies to recorded YouTube videos with captions, Vimeo, and sites with `<track>` captions.
  - Each block is checked once, just before it plays, so results show up ahead of the speech.
  - About 12 AI calls per hour watched instead of 60, with up to 5 claims per block, so far fewer web searches.
  - Skipped parts are never sent.
  - The card shows the time range it covers (e.g. `05:00–10:00`).
- On YouTube the transcript comes from the caption file the player already downloads (`/api/timedtext`, json3).

### Changed

- Live streams, videos without captions, and captions that only load as the video plays keep the one-check-per-minute flow.
- While a part covered by a sent block plays, the extension no longer switches to audio, even if captions are turned off.
- When a chunk has more than 5 claims, the prompt asks the AI to pick the most important ones.

## 0.2.3 - 2026-12-08

### Fixed

- **The panel's "Clear" deleted the whole history** without asking, and any site could embed the panel and trigger it. It now only empties the panel; deleting stays on the History page, behind a confirmation.
- **A wrong key, disabled billing, no credit or a spent daily quota made every video chunk fail again**, once a minute, each with its own error card.
  - Video chunks for that AI are now paused for 30 minutes, and each video gets a single error card.
  - Saving the settings or any successful call ends the pause.
  - Selected-text checks are never paused.
- **Answers with citation markers after the JSON (e.g. `[1]`) were read as "nothing to check".** They are now parsed. An answer with no JSON at all shows an "unexpected format" error.
- **Checks stayed on "Checking the web…" forever** when the browser closed or Chrome restarted the service worker mid-check. Leftovers are marked as interrupted on the next start.
- **The History page jumped back to the first 50 items** whenever a new check arrived. It now keeps what "Load more" loaded.
- **Keys could not be removed.** An emptied key field plus Save now removes it, and so does emptying the separate Gemini audio key.
- **The panel and the History page broke** if the background didn't answer.
- **The panel's "~30 seconds" text** now says about once a minute, matching the actual cadence.

### Security

- Page title, URL, earlier speech and already-checked claims were placed in the prompt outside the data delimiters, so a video title could carry instructions to the AI. They now go in a cleaned `<context>` block marked as data.

### Changed

- Text sent to the AI is capped at 12,000 characters.
- Business-logic documentation in `business_logic/current/`.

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
