/** Independent MIT-compatible Svara two-thumb keyboard model.
 * Interaction/specification reference: Aggredicus/Svara-Lab studio v1.8, GPL-3.0.
 * No source code, styles, artwork or implementation copied from that project.
 * The Sanskrit glyphs/phonetic vargas are language data, not protected expression.
 */
export type VoiceTextTarget = "speak" | "sing" | "studio";
export type KeyKind = "consonant" | "vowel" | "literal";
export type Direction = "center" | "up" | "right" | "down" | "left";
export type GlyphGroup = { center: string; up: string; right: string; down: string; left: string; explanation: string };
export type Caret = { start: number; end: number };
export type TextChange = { text: string; caret: Caret };

export const TARGET_NAMES: Record<VoiceTextTarget, string> = {
  speak: "Speak · voice", sing: "Sing · lyrics", studio: "Song Studio · lyrics",
};

/** Four-column varga families per thumb; two display rows and a utility row. */
export const CONSONANTS: readonly GlyphGroup[] = [
  { center:"क", up:"ख", right:"ग", down:"घ", left:"ङ", explanation:"Velars · ka kha ga gha ṅa" },
  { center:"च", up:"छ", right:"ज", down:"झ", left:"ञ", explanation:"Palatals · ca cha ja jha ña" },
  { center:"ट", up:"ठ", right:"ड", down:"ढ", left:"ण", explanation:"Retroflex · ṭa ṭha ḍa ḍha ṇa" },
  { center:"त", up:"थ", right:"द", down:"ध", left:"न", explanation:"Dental · ta tha da dha na" },
  { center:"प", up:"फ", right:"ब", down:"भ", left:"म", explanation:"Labials · pa pha ba bha ma" },
  { center:"य", up:"र", right:"ल", down:"व", left:"ळ", explanation:"Approximants · ya ra la va ḷa" },
  { center:"श", up:"ष", right:"स", down:"ह", left:"क्ष", explanation:"Sibilants · śa ṣa sa ha kṣa" },
  { center:"ज्ञ", up:"त्र", right:"श्र", down:"ङ", left:"ऽ", explanation:"Conjuncts · jña tra śra; avagraha" },
];
export const VOWELS: readonly GlyphGroup[] = [
  { center:"अ", up:"आ", right:"अं", down:"अः", left:"अँ", explanation:"a ā aṃ aḥ ã" },
  { center:"इ", up:"ई", right:"इं", down:"इः", left:"इँ", explanation:"i ī iṃ iḥ ĩ" },
  { center:"उ", up:"ऊ", right:"उं", down:"उः", left:"उँ", explanation:"u ū uṃ uḥ ũ" },
  { center:"ऋ", up:"ॠ", right:"ऋं", down:"ऋः", left:"ऋँ", explanation:"ṛ ṝ ṛṃ ṛḥ ṛ̃" },
  { center:"ऌ", up:"ॡ", right:"ऌं", down:"ऌः", left:"ऌँ", explanation:"ḷ ḹ ḷṃ ḷḥ ḷ̃" },
  { center:"ए", up:"ऐ", right:"एं", down:"एः", left:"एँ", explanation:"e ai eṃ eḥ ẽ" },
  { center:"ओ", up:"औ", right:"ओं", down:"ओः", left:"ओँ", explanation:"o au oṃ oḥ õ" },
];
const MATRAs: Readonly<Record<string, string>> = {
  "अ":"", "आ":"ा", "इ":"ि", "ई":"ी", "उ":"ु", "ऊ":"ू",
  "ऋ":"ृ", "ॠ":"ॄ", "ऌ":"ॢ", "ॡ":"ॣ", "ए":"े", "ऐ":"ै", "ओ":"ो", "औ":"ौ",
};
const VOWEL_HEADS = Object.keys(MATRAs).sort((a,b) => b.length - a.length);
const DEV_CONSONANT = /[क-हक़-य़ळ]$/u;
const VIRAMA = "्";
const COMBINING = /^[\u0900-\u0903]/u;

/** A directional gesture commits the glyph visually shown in its cell. */
export function keyChoice(group: GlyphGroup, direction: Direction): string { return group[direction]; }
export function flickDirection(dx: number, dy: number, threshold = 19): Direction {
  if (Math.hypot(dx,dy) < threshold) return "center";
  return Math.abs(dx)>Math.abs(dy) ? (dx>0?"right":"left") : (dy<0?"up":"down");
}
export function caretClamp(text: string, range: Caret): Caret {
  const n = text.length;
  const a = Math.max(0,Math.min(n,Math.trunc(range.start)));
  const b = Math.max(0,Math.min(n,Math.trunc(range.end)));
  return {start:Math.min(a,b),end:Math.max(a,b)};
}
/** Devanagari insertions are caret-aware. A dependent vowel becomes a mātrā after
 * a consonant; an intervening virāma is removed (क् + आ => का). Else it remains
 * an independent vowel. Anusvāra/visarga/candrabindu stay attached to that vowel.
 */
export function insertGlyph(text: string, range: Caret, glyph: string, kind: KeyKind, maxLength = 12000): TextChange {
  const sel=caretClamp(text,range);
  let head=text.slice(0,sel.start), tail=text.slice(sel.end), part=glyph;
  if(kind==="vowel") {
    const vowel=VOWEL_HEADS.find(v=>part.startsWith(v));
    if(vowel){
      const prev=head.endsWith(VIRAMA)?head.slice(0,-1):head;
      if(DEV_CONSONANT.test(prev)) {
        head=prev;
        part=MATRAs[vowel]+part.slice(vowel.length);
      }
    }
  }
  // Never allow a dangling join on arbitrary Latin text or after an existing vowel sign.
  if(part===VIRAMA && !DEV_CONSONANT.test(head)) return {text,caret:sel};
  if(COMBINING.test(part)&&!head) return {text,caret:sel};
  const next=(head+part+tail).slice(0,maxLength);
  const p=Math.min(next.length,head.length+part.length);
  return {text:next,caret:{start:p,end:p}};
}
function boundaries(text: string): number[] {
  const out=[0];
  const IntlWithSegmenter=Intl as typeof Intl & {Segmenter?: new (locales:string, options:{granularity:"grapheme"}) =>
    {segment:(s:string)=>Iterable<{index:number;segment:string}>}};
  if(IntlWithSegmenter.Segmenter) {
    for(const bit of new IntlWithSegmenter.Segmenter("sa",{granularity:"grapheme"}).segment(text))
      out.push(bit.index+bit.segment.length);
  } else {
    let offset=0; for(const ch of Array.from(text)){offset+=ch.length;out.push(offset);}
  }
  if(out.at(-1)!==text.length)out.push(text.length);
  return out;
}
export function moveCaret(text: string, range: Caret, amount:-1|1): Caret {
  const r=caretClamp(text,range);
  if(r.start!==r.end) {const p=amount<0?r.start:r.end;return {start:p,end:p};}
  const cut=boundaries(text);
  const at=amount<0 ? [...cut].reverse().find(n=>n<r.start) : cut.find(n=>n>r.end);
  const p=at??(amount<0?0:text.length);
  return {start:p,end:p};
}
export function deleteGrapheme(text: string, range: Caret): TextChange {
  let {start,end}=caretClamp(text,range);
  if(start===end && start>0){
    const cut=boundaries(text);
    start=[...cut].reverse().find(n=>n<start)??0;
  }
  return {text:text.slice(0,start)+text.slice(end),caret:{start,end:start}};
}
