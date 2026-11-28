/** Main-thread speech planning: text/IPA → phrases → gestural plan → worklet. */
import type { BodyMix } from "../wasm/types.ts";
import { EnglishG2P, type Phrase } from "../wasm/engine.ts";
import { tokenizeIpa } from "../wasm/engine.ts";
import { planPhrases, type Plan, type Segment } from "../wasm/engine.ts";
import { lyricsToSyllables } from "../wasm/engine.ts";
import { engine } from "../audio/AudioEngine.ts";
import type { Gesture } from "../wasm/types.ts";
import { ipaPhraseTexts } from "./skipped.ts";
import { wordSpans, type WordSpan } from "./words.ts";

export const g2p = new EnglishG2P();

export interface SpokenPlan {
  plan: Plan;
  /** worklet-clock offset of the plan's time 0 (set when the worklet confirms) */
  offset: number | null;
  id: number;
  transcription: string;
  /** each word's span in the plan */
  words: WordSpan[];
}

let current: SpokenPlan | null = null;
/** the plan a stop cut short: its words are no longer being said */
let cutId = -1;
/** Invalidates text/dictionary loads that complete after Stop or a mode switch. */
let speechRevision = 0;
engine.onReset(() => {
  ++speechRevision;
  current = null;
  cutId = -1;
  for (const l of listeners) l(null);
});
const listeners = new Set<(p: SpokenPlan | null) => void>();
engine.onPlanned((m) => {
  if (current && m.id === current.id) {
    current = { ...current, offset: m.t0 };
    for (const l of listeners) l(current);
  }
});

export function onPlan(l: (p: SpokenPlan | null) => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function currentPlan(): SpokenPlan | null {
  return current;
}

export function ipaToPhrases(text: string): Phrase[] {
  return ipaPhraseTexts(text).map((p) => ({ segments: tokenizeIpa(p), intonation: "statement" as const, pause: 0.3, words: [] }));
}

export function transcribe(phrases: { segments: Segment[]; intonation?: string }[]): string {
  return phrases.map((p) => p.segments.map((s) => (s.stress === 1 ? "ˈ" : s.stress === 2 ? "ˌ" : "") + s.ipa + (s.wordEnd ? " " : "")).join("").trim() + (p.intonation === "question" ? "?" : "")).join(" | ");
}

export function speakPhrases(phrases: { segments: Segment[]; intonation?: "statement" | "question" | "flat"; pause?: number; words?: string[] }[], o: { body: BodyMix; rate: number; f0: number }): SpokenPlan {
  ++speechRevision;
  const plan = planPhrases(phrases, { body: o.body, t0: 0, rate: o.rate, f0: o.f0 });
  const id = engine.schedule({ gestures: plan.gestures.map((g: Gesture) => ({ ...g, targets: { ...g.targets } })), segments: plan.segments, end: plan.end });
  current = { plan, offset: null, id, transcription: transcribe(phrases), words: wordSpans(phrases, plan) };
  for (const l of listeners) l(current);
  return current;
}

/** Sanskrit and mixed Devanagari/Latin lyrics use CHIMERA's native language router.
 * Convert its syllables to sequential speech segments. Speech and singing then use the same
 * phoneme feature flags and physical airway; no Svara Lab PCM oscillator is used. */
export function scriptPhrases(text: string): Phrase[] {
  const syllables = lyricsToSyllables(text);
  const phrases: Phrase[] = [];
  let segments: Segment[] = [];
  let words: string[] = [];
  let word = "";
  const finish = () => {
    if (segments.length) {
      phrases.push({ segments, intonation: "statement", pause: 0.26, words });
      segments = [];
      words = [];
    }
  };
  for (const syl of syllables) {
    const phones = [...syl.onset, syl.nucleus, ...syl.coda].map((s) => ({ ...s }));
    if (!phones.length) continue;
    if (syl.melisma) continue; // a melisma is a note extension, not an extra spoken syllable
    word += syl.text;
    if (syl.wordEnd) {
      phones[phones.length - 1].wordEnd = true;
      words.push(word);
      word = "";
    }
    segments.push(...phones);
    if (syl.phraseEnd) {
      if (word) { words.push(word); word = ""; }
      finish();
    }
  }
  if (word) words.push(word);
  finish();
  return phrases;
}

/** A slow or offline dictionary fetch must never disable the Speak button. The native
 * grapheme-to-phoneme fallback still works while the optional dictionary downloads. */
async function warmDictionaryBriefly(ms=1200): Promise<void> {
  if (g2p.loaded) return;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      g2p.load().then(()=>{},()=>{}),
      new Promise<void>(resolve=>{timeout=setTimeout(resolve,ms)}),
    ]);
  } finally {
    if(timeout!==undefined)clearTimeout(timeout);
  }
}

export async function speakText(text: string, o: { ipa: boolean; body: BodyMix; rate: number; f0: number }): Promise<SpokenPlan | null> {
  if (!text.trim()) return null;
  const revision = ++speechRevision;
  let phrases: Phrase[];
  if (o.ipa) phrases = ipaToPhrases(text);
  else if (/[\u0900-\u097F]/u.test(text)) {
    // Pure Devanagari does not require the English dictionary. Waiting for a large
    // optional download on slow/mobile connections made Sanskrit Speak appear dead.
    if (/[A-Za-z]/u.test(text)) await warmDictionaryBriefly();
    phrases = scriptPhrases(text);
  } else {
    await warmDictionaryBriefly();
    phrases = g2p.toPhrases(text);
  }
  if (revision !== speechRevision || !phrases.length) return null;
  return speakPhrases(phrases, o);
}

export function stopSpeaking(): void {
  ++speechRevision;
  engine.stopSpeech();
  if (current) cutId = current.id;
}

/** Whether an utterance is sounding: scheduled (or waiting for the worklet) and not over or stopped. */
export function speakingNow(): boolean {
  const p = current;
  if (!p || p.id === cutId) return false;
  const t = engine.voiceClock();
  if (p.offset === null || t === null) return true;
  return t - p.offset < p.plan.end;
}

/** The word being spoken now (null between words and once the speech is over or stopped). */
export function spokenWordNow(): { key: string; text: string } | null {
  const p = current;
  const t = engine.voiceClock();
  if (!p || p.offset === null || t === null || p.id === cutId) return null;
  const pt = t - p.offset;
  const i = p.words.findIndex((w) => pt >= w.t0 && pt < w.t1 + 0.05);
  return i < 0 ? null : { key: `${p.id}:${i}`, text: p.words[i].text };
}
