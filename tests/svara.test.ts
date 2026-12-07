import { expect, test } from "bun:test";
import { lengthY, relativeLength, svaraAt, midiHz, SVARAS } from "../src/song/svara.ts";
test("Sa, Pa and octave use physical inverse-frequency length",()=>{
  expect(svaraAt(0,50,"just").length).toBe(1);
  expect(svaraAt(7,50,"just").length).toBeCloseTo(2/3,12);
  expect(svaraAt(12,50,"just").length).toBe(0.5);
  expect(svaraAt(-12,50,"just").length).toBe(2);
});
test("grid is linear in length, not semitones",()=>{
  const bottom=50, top=62, h=300;
  expect(lengthY(bottom,50,bottom,top,h)).toBeCloseTo(300,12);
  expect(lengthY(top,50,bottom,top,h)).toBeCloseTo(0,12);
  const pa=svaraAt(7,50,"just");
  expect(lengthY(pa.midi,50,bottom,top,h)).toBeCloseTo(100,10);
  expect(relativeLength(pa.midi,50)).toBeCloseTo(2/3,12);
});
test("reference pitches are monotone in either tuning and octave",()=>{
  for(const tuning of ["just","equal"] as const)
    for(let i=-24;i<24;i++){
      const a=svaraAt(i,50,tuning),b=svaraAt(i+1,50,tuning);
      expect(b.midi).toBeGreaterThan(a.midi);
      expect(b.length).toBeLessThan(a.length);
      expect(midiHz(a.midi)/midiHz(50)).toBeCloseTo(a.ratio,10);
    }
  expect(SVARAS).toHaveLength(12);
});
test("equal-tempered reference matches MIDI and tonic changes preserve geometry",()=>{
  expect(svaraAt(7,57,"equal").midi).toBeCloseTo(64,12);
  expect(lengthY(57,50,50,62,200)).toBeCloseTo(lengthY(64,57,57,69,200),12);
});
