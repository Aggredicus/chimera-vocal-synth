/** Local-only, editable score format. It contains *estimates*, not recovered singing truth.
 * Audio is deliberately excluded from JSON export; source content stays in the browser.
 */
import type { Syllable, SungNote } from "../wasm/types.ts";

export const SCORE_KIND = "svara-chimera-score";
export interface PerformanceNote {
  midi: number;
  startSeconds: number;
  durationSeconds: number;
  confidence: number;
  /** Index in lyricsToSyllables(lyrics), editable by user. */
  syllableIndex: number;
}
export interface PerformanceScore {
  format: typeof SCORE_KIND;
  version: 1;
  title: string;
  lyrics: string;
  bpm: number;
  source: { name: string; durationSeconds: number; method: "pitch-estimate" | "manual" | "import" };
  notes: PerformanceNote[];
}
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export function blankScore(lyrics = "ॐ नमः शिवाय।"): PerformanceScore {
  return {
    format: SCORE_KIND, version: 1, title: "New physical-voice performance", lyrics, bpm: 90,
    source: { name: "", durationSeconds: 0, method: "manual" },
    notes: Array.from({ length: 8 }, (_, i) => ({
      midi: [60, 62, 64, 65, 67, 65, 64, 60][i], startSeconds: i * 0.55,
      durationSeconds: 0.55, confidence: 1, syllableIndex: i,
    })),
  };
}
export function validateScore(raw: unknown): PerformanceScore {
  if (!raw || typeof raw !== "object") throw Error("Score must be a JSON object");
  const x = raw as Partial<PerformanceScore>;
  if (x.format !== SCORE_KIND || x.version !== 1) throw Error("Unsupported performance score format/version");
  if (typeof x.lyrics !== "string" || x.lyrics.length > 12000) throw Error("Invalid lyric text");
  if (typeof x.title !== "string" || x.title.length > 200) throw Error("Invalid score title");
  if (!finite(x.bpm) || x.bpm < 30 || x.bpm > 250) throw Error("Tempo must be 30–250 BPM");
  if (!Array.isArray(x.notes) || x.notes.length > 1500) throw Error("Score has too many notes");
  if (!x.source || typeof x.source.name !== "string" || x.source.name.length > 255 ||
      !finite(x.source.durationSeconds) || x.source.durationSeconds < 0 || x.source.durationSeconds > 3600 ||
      !["pitch-estimate", "manual", "import"].includes(x.source.method)) throw Error("Invalid source metadata");
  const notes: PerformanceNote[] = [];
  for (let i = 0; i < x.notes.length; i++) {
    const n = x.notes[i] as PerformanceNote;
    if (!n || !finite(n.midi) || n.midi < 24 || n.midi > 108 ||
        !finite(n.startSeconds) || n.startSeconds < 0 || n.startSeconds > 3600 ||
        !finite(n.durationSeconds) || n.durationSeconds < 0.05 || n.durationSeconds > 30 ||
        !finite(n.confidence) || n.confidence < 0 || n.confidence > 1 ||
        !Number.isInteger(n.syllableIndex) || n.syllableIndex < 0 || n.syllableIndex > 20000) {
      throw Error("Invalid note " + (i + 1));
    }
    if (i && n.startSeconds < notes[i - 1].startSeconds) throw Error("Notes must be time-ordered");
    notes.push({ midi: Math.round(n.midi), startSeconds: n.startSeconds, durationSeconds: n.durationSeconds,
      confidence: n.confidence, syllableIndex: n.syllableIndex });
  }
  return {
    format: SCORE_KIND, version: 1, title: x.title, lyrics: x.lyrics, bpm: x.bpm,
    source: { name: x.source.name, durationSeconds: x.source.durationSeconds, method: x.source.method }, notes,
  };
}
export function updateNote(score: PerformanceScore, index: number, patch: Partial<PerformanceNote>): PerformanceScore {
  return validateScore({ ...score, notes: score.notes.map((n, i) => i === index ? { ...n, ...patch } : n) });
}
export function alignEstimatedNotes(notes: Omit<PerformanceNote, "syllableIndex">[], syllables: readonly Syllable[]): PerformanceNote[] {
  const size = syllables.length;
  return notes.map((n, i) => ({
    ...n, syllableIndex: size ? Math.min(size - 1, Math.floor(i * size / Math.max(1, notes.length))) : 0,
  }));
}
/** Each note uses its actual start-to-start interval. A gap is presently held by the previous vowel
 * (NOT a faithful rest); confidence and source timing remain editable. Playback begins after a 350ms
 * pre-roll plus the input's first onset, rather than synthesizing impossible silence notes.
 */
export function toChimeraNotes(score: PerformanceScore, syllables: readonly Syllable[]): {
  notes: SungNote[]; from: number[]; t0: number; heldGapSeconds: number;
} {
  const clean = validateScore(score);
  // AudioWorklet score planning allocates in proportion to note count and duration.
  // Reject hostile or excessively large imported JSON before scheduling acoustic synthesis.
  if (clean.notes.length > 600) throw Error("Maximum 600 notes per live performance; split longer songs");
  if (clean.notes.length && clean.notes.at(-1)!.startSeconds + clean.notes.at(-1)!.durationSeconds - clean.notes[0].startSeconds > 600)
    throw Error("Maximum 10 minutes per live performance; split longer songs");
  const fallback: Syllable = { text: "a", onset: [], nucleus: { ipa: "a" }, coda: [], wordEnd: true, phraseEnd: false };
  let heldGapSeconds = 0;
  const from: number[] = [];
  const notes: SungNote[] = clean.notes.map((n, i) => {
    const next = clean.notes[i + 1];
    const length = next ? next.startSeconds - n.startSeconds : n.durationSeconds;
    if (next && length > n.durationSeconds + 0.04) heldGapSeconds += length - n.durationSeconds;
    const k = syllables.length ? clamp(n.syllableIndex, 0, syllables.length - 1) : 0;
    const base = syllables[k] ?? fallback;
    const held = i > 0 && from[i - 1] === k;
    const syl: Syllable = held
      ? { text: "~", onset: [], nucleus: { ...base.nucleus }, coda: [], melisma: true, wordEnd: false, phraseEnd: false }
      : { ...base, onset: base.onset.map(c => ({ ...c })), nucleus: { ...base.nucleus }, coda: base.coda.map(c => ({ ...c })) };
    from.push(k);
    if (i === clean.notes.length - 1) syl.phraseEnd = true;
    return { midi: n.midi, beats: clamp(length, 0.08, 30) * clean.bpm / 60, syl };
  });
  return { notes, from, t0: 0.35 + Math.min(clean.notes[0]?.startSeconds ?? 0, 30), heldGapSeconds };
}
export function midiLabel(m: number): string {
  const keys = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
  return keys[((Math.round(m) % 12) + 12) % 12] + (Math.floor(Math.round(m) / 12) - 1);
}
