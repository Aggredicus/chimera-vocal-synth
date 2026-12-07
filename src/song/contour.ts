import type { Gesture } from "../wasm/types.ts";
import type { PerformanceScore, PitchPoint } from "./performance.ts";
export interface TimedPitch { t: number; hz: number; confidence: number }
export const MAX_SCHEDULE_GESTURES=4000;
export const hzToMidi=(hz:number)=>69+12*Math.log2(hz/440);
/** Reference in plan time: do not stretch a measured note into the planner's held gaps. */
export function timedContours(score:PerformanceScore,times:readonly [number,number][]):TimedPitch[][]{
  return score.notes.map((n,i)=>{
    const span=times[i]; if(!span||!n.pitchCurve) return [];
    const duration=Math.min(n.durationSeconds,span[1]-span[0]);
    if(!(duration>0))return [];
    return n.pitchCurve.map((p:PitchPoint)=>({t:span[0]+p.at*duration,hz:p.hz,confidence:p.confidence}));
  });
}
/** Complementary cosine ramps are the existing engine's interpolation primitive.
 * The strong pitch-only target overrides most of the ordinary note pitch while leaving
 * consonants, breath and vocal anatomy untouched. Engine's 30 ms tracking remains.
 */
export function contourGestures(curves:readonly TimedPitch[][],base:readonly Gesture[],gaps:readonly [number,number][]=[]):Gesture[]{
  const extra:Gesture[]=[];
  for(const curve of curves){
    for(let i=0;i<curve.length;i++){
      const p=curve[i]!,prev=curve[i-1],next=curve[i+1];
      extra.push({t0:p.t,t1:p.t,
        rampIn:prev? p.t-prev.t:0.012,
        rampOut:next?next.t-p.t:0.012,
        strength:128,targets:{f0:p.hz,vibrato:0},label:"svara contour"});
    }
  }
  // Attenuate clearly unobserved gaps in expressive scores, leaving the next onset margin.
  for(const [a,b] of gaps){
    if(b-a<0.09)continue;
    extra.push({t0:a+0.015,t1:b-0.035,rampIn:0.015,rampOut:0.015,strength:128,targets:{breath:0},label:"contour gap"});
  }
  if(base.length+extra.length>MAX_SCHEDULE_GESTURES)
    throw Error("Contour and phonetics exceed the engine's 4000-gesture limit; split this song into shorter phrases");
  return [...base,...extra];
}
