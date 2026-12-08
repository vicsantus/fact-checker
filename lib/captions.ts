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
