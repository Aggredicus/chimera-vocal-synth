/* Offline, single-pitch candidate extraction for a *mostly isolated lead vocal*.
 * Runs in a Worker to avoid blocking the singing UI. No network or model downloads.
 * Inspired by YIN's cumulative-normalized difference, not a polyphonic transcriber.
 */
import type { PitchPoint } from "./performance.ts";
export interface PitchEvent {
  pitchCurve?: PitchPoint[];
  midi: number;
  startSeconds: number;
  durationSeconds: number;
  confidence: number;
}
export interface PitchRequest { id: number; samples: Float32Array; sampleRate: number }
export type PitchResponse =
  | { type: "progress"; id: number; percent: number }
  | { type: "result"; id: number; notes: PitchEvent[]; analyzedSeconds: number; quality: string }
  | { type: "error"; id: number; message: string };

export function estimateMonophonicPitch(samples: Float32Array, sampleRate: number,
  progress?: (fraction: number) => void): PitchEvent[] {
  if (!(samples instanceof Float32Array) || !Number.isFinite(sampleRate) || sampleRate < 4000 || sampleRate > 48000) throw Error("Invalid signal");
  if (!samples.length) return [];
  const frameSize = 768;
  const hop = Math.max(128, Math.round(sampleRate * 0.025));
  const lowLag = Math.ceil(sampleRate / 800);
  const highLag = Math.floor(sampleRate / 80);
  const usable = frameSize - highLag - 1;
  const frames: { start: number; pitch: number | null; clarity: number; level: number }[] = [];
  const totalFrames = Math.max(0, Math.floor((samples.length - frameSize) / hop));
  const maxFrames = Math.min(totalFrames, 7200);
  const diffs = new Float64Array(highLag + 1);
  let peak = 0;
  // First scan local RMS so near-silent frames do not generate arbitrary musical pitches.
  for (let i = 0; i < maxFrames; i++) {
    let power = 0;
    const start = i * hop;
    for (let j = 0; j < frameSize; j += 4) {
      const v = samples[start + j];
      power += v * v;
    }
    const level = Math.sqrt(power / (frameSize / 4));
    peak = Math.max(peak, level);
    frames.push({ start: start / sampleRate, pitch: null, clarity: 0, level });
  }
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    if (f.level < Math.max(0.008, peak * 0.13)) continue;
    const offset = i * hop;
    let cumulative = 0, choice = -1, best = 1;
    for (let tau = 1; tau <= highLag; tau++) {
      let d = 0;
      for (let j = 0; j < usable; j++) {
        const delta = samples[offset + j] - samples[offset + j + tau];
        d += delta * delta;
      }
      diffs[tau] = d;
      cumulative += d;
      if (tau >= lowLag && cumulative > 1e-10) {
        const cmnd = d * tau / cumulative;
        if (cmnd < best) { best = cmnd; choice = tau; }
        diffs[tau] = cmnd;
      }
    }
    // First local minimum below the clarity threshold, then parabolic sub-sample refinement.
    for(let tau=lowLag+1;tau<highLag;tau++){
      if(diffs[tau]<0.16 && diffs[tau]<=diffs[tau-1] && diffs[tau]<=diffs[tau+1]){choice=tau;best=diffs[tau];break;}
    }
    if (choice >= lowLag && best <= 0.27) {
      const a=diffs[choice-1], c=diffs[choice+1], d=2*(a-2*best+c);
      const shift=choice>lowLag&&choice<highLag&&Math.abs(d)>1e-9?Math.max(-.5,Math.min(.5,(a-c)/d)):0;
      const hz = sampleRate / (choice+shift);
      const midi = 69 + 12 * Math.log2(hz / 440);
      if (midi >= 24 && midi <= 108 && Number.isFinite(midi)) {
        f.pitch = midi;
        f.clarity = Math.max(0, Math.min(1, 1 - best));
      }
    }
    if (i % 100 === 0) progress?.(i / Math.max(1, frames.length));
  }
  // Median-of-three prevents one-frame octave errors from splitting notes.
  const raw = frames.map(f => f.pitch);
  for (let i = 1; i + 1 < frames.length; i++) {
    if (raw[i - 1] !== null && raw[i] !== null && raw[i + 1] !== null) {
      const trio = [raw[i - 1]!, raw[i]!, raw[i + 1]!].sort((a, b) => a - b);
      frames[i].pitch = trio[1];
    }
  }
  const notes: PitchEvent[] = [];
  let start = -1, current = 0, scores: number[] = [], silent = 0;
  let points:{t:number;hz:number;confidence:number}[]=[];
  let budget=2400;
  const capture=(f:typeof frames[number])=>{if(f.pitch!==null) points.push({t:f.start,hz:440*2**((f.pitch-69)/12),confidence:f.clarity});};
  const emit = (end: number) => {
    if (start < 0) return;
    const duration = end - start;
    if (duration >= 0.075 && notes.length < 1500) {
      const count=Math.min(points.length,512,budget);
      const selected=count>=2?Array.from({length:count},(_,k)=>points[Math.round(k*(points.length-1)/(count-1))]!):[];
      const pitchCurve=selected.map(p=>({at:+Math.min(1,(p.t-start)/duration).toFixed(6),hz:+p.hz.toFixed(3),confidence:+p.confidence.toFixed(3)}));
      budget-=pitchCurve.length;
      notes.push({ midi: Math.round(current), startSeconds: +start.toFixed(3), durationSeconds: +duration.toFixed(3),
        confidence: +Math.min(1, scores.reduce((a,b)=>a+b,0) / Math.max(1,scores.length)).toFixed(3), ...(pitchCurve.length>=2?{pitchCurve}:{}) });
    }
    start = -1; scores = []; silent = 0;points=[];
  };
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i], p = f.pitch === null ? null : Math.round(f.pitch);
    if (p === null) {
      if (start >= 0) {
        silent++;
        if (silent >= 2) emit(f.start);
      }
      continue;
    }
    if (start < 0) { start = f.start; current = p; scores = [f.clarity]; silent = 0; capture(f); continue; }
    if (Math.abs(p - current) > 3 || f.start-start>=2.5) {
      emit(f.start); start = f.start; current = p; scores = [f.clarity]; silent = 0; capture(f);
    } else {
      scores.push(f.clarity); silent = 0; capture(f);
    }
  }
  emit(frames.length ? frames[frames.length - 1].start + hop / sampleRate : 0);
  progress?.(1);
  return notes;
}

if (typeof self !== "undefined" && typeof (self as unknown as Worker).postMessage === "function" &&
    typeof document === "undefined") {
  self.onmessage = (e: MessageEvent<PitchRequest>) => {
    const { id, samples, sampleRate } = e.data;
    try {
      const notes = estimateMonophonicPitch(samples, sampleRate, f =>
        self.postMessage({ type: "progress", id, percent: Math.round(f * 100) } satisfies PitchResponse));
      self.postMessage({ type: "result", id, notes, analyzedSeconds: samples.length / sampleRate,
        quality: "Continuous dominant-pitch estimate; polyphony, accompaniment and lyrics are not recovered" } satisfies PitchResponse);
    } catch (err) {
      self.postMessage({ type: "error", id, message: err instanceof Error ? err.message : String(err) } satisfies PitchResponse);
    }
  };
}
