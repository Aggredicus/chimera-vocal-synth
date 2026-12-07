import { expect,test } from "bun:test";
import { blankScore,validateScore,updateNote } from "../src/song/performance.ts";
import { contourGestures,timedContours,MAX_SCHEDULE_GESTURES } from "../src/song/contour.ts";
import { estimateMonophonicPitch } from "../src/song/pitch.worker.ts";
const curve=[{at:0,hz:146.83,confidence:.9},{at:.5,hz:220,confidence:.8},{at:1,hz:146.83,confidence:.9}];
const score=()=>validateScore({...blankScore("आ"),notes:[{midi:50,startSeconds:0,durationSeconds:1,confidence:.9,syllableIndex:0,pitchCurve:curve}]});
test("legacy scores and exact frequency values survive validation",()=>{
  expect(validateScore(blankScore()).notes[0].pitchCurve).toBeUndefined();
  expect(score().notes[0].pitchCurve).toEqual(curve);
  expect(validateScore(JSON.parse(JSON.stringify(score())))).toEqual(score());
});
test("transpose preserves slide ratios; duration edits preserve normalized samples",()=>{
  const shifted=updateNote(score(),0,{midi:62,durationSeconds:2});
  expect(shifted.notes[0].pitchCurve?.[1].hz).toBe(440);
  expect(shifted.notes[0].pitchCurve?.[1].at).toBe(.5);
  expect(updateNote(shifted,0,{pitchCurve:undefined}).notes[0].pitchCurve).toBeUndefined();
});
test("invalid, unordered, unbounded and non-finite curve data rejected",()=>{
  for(const bad of [[{at:0,hz:NaN,confidence:1},curve[1]],[curve[1],curve[0]],[{at:0,hz:5000,confidence:1},curve[1]],[{at:0,hz:100,confidence:2},curve[1]]]){
    expect(()=>validateScore({...score(),notes:[{...score().notes[0],pitchCurve:bad}]})).toThrow();
  }
});
test("continuous control uses complementary ramps and plan clock, not held gap",()=>{
  const timed=timedContours(score(),[[3,5]]);
  expect(timed[0].map(p=>p.t)).toEqual([3,3.5,4]);
  const g=contourGestures(timed,[],[[4,5]]);
  expect(g[0].rampOut).toBe(.5);
  expect(g[1].rampIn).toBe(.5);
  expect(g[1].targets.f0).toBe(220);
  expect(g[1].targets.vibrato).toBe(0);
  expect(g.at(-1)?.targets.breath).toBe(0);
  expect(()=>contourGestures(timed,Array(MAX_SCHEDULE_GESTURES).fill(g[0]))).toThrow();
});
test("local pitch estimation retains a non-integer pitch contour for isolated synthetic input",()=>{
  const fs=11025, n=fs*2, data=new Float32Array(n);
  let phase=0;
  for(let i=0;i<n;i++){const f=150+20*Math.sin(2*Math.PI*i/fs*1.2);phase+=2*Math.PI*f/fs;data[i]=.2*Math.sin(phase);}
  const result=estimateMonophonicPitch(data,fs);
  const points=result.flatMap(n=>n.pitchCurve??[]);
  expect(points.length).toBeGreaterThan(30);
  expect(Math.max(...points.map(p=>p.hz))-Math.min(...points.map(p=>p.hz))).toBeGreaterThan(20);
});
