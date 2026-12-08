// YouTube shows captions as a rolling window: words get appended to the last
// line and old lines scroll away. Each snapshot overlaps what we already saw,
// so only keep the words after the longest overlap with our recent tail.
// ponytail: seeking backwards re-appends repeated text; fine for a fact-check feed.
export function newWords(tail: string[], snapshot: string): string[] {
  const words = snapshot.split(/\s+/).filter(Boolean);
  for (let k = Math.min(tail.length, words.length); k > 0; k--) {
    if (tail.slice(-k).join(' ') === words.slice(0, k).join(' ')) return words.slice(k);
  }
  return words;
}

// Which text track to read: the one the viewer already turned on, else one in
// the UI language, else English, else the first caption/subtitle track. -1 when there's none.
export function pickTrack(tracks: { kind: string; language: string; mode: string }[], lang: string): number {
  const usable = tracks.map((tr, i) => ({ tr, i })).filter(({ tr }) => tr.kind === 'captions' || tr.kind === 'subtitles');
  const pick =
    usable.find(({ tr }) => tr.mode === 'showing') ??
    usable.find(({ tr }) => tr.language.toLowerCase().startsWith(lang)) ??
    usable.find(({ tr }) => tr.language.toLowerCase().startsWith('en')) ??
    usable[0];
  return pick?.i ?? -1;
}

// Videos whose whole transcript is already loaded are checked in 5-minute blocks,
// each sent shortly before it plays: ~5× fewer AI calls and web searches than one
// check per minute, results show up ahead of the speech, and skipped parts cost nothing.
export const BLOCK_S = 300;
export const LEAD_S = 30;

export interface Cue {
  start: number; // seconds
  end: number;
  text: string;
}

// YouTube's caption file (fmt=json3): events with text segments, times in ms.
export function parseJson3(json: any): Cue[] {
  return (Array.isArray(json?.events) ? json.events : [])
    .filter((e: any) => Array.isArray(e.segs))
    .map((e: any) => ({
      start: (e.tStartMs ?? 0) / 1000,
      end: ((e.tStartMs ?? 0) + (e.dDurationMs ?? 0)) / 1000,
      text: e.segs.map((s: any) => s.utf8 ?? '').join('').replace(/\s+/g, ' ').trim(),
    }))
    .filter((c: Cue) => c.text);
}

// Blocks to send now: the one being watched and, in its last LEAD_S seconds, the next one.
// Live streams (no finite duration) have no whole transcript: none.
export function blocksDue(time: number, duration: number, sent: Set<number>): number[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const n = Math.floor(time / BLOCK_S);
  const due = time >= (n + 1) * BLOCK_S - LEAD_S ? [n, n + 1] : [n];
  return due.filter((b) => !sent.has(b) && b * BLOCK_S < duration);
}

// Text spoken in block n, or undefined while the transcript doesn't reach the block's
// end yet (tracks that load as the video plays): the video must end inside the block
// or some cue must start after it.
export function blockText(cues: Cue[], n: number, duration: number): string | undefined {
  const start = n * BLOCK_S;
  const end = start + BLOCK_S;
  if (end < duration && !cues.some((c) => c.start >= end)) return undefined;
  return cues
    .filter((c) => c.start >= start && c.start < end)
    .map((c) => c.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}
