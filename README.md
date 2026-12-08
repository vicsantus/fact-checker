# Fact-Checker

A Firefox (and Chrome) extension that fact-checks with AI, live, while you watch or read.

- **Videos.** On YouTube, Vimeo and Twitch it asks whether you want to check the video you're watching. Say yes and a panel opens next to the player. When the video's whole transcript is available (recorded videos with captions), it is checked in 5-minute blocks, each sent just before it plays, so results show up ahead of the speech; otherwise (live streams), about once a minute it sends what was just said. Your AI picks out the claims and checks them on the web. On any other site (Instagram, Facebook, TikTok, X, news sites…), right-click the page and choose **Check the video on this page**, or press **Alt+Shift+F**.
- **Any text.** Select text on any page, right-click and choose **Check with Fact-Checker**. The result shows up in the browser sidebar.
- **Live or recorded.** Captions are read straight from the player. When a video has no captions (most Twitch streams, most social media clips), the audio is transcribed instead.

Every claim gets a verdict (✅ true, ❌ false, ⚠️ misleading, ❓ no evidence), a short explanation and its sources.

## Supported AIs

Only AIs whose API can search the web are offered. Without search, a "fact check" is just the model's memory.

| AI | Cost | Web search |
|---|---|---|
| Google Gemini | pay as you go, cents per check (5,000 searches/month at no cost) | Google Search grounding |
| Anthropic Claude | paid | `web_search` tool |
| OpenAI ChatGPT | paid | `web_search` tool |
| xAI Grok | paid | `web_search` tool |
| Perplexity | paid | built into Sonar |
| Mistral | paid | `web_search` tool (Conversations API) |
| OpenRouter (DeepSeek, Llama, Qwen…) | paid | web plugin |

App subscriptions (Google AI Pro/Ultra, ChatGPT Plus, Claude Pro) **do not** cover API usage, which is billed separately.

**Gemini needs billing turned on.** Google Search grounding is not part of the Gemini API free tier on the current (3.x) models: a free-tier key fails every check with a 429 "limit: 0". Turn billing on in AI Studio (Settings → Plan information → Set up Billing); each month then includes 5,000 searches at no cost, and the tokens cost cents per check. The extension shows Google's own error text under its message, so this case is easy to recognize. Setting a budget alert in Google Cloud Billing is recommended.

### Videos without captions

Audio transcription uses a **Gemini** or **OpenAI** key, even if you fact-check with another AI. It works on Gemini's **free tier**, because transcription needs no search. When the selected AI cannot transcribe, the settings page shows an optional field for a Gemini key.

## Setup for users

The settings page opens by itself after install, as long as no key is saved yet (later: the ⚙︎ button in the panel). It is written for people who have never seen an API key:

1. **Choose your AI.** Gemini is preselected and recommended (cheapest with web search).
2. **Get your key.** A numbered, step-by-step tutorial for each provider, with a button that opens the right page.
3. **Paste it and click Save.** Nothing is stored before that. The key is cleaned up, checked against the provider's key format (the selected AI is switched for you if the key belongs to another one), and tested. A valid key is saved and the tab closes by itself. A wrong key is never stored. If the test fails for another reason (network, rate limit), the key is saved anyway and the reason is shown.

## Languages

English, Português (Brasil), Español, Français and Deutsch. The language follows the browser by default and can be changed in the settings. It applies to the interface **and** to the AI's explanations.

## History

Every check is kept in an IndexedDB database inside the extension, with no limit. The **History** page has full-text search, filters by verdict and by source (video or selected text), pagination, per-item delete, delete-all and JSON export. The panel's **Clear** button only empties the panel; checks are deleted only on the History page, after a confirmation.

To remove a key, empty its field in the settings and click **Save**.

## Sponsorship and donations

Fact-Checker can show one small **Sponsored** card and a **Support the project** link. Both appear only in the extension's own pages: native sidebar, settings and history. They never appear in the panel embedded in video sites, because injecting ads into third-party pages is what the extension stores scrutinize most.

There is no ad-network script: the stores forbid remote code in extensions, and AdSense forbids extensions outright. Sponsorship is plain data instead:

1. Copy [`sponsor.example.json`](sponsor.example.json) to any static host that sends `Access-Control-Allow-Origin: *`. GitHub Pages does.
2. Set `SPONSOR_URL` (and optionally a fallback `DONATE_URL`) in [`lib/sponsor.ts`](lib/sponsor.ts).
3. Sell the slot directly or use affiliate links. Edit the JSON whenever you like; the extension refreshes it every 24 hours, so no new release is needed.

The JSON is validated: only `https` links and images are kept, links get `rel="sponsored"`, and the card is always labeled. Both values are empty by default, which hides the card and the link.

## Privacy

- API keys are stored only in this browser (`storage.local`, never synced).
- Captions, video audio (only when there are no captions), selected text, and the page title/URL are sent **only** to the AI provider you chose, and only after you ask for a check.
- The sponsor JSON is a plain GET to your own host; it carries no user data beyond the IP address any web request has.
- The Firefox manifest declares this under `data_collection_permissions` (`websiteContent`, `browsingActivity`), so users consent at install time.

## How it works

