/** One explicit 5-limit reference tuning, not a universal rāga intonation. */
export const SVARAS = [
  { name:"Sa", devanagari:"सा", ratio:1 },
  { name:"re", devanagari:"रे॒", ratio:16/15 },
  { name:"Re", devanagari:"रे", ratio:9/8 },
  { name:"ga", devanagari:"ग॒", ratio:6/5 },
  { name:"Ga", devanagari:"ग", ratio:5/4 },
  { name:"Ma", devanagari:"म", ratio:4/3 },
  { name:"Mā", devanagari:"म॑", ratio:45/32 },
  { name:"Pa", devanagari:"प", ratio:3/2 },
  { name:"dha", devanagari:"ध॒", ratio:8/5 },
  { name:"Dha", devanagari:"ध", ratio:5/3 },
  { name:"ni", devanagari:"नि॒", ratio:9/5 },
  { name:"Ni", devanagari:"नि", ratio:15/8 },
] as const;
export type SvaraTuning = "just" | "equal";
export const midiHz = (m:number) => 440 * 2**((m-69)/12);
export const relativeLength = (m:number, tonic:number) => 2**((tonic-m)/12);
export function svaraAt(step:number, tonic:number, tuning:SvaraTuning) {
  const index = ((step % 12)+12)%12;
  const octave = Math.floor(step/12);
  const ratio = (tuning==="just" ? SVARAS[index]!.ratio : 2**(index/12))*2**octave;
  return { ...SVARAS[index]!, octave, ratio, length:1/ratio, midi:tonic+12*Math.log2(ratio) };
}
/** Pixel coordinate linear in vibrating length (not frequency or cents). */
export function lengthY(m:number, tonic:number, bottom:number, top:number, height:number) {
  const long=relativeLength(bottom,tonic), short=relativeLength(top,tonic);
  return height*(relativeLength(m,tonic)-short)/(long-short);
}
