import type { Gesture, PlannedSegment } from "../wasm/types.ts";

/** Relative pitch curves, not claims of a canonical rāga or gharānā performance. */
export const ORNAMENTS = {
  none: { name: "Plain", depth: 0, ms: 600, cycles: 1, points: [0, 0] },
  meend: { name: "Meend", depth: 200, ms: 550, cycles: 1, points: [-1, -.95, -.72, -.28, -.05, 0] },
  kan: { name: "Kan Swar", depth: 100, ms: 180, cycles: 1, points: [1, .9, .15, 0, 0] },
  khatka: { name: "Khatka", depth: 200, ms: 300, cycles: 1, points: [0, 1, -.65, .55, 0, 0] },
  andolan: { name: "Andolan", depth: 100, ms: 1200, cycles: 2, points: [0, -1, 0] },
  gamak: { name: "Gamak", depth: 250, ms: 850, cycles: 4, points: [0, 1, 0, -1, 0] },
  murki: { name: "Murki", depth: 150, ms: 320, cycles: 1, points: [0, .8, 0, -.5, .3, 0] },
  scoop: { name: "Scoop", depth: 100, ms: 240, cycles: 1, points: [-1, -.5, 0, 0] },
  fall: { name: "Fall and return", depth: 200, ms: 450, cycles: 1, points: [0, 0, -.2, -1, 0] },
  trill: { name: "Trill", depth: 100, ms: 1000, cycles: 5, points: [0, 0, 1, 1, 0] },
  custom: { name: "Custom curve", depth: 200, ms: 800, cycles: 1, points: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
} as const;

export type OrnamentId = keyof typeof ORNAMENTS;
export interface OrnamentSettings {
  id: OrnamentId;
  depth: number;
  ms: number;
  cycles: number;
  direction: 1 | -1;
  smooth: boolean;
  points: readonly number[];
}
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export function preset(id: OrnamentId): OrnamentSettings {
  const p = ORNAMENTS[id];
  return { id, depth: p.depth, ms: p.ms, cycles: p.cycles, direction: 1, smooth: id !== "khatka" && id !== "trill", points: [...p.points] };
}
let current = preset("none");
export const getOrnament = () => current;
export function setOrnament(value: OrnamentSettings) { current = value; }

/** Evaluate normalized contour in cents. Repeats are continuous for closed curves.
 * A nonclosed custom curve is connected back to its start between repeats. */
export function centsAt(s: OrnamentSettings, u: number): number {
  if (s.id === "none" || !Number.isFinite(u)) return 0;
  const points = s.points;
  if (points.length < 2) return 0;
  const cycles = clamp(Math.round(s.cycles), 1, 8);
  const end = clamp(u, 0, 1);
  const phase = end === 1 ? 1 : (end * cycles) % 1;
  const p = phase * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(p));
  const f = p - i;
  const mix = s.smooth ? f * f * (3 - 2 * f) : f;
  // Fade the endpoints of nonclosed cycles to zero at their repeat boundary.
  const shape = points[i] * (1 - mix) + points[i + 1] * mix;
  const taper = cycles > 1 ? Math.min(1, phase * 16, (1 - phase) * 16) : 1;
  return clamp(shape, -1, 1) * clamp(s.depth, 0, 1200) * s.direction * taper;
}

/** Turn the vowel's original F0 gesture into overlapping cosine-ramped pitch targets.
 * All other gestures, timings, tags, and the engine ABI remain unchanged. The worklet
 * accepts at most 4000 gestures; never displace original phonetics to fit ornaments.
 * Live keys have a 30-second held vowel; the curve runs once, then settles. */
export function ornamentGestures(
  gestures: Gesture[], settings: OrnamentSettings, segments?: PlannedSegment[],
): Gesture[] {
  if (settings.id === "none" || settings.depth === 0 || gestures.length >= 4000) return gestures;
  let extra = 4000 - gestures.length;
  const result: Gesture[] = [];
  for (const g of gestures) {
    const hz = g.targets.f0;
    const span = g.t1 - g.t0;
    const vowel = segments
      ? segments.some(v => v.kind === "vowel" && Math.abs(v.t0 - g.t0) < .001)
      : span > 2; // live held vowel / melisma; skip onset and coda pitch
    if (g.label !== "pitch" || !vowel || typeof hz !== "number" || !Number.isFinite(hz)
      || Object.keys(g.targets).length !== 1 || span < .12 || extra < 4) {
      result.push(g); continue;
    }
    const duration = Math.min(span, clamp(settings.ms, 120, 3000) / 1000);
    const n = Math.min(48, extra, Math.max(6, Math.ceil(duration / .025)));
    const step = duration / n;
    const hasTail = span - duration > .001;
    const cross = Math.min(.012, step * .65, hasTail ? span - duration : Infinity);
    // Last target is the original pitch: settle smoothly even for custom curves.
    for (let i = 0; i < n; i++) {
      const t0 = g.t0 + step * i;
      const t1 = g.t0 + step * (i + 1);
      const last = i === n - 1 && !hasTail;
      const cents = i === n - 1 ? 0 : centsAt(settings, i / (n - 1));
      result.push({ ...g,
        t0: i === 0 ? g.t0 : t0 + cross / 2,
        t1: last ? g.t1 : t1 - cross / 2,
        rampIn: i === 0 ? g.rampIn : cross,
        rampOut: last ? g.rampOut : cross,
        targets: { f0: clamp(hz * 2 ** (cents / 1200), 40, 1100) },
      });
    }
    if (hasTail) result.push({ ...g, t0: g.t0 + duration + cross / 2, rampIn: cross, targets: { f0: hz } });
    extra -= n - 1 + Number(hasTail);
  }
  return result;
}