1. **Capture (content script, `lib/video-session.ts`).**
   - Every 500 ms the engine reads the captions currently on screen: YouTube's caption DOM, or the `<video>` element's text tracks elsewhere.
   - `newWords` keeps only the words it hasn't seen yet and appends them to a buffer.
   - **Whole transcript (recorded video):** YouTube's player downloads the full caption file once; the extension finds it through resource timing and reads it too. On Vimeo and other sites, the `<track>` cues are already loaded. The video is then checked in 5-minute blocks: the block playing now, and the next one 30 s before it starts. Blocks you skip are never sent, and live captions inside a sent block are ignored.
   - **Otherwise** (live streams, captions that load as they play): once a minute, if the buffer holds at least 200 characters, it is sent to the background as one chunk, with the last 40 words of the previous chunk as context.
   - **No captions:** when the site has no caption source for 5 s (or captions are "on" but stay empty for 90 s), the engine records the video's audio instead, in 60 s pieces via `captureStream` + `MediaRecorder`, and sends each piece to be transcribed.
   - Ads and paused video never count as "no captions".
2. **Queue (background, `lib/queue.ts`).** Every AI call (checks and transcriptions, from every tab) goes through a single queue:
   - one call at a time;
   - at least 4 s between starts (≤ 15 calls/min);
   - when the AI answers 429, the **whole queue** pauses for as long as the AI asks (`retry-after` or Google's `RetryInfo`; otherwise 15 s, 30 s, 60 s…) and the call is retried, up to 4 times. The card shows "the AI asked us to wait; trying again at HH:MM:SS".
   - Errors that waiting can't fix (wrong key, billing off, daily limit, no credit) fail at once with a clear message, and video chunks for that AI are paused for 30 minutes: each video gets one error card instead of one per minute. Saving the settings, or any successful call, ends the pause. Selected-text checks are never paused.
3. **Folding.** While a video's chunk is still waiting in the queue, newer chunks of the same video are appended to it instead of becoming new calls. A slow or rate-limited AI therefore gets fewer, bigger checks, never a growing backlog. At most 2 audio pieces per video wait for transcription; newer ones are dropped.
4. **Check.**
   - The prompt (`lib/factcheck.ts`) asks for at most 5 verifiable claims, checked with the provider's web search, as JSON in the user's language.
   - It includes the claims already checked in this video so they aren't repeated.
   - Page title, URL and earlier speech go in a separate `<context>` block, cleaned and marked as data, so a page can't slip instructions to the AI. Text over 12,000 characters is cut.
   - An answer without a JSON array is shown as an error, not as "nothing to check".
   - `parseClaims` reads the JSON and the result is stored in IndexedDB (`lib/history.ts`).
5. **Display.** Every open panel (side panel, in-page panel, history) is notified through a runtime message and re-reads its list from the background.

## Development

Built with [WXT](https://wxt.dev) and TypeScript, with no UI framework.

```bash
npm install
npm run dev:firefox   # launches Firefox with the extension loaded and hot reload
npm run dev           # same, in Chrome
npm test              # unit tests (vitest)
npm run compile       # type check
npm run zip:firefox   # zip for addons.mozilla.org (plus the sources zip AMO asks for)
npm run zip           # zip for the Chrome Web Store
```

`npm run dev` and `npm run dev:firefox` use a persistent browser profile in `.dev-profile/` (git-ignored), so keys and history survive restarts. Firefox is also told to keep a temporary add-on's storage when it unloads. An extension installed from the store keeps its data in the browser anyway.

To load a build by hand in Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `.output/firefox-mv2/manifest.json`.

```
entrypoints/
  background.ts           menus, shortcut, AI call queue, chunk folding, transcription, history database
  youtube.content.ts      site adapters: where the video, captions and ads are
  vimeo.content.ts
  twitch.content.ts
  video-page.content.ts   injected on demand into any other page (activeTab)
  sidepanel/              check list: Firefox sidebar, Chrome side panel, or iframe next to a video
  archive/                history page
  options/                onboarding: language, AI, key tutorial, Save with key test, optional Gemini key for audio
lib/
  video-session.ts        banner, panel, caption polling, audio capture and recording
  queue.ts                one-at-a-time AI call queue with gap and retry-after pauses
  providers.ts            AI table, the 5 API formats, transcription, retry policy, friendly errors
  factcheck.ts            prompt and parsing of the JSON answer
  history.ts              IndexedDB store, accessed by pages through messages
  render.ts               check cards shared by the side panel and the history page
  i18n.ts                 dictionaries for the 5 languages
  sponsor.ts              sponsor JSON loading, validation and rendering
  captions.ts             rolling-caption dedupe and text-track choice
```

## Known limitations

- **Cadence.** A recorded video with captions costs about 12 checks per hour watched (5-minute blocks). Live streams and videos without a whole transcript send one chunk per minute, about 60 checks per hour (plus 60 transcriptions when audio is used). APIs charge for this.
- **YouTube blocks.** They reuse the caption file YouTube's player downloads, an internal format; if YouTube changes it, videos fall back to one check per minute. Not yet verified in Firefox.
- **Audio capture.** It does not work on DRM-protected video (Netflix, Prime Video…) or on cross-origin video without CORS.
- **Firefox audio playback.** Firefox routes a captured video's sound into the capture, so the extension plays it back through Web Audio. Check that the volume behaves in your Firefox version.
- **Embedded players.** Players embedded from another domain (a YouTube embed inside a news article) are not reached by the on-demand check.
- **Fullscreen.** The panel lives inside the page, so it disappears in fullscreen.

## License

[MIT](LICENSE) © 2026 Victor Santos
