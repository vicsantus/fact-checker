# Fact-check pipeline

State: **current** (version 0.3.0). Covers every way a check starts (video on YouTube/Vimeo/Twitch, video on any page, selected text), how it reaches the AI, and how the result is stored and shown.

## 1. Business Purpose

Tell the user, while they watch or read, which factual claims are true, false, misleading or unverifiable, with sources found on the web by the AI they connected.
The AI bill is the user's own (their API key), so the pipeline also has to keep the number of calls low and never retry calls that cannot succeed.

## 2. Actors

| Actor | Role |
|---|---|
| Viewer | Accepts the "check this video?" banner, selects text, opens the panel, the history page and the settings. |
| AI provider | Gemini, Claude, ChatGPT, Grok, Perplexity, Mistral or OpenRouter. Checks claims with web search; Gemini or OpenAI also transcribe audio. |
| Video site | YouTube, Vimeo, Twitch, or any page with an HTML5 video. Supplies captions, audio, ad state. |
| Background | The only place that calls the AI and writes the history. |

## 3. Preconditions

- A key is saved for the selected AI. Without one, the banner and the panel send the viewer to the settings, and no AI call is made.
- For Gemini, the key's Google project must have billing turned on: the free tier has no web-search quota on Gemini 3.x.
- Audio transcription needs a Gemini or OpenAI key (the selected AI's key, or the separate Gemini field in the settings).
- On YouTube, Vimeo and Twitch the viewer must accept the banner. On any other page the viewer must use the menu item or Alt+Shift+F.

## 4. Main Flow

**Video**
1. The viewer opens a video. The extension asks "check the facts of this video?".
2. The viewer accepts. A panel opens next to the player, and captions are turned on where the site allows it.
3. **Whole transcript available** (YouTube caption file, Vimeo or `<track>` cues, recorded video): the video is checked in 5-minute blocks. Each block is sent when it starts playing, and the next one 30 s before it starts, so results show up ahead of the speech. Live captions in a sent block are ignored.
3b. **Otherwise** (live streams, streamed captions not loaded yet): every 0.5 s the new caption words are collected; once a minute, if at least 200 characters were collected, they are sent as one excerpt.
4. If the video has no caption source for 5 s, or captions stay empty for 90 s, the extension records the audio in 1-minute pieces and has each piece transcribed first.
5. The background puts the excerpt in the single AI queue. While it waits there, newer excerpts of the same video are appended to it instead of becoming new calls.
6. The AI extracts up to 5 checkable claims and checks each one on the web.
7. The result appears in the panel and is kept in the history.

**Selected text**
1. The viewer selects text, right-clicks and chooses "Check with Fact-Checker". The native sidebar opens.
2. Steps 5–7 above, without folding, and never blocked by a pause (see rule R6).

## 5. Decision Rules

| # | Rule |
|---|---|
| R1 | One AI call at a time for the whole browser, at least 4 s between starts (≤ 15 calls/min). |
| R2 | If the AI answers 429 asking to wait, the whole queue waits that long (or 15 s, 30 s, 60 s… up to 120 s if it doesn't say) and the same call is retried, at most 4 times in total. |
| R3 | 5xx and network errors are retried twice with the same back-off. Other errors are not retried. |
| R4 | Fatal errors (no key, wrong key, no credit, 402, 404 model, 429 with "limit: 0" or a per-day quota) pause the sending of video excerpts to that provider for 30 minutes. |
| R5 | During a pause each video gets one error card, without calling the AI. The pause ends when the settings are saved, when any call to that provider succeeds, or after 30 minutes (then one call probes again). |
| R6 | Selected-text checks are never paused: the viewer asked for them explicitly. |
| R7 | At most one queued, not-yet-sent check per video; newer excerpts are merged into it. |
| R8 | At most 2 audio pieces per video wait for transcription; newer ones are dropped. A transcript under 40 characters is not checked. |
| R9 | Text sent to the AI is cut at 12,000 characters. |
| R10 | Page title, URL, previous speech and already-checked claims go in a delimited `<context>` block and are cleaned (no tags, one line, bounded); the AI is told to treat them as data. |
| R11 | The claims already found in this video (last 15 checks) are sent so they aren't checked twice. |
| R12 | An AI answer without a JSON array is an error ("unexpected format"), not "nothing checkable". `[]` means nothing checkable. |
| R13 | Ads and paused video never count as "no captions". |
| R14 | A wrong key is never saved in the settings. Other test failures (network, rate limit) save the key anyway and show why. An emptied key field removes that key. |
| R15 | The panel's "Clear" only hides what is on the panel. Deleting history only happens on the history page, after a confirmation. |
| R16 | With a whole transcript, a video is checked in 5-minute blocks: the block playing now, plus the next one in the last 30 s of the current one. A block is sent once; skipped blocks are never sent; blocks under 200 characters are skipped. |
| R17 | A block is sent only when the transcript reaches its end (a cue starts after it, or the video ends inside it); until then, that part falls back to the per-minute flow. |
| R18 | While the playing part is covered by a sent block, the extension never switches to audio, even if the captions are turned off. |

## 6. State Transitions

```mermaid
stateDiagram-v2
  [*] --> pending: excerpt or selection accepted
  pending --> pending: newer excerpt merged (R7) / AI asked to wait (waitUntil set, R2)
  pending --> done: AI answered with a JSON array
  pending --> error: fatal or exhausted error, unexpected format (R12)
  pending --> error: background restarted mid-check ("interrupted")
  [*] --> error: video excerpt during a pause, first one per video (R5)
  done --> [*]: deleted on the history page
  error --> [*]: deleted on the history page
```

Pause per provider: `running → paused` on a fatal error; `paused → running` on settings save, any success, or 30 min.

## 7. Billing / Credit Impact

- Each check is 1 AI call with web search, billed by the provider. Each audio piece adds 1 transcription call.
- Recorded video with a whole transcript: ≤ 1 check per 5 minutes watched (R16), with at most 5 claims each. Parts not watched cost nothing.
- Live or no whole transcript: ≤ 1 check/minute of speech (+ 1 transcription/minute without captions).
- Retries happen only for 429 (after the wait the AI asked for), 5xx and network errors, all of which providers do not bill.
- Fatal errors stop the per-minute calls (R4), so a wrong key or disabled billing costs at most one failing call per provider per 30 minutes.
- Settings test: one `GET /models` (free); Perplexity has no models endpoint, so its test is one real (billed) call.

## 8. Exceptions / Edge Cases

| Case | Behavior |
|---|---|
| Video with DRM or cross-origin media | Audio capture fails; the panel says it cannot listen. |
| No transcription key and no captions | The panel says to connect a Gemini or OpenAI key; nothing is sent. |
| Browser closed or service worker restarted during a check | On the next start every leftover `pending` check becomes an "interrupted" error. |
| AI asked to wait more than 5 minutes | Not retried; the check fails with the rate-limit message. |
| Same video in two tabs | Both tabs share the session id, so their excerpts can be merged into one check. |

## 9. Data Written / Read

- `storage.local.settings`: language, selected AI, keys, models. Never synced.
- `storage.local.clearedAt:<session|panel>`: when the panel was last cleared.
- `storage.local.sponsor`: sponsor JSON cache (24 h).
- IndexedDB `fact-checker/checks`: every check (`id`, `ts`, `session`, `source`, `url`, `title`, `site`, `excerpt`, `status`, `claims`, `sources`, `error`, `errorDetail`, `waitUntil`). Unlimited, deleted only from the history page.
- In memory (lost on restart): queue, unsent excerpts, audio backlog counts, pauses, blocks already sent for the open video.
- `Check.range`: the seconds a 5-minute block covers, shown on the card.

## 10. Ambiguities / Questions

- Turning YouTube captions off by hand makes the engine think the video has none and switch to audio (2 calls per minute). Should it turn them back on instead?
- The banner asks again on every new video, even after the viewer accepted on the previous one. Keep asking, or remember for the session?
- Selected-text checks wait behind queued video checks; there is no priority.
- Excerpts collected in the last minute are lost if the viewer leaves the page before they are sent (per-minute flow only).
- The YouTube block mode reuses the caption file the player downloads (`/api/timedtext`, `fmt=json3`). It is an internal format; if it changes, videos fall back to the per-minute flow. YouTube serves that file empty to headless browsers, so it can only be checked in a real browser.
- Whether a Firefox content script sees the page's resource timing (needed to find that file) is not verified; without it, YouTube stays per-minute in Firefox.
- The 30-minute pause is a fixed guess, not each provider's real quota reset time.
- The Firefox add-on ID still uses the former employer's domain (`fact-checker@lexartlabs.xyz`); it becomes permanent on first publication.

## 11. Code References

| Behavior | Location |
|---|---|
| Excerpt cadence, thresholds | `lib/video-session.ts:9-14` |
| Block scheduling and text (R16, R17) | `lib/captions.ts:28-71` |
| Block sending, covered parts (R16–R18) | `lib/video-session.ts:196-248` |
| Text-track cues | `lib/video-session.ts:74` |
| YouTube caption file | `entrypoints/youtube.content.ts:11-28` |
| Caption polling, switch to audio | `lib/video-session.ts:220-248` |
| Audio recording loop | `lib/video-session.ts:162-185` |
| Excerpt sending | `lib/video-session.ts:250-257` |
| Queue (R1, R2) | `lib/queue.ts:10`, `entrypoints/background.ts:10` |
| Retry policy (R2, R3) | `lib/providers.ts:146` |
| Fatal errors (R4) | `lib/providers.ts:317` |
| Pause per provider (R4, R5) | `entrypoints/background.ts:25-57` |
| Folding (R7), block ranges merged | `entrypoints/background.ts:59-67` |
| Check flow, unexpected format (R12) | `entrypoints/background.ts:59-112` |
| Audio backlog (R8) | `entrypoints/background.ts:114-141` |
| Interrupted checks | `lib/history.ts:112`, `entrypoints/background.ts:164` |
| Prompt, context block, text cap (R9–R11) | `lib/factcheck.ts:23-56` |
| Answer parsing (R12) | `lib/factcheck.ts:61` |
| Key save/remove (R14) | `entrypoints/options/main.ts:63-120` |
| Panel clear (R15) | `entrypoints/sidepanel/main.ts:20-39` |
| History paging | `entrypoints/archive/main.ts:23,60` |
