import { describe, expect, test } from "bun:test";
import { ORNAMENTS, preset, centsAt, ornamentGestures } from "../src/ui/ornaments.ts";
import type { Gesture, PlannedSegment } from "../src/wasm/types.ts";

const pitch: Gesture = { t0: .2, t1: 30.2, rampIn: .05, rampOut: .06, strength: 6, label: "pitch", tag: 3, targets: { f0: 220 } };
const jaw: Gesture = { ...pitch, label: "vowel", tag: 2, targets: { jaw: .5 } };

describe("vocal ornamentation", () => {
  test("off preserves original plans exactly", () => {
    const original = [jaw, pitch];
    expect(ornamentGestures(original, preset("none"))).toBe(original);
    expect(ornamentGestures(original, { ...preset("meend"), depth: 0 })).toBe(original);
  });
  test("every preset is bounded and produces finite pitch with release tags", () => {
    for (const id of Object.keys(ORNAMENTS) as (keyof typeof ORNAMENTS)[]) {
      const s = preset(id);
      for (let i = 0; i <= 100; i++) {
        const c = centsAt(s, i / 100);
        expect(Number.isFinite(c)).toBe(true);
        expect(Math.abs(c)).toBeLessThanOrEqual(s.depth);
      }
      const gs = ornamentGestures([jaw, pitch], s);
      expect(gs[0]).toBe(jaw);
      expect(gs.at(-1)?.t1).toBe(pitch.t1);
      expect(gs.at(-1)?.targets.f0).toBe(220);
      for (const g of gs.slice(1)) {
        expect(g.tag).toBe(3);
        expect(g.t1).toBeGreaterThanOrEqual(g.t0);
        expect(g.targets.f0!).toBeGreaterThanOrEqual(40);
        expect(g.targets.f0!).toBeLessThanOrEqual(1100);
      }
    }
  });
  test("meend begins below and ends at written pitch; inverse starts above", () => {
    const s = preset("meend");
    expect(centsAt(s, 0)).toBe(-200);
    expect(centsAt(s, 1)).toBe(0);
    const gs = ornamentGestures([pitch], s);
    expect(gs[0].targets.f0!).toBeCloseTo(220 * 2 ** (-200 / 1200), 6);
    expect(ornamentGestures([pitch], { ...s, direction: -1 })[0].targets.f0!).toBeGreaterThan(220);
  });
  test("song ornamentation targets only vowels and respects note length", () => {
    const consonant = { ...pitch, t0: 0, t1: .2, tag: undefined };
    const vowel = { ...pitch, t1: .45, tag: undefined };
    const segments: PlannedSegment[] = [
      { ipa: "m", kind: "nasal", t0: 0, t1: .2 },
      { ipa: "a", kind: "vowel", t0: .2, t1: .45 },
    ];
    const gs = ornamentGestures([consonant, vowel], preset("gamak"), segments);
    expect(gs[0]).toBe(consonant);
    expect(gs.length).toBeGreaterThan(2);
    expect(gs.at(-1)?.t1).toBe(.45);
  });
  test("near capacity keeps all original non-pitch gestures", () => {
    const original = [...Array.from({ length: 3994 }, () => jaw), pitch];
    const gs = ornamentGestures(original, preset("gamak"));
    expect(gs.length).toBeLessThanOrEqual(4000);
    expect(gs.slice(0, 3994).every(g => g === jaw)).toBe(true);
    expect(gs.at(-1)?.targets.f0).toBe(220);
  });
  test("very short residual tail cannot create inverted interval", () => {
    const vowel = { ...pitch, t1: .502 };
    const gs = ornamentGestures([vowel], { ...preset("meend"), ms: 300 },
      [{ ipa: "a", kind: "vowel", t0: .2, t1: .502 }]);
    expect(gs.every(g => g.t1 >= g.t0)).toBe(true);
  });
});
