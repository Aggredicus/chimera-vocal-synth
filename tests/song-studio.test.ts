import { describe, test, expect } from "bun:test";
import { blankScore, validateScore, alignEstimatedNotes, toChimeraNotes, updateNote, midiLabel } from "../src/song/performance.ts";
import { estimateMonophonicPitch } from "../src/song/pitch.worker.ts";
import type { Syllable } from "../src/wasm/types.ts";

const SYLS: Syllable[] = [
  { text: "न", onset: [{ ipa: "n̪" }], nucleus: { ipa: "ɐ" }, coda: [], wordEnd: false, phraseEnd: false },
  { text: "मः", onset: [{ ipa: "m" }], nucleus: { ipa: "ɐ" }, coda: [{ipa:"h"}], wordEnd: true, phraseEnd: true },
];

describe("Local imported performance scores", () => {
  test("versioned round trip is JSON-only and safe", () => {
    const score = validateScore(blankScore("नमः"));
    expect(score.format).toBe("svara-chimera-score");
    const text = JSON.stringify(score);
    expect(text.includes("data:audio")).toBe(false);
    expect(validateScore(JSON.parse(text))).toEqual(score);
    expect(midiLabel(60)).toBe("C4");
  });
  test("invalid formats, unsafe numbers and out-of-order notes are rejected", () => {
    expect(() => validateScore({format:"bad",version:1})).toThrow();
    const score=blankScore();
    expect(() => validateScore({...score,bpm:NaN})).toThrow();
    expect(() => validateScore({...score,notes:[{...score.notes[0],midi:999}]})).toThrow();
    expect(() => validateScore({...score,notes:[{...score.notes[1]},{...score.notes[0]}]})).toThrow();
    expect(() => validateScore({...score,notes:Array.from({length:1501},()=>score.notes[0])})).toThrow();
  });
  test("syllable assignment, melismas and note time conversion", () => {
    const base=blankScore("नमः");
    const notes=alignEstimatedNotes([
      {midi:60,startSeconds:0,durationSeconds:.5,confidence:.8},
      {midi:64,startSeconds:.5,durationSeconds:.5,confidence:.9},
      {midi:67,startSeconds:1.1,durationSeconds:.4,confidence:.85},
    ],SYLS);
    expect(notes.map(n=>n.syllableIndex)).toEqual([0,0,1]);
    const prepared=toChimeraNotes(validateScore({...base,bpm:120,notes}),SYLS);
    expect(prepared.notes).toHaveLength(3);
    expect(prepared.notes[0].syl.onset[0].ipa).toBe("n̪");
    expect(prepared.notes[1].syl.melisma).toBe(true);
    expect(prepared.notes[1].syl.onset).toHaveLength(0);
    expect(prepared.notes[2].syl.coda[0].ipa).toBe("h");
    expect(prepared.notes[0].beats).toBeCloseTo(1);
    expect(prepared.heldGapSeconds).toBeGreaterThan(.09);
    expect(prepared.notes[2].syl.phraseEnd).toBe(true);
    expect(updateNote({...base,notes},0,{midi:62}).notes[0].midi).toBe(62);
  });
  test("oversized scores cannot exhaust live WASM planning",()=>{
    const original=blankScore();
    const longNotes=Array.from({length:601},(_,i)=>({
      midi:60,startSeconds:i*0.2,durationSeconds:0.2,confidence:1,syllableIndex:0
    }));
    expect(()=>toChimeraNotes(validateScore({...original,notes:longNotes}),SYLS)).toThrow("Maximum 600 notes");
    const hugeGap=[
      {midi:60,startSeconds:0,durationSeconds:0.5,confidence:1,syllableIndex:0},
      {midi:62,startSeconds:900,durationSeconds:0.5,confidence:1,syllableIndex:1}
    ];
    expect(()=>toChimeraNotes(validateScore({...original,notes:hugeGap}),SYLS)).toThrow("Maximum 10 minutes");
  });
  test("fallback when no lyrics preserves note pitch",()=>{
    const score=validateScore({...blankScore(""),lyrics:""});
    const out=toChimeraNotes(score,[]);
    expect(out.notes[0].syl.nucleus.ipa).toBe("a");
    expect(out.notes[0].midi).toBe(60);
  });
});

describe("Offline YIN-style dominant-pitch tracking",()=>{
  test("silent audio returns no hallucinated notes",()=>{
    const samples=new Float32Array(11025*2);
    expect(estimateMonophonicPitch(samples,11025)).toEqual([]);
  });
  test("two synthetic sustained notes are extracted without an ASR dependency",()=>{
    const sr=11025, dur=1.3, count=Math.ceil(dur*sr);
    const samples=new Float32Array(count*2);
    for(let k=0;k<2;k++)for(let i=0;i<count;i++){
      const hz=k===0?220:329.6276;
      samples[k*count+i]=.35*Math.sin(2*Math.PI*hz*i/sr);
    }
    const result=estimateMonophonicPitch(samples,sr);
    expect(result.some(n=>Math.abs(n.midi-57)<=1)).toBe(true);
    expect(result.some(n=>Math.abs(n.midi-64)<=1)).toBe(true);
    expect(result.every(n=>n.durationSeconds>0&&n.confidence>=0&&n.confidence<=1)).toBe(true);
  });
});
