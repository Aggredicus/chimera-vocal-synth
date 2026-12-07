import { useRef, useState } from "react";
import { lengthY, midiHz, svaraAt, type SvaraTuning } from "../../song/svara.ts";
import { usePhosphor } from "../usePhosphor.ts";
import { engine } from "../../audio/AudioEngine.ts";
import { useStore } from "../store.ts";
import { roll, tickSinging } from "../singing.ts";
import { TEXT, V } from "../colors.ts";
import { beam, beamPts, label, labelWidth, seg, type Pt } from "../render/vector.ts";
import { nearestBody } from "../body.ts";

/** pixels per second of voice time */
const SPEED = 96;
/** the "now" line, as a fraction of the width: the rest shows what is coming */
const NOW_AT = 0.7;
/** semitones shown */
const SPAN = 25;
const BLACK = [1, 3, 6, 8, 10];
const NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const KEY_CENTRE: Record<string, number> = { male: 54, female: 66, child: 70 };

const hzToMidi = (f: number) => 69 + 12 * Math.log2(f / 440);

/**
 * Scrolling piano roll for Sing mode: the notes asked for (green frames, with their syllables)
 * and the pitch the vocal folds actually produced (an amber trace with the onsets, glides and
 * vibrato), on the vector display.
 */
export function PianoRoll() {
  const [axis, setAxis] = useState<"svara" | "piano">("svara");
  const [tonic, setTonic] = useState(50);
  const [tuning, setTuning] = useState<SvaraTuning>("just");
  const st = useRef({ centre: NaN, trace: [] as { t: number; m: number; v: number }[], lastClock: -1 });
  const ref = usePhosphor(({ ctx, w, h, dt }) => {
    tickSinging();
    const s = st.current;
    const body = useStore.getState().body;
    const tele = engine.latest?.t;
    const clock = engine.voiceClock() ?? 0;
    // sung pitch, sampled as telemetry arrives
    if (tele && tele.clock !== s.lastClock) {
      s.lastClock = tele.clock;
      s.trace.push({ t: tele.clock, m: tele.f0 > 20 ? hzToMidi(tele.f0) : NaN, v: tele.voicing });
      const cut = tele.clock - (w * NOW_AT) / SPEED - 1;
      while (s.trace.length && s.trace[0].t < cut) s.trace.shift();
    }
    const left = axis === "svara" ? 82 : 34;
    const tLeft = clock - ((w - left) * NOW_AT) / SPEED, tRight = clock + ((w - left) * (1 - NOW_AT)) / SPEED;
    const x = (t: number) => left + (t - tLeft) * SPEED;
    // follow the notes on screen (slowly), else rest on the keyboard's middle
    let lo = Infinity, hi = -Infinity;
    for (const n of roll.notes) {
      if ((n.t1 ?? clock) < tLeft || n.t0 > tRight) continue;
      lo = Math.min(lo, n.midi);
      hi = Math.max(hi, n.midi);
    }
    const want = lo <= hi ? (lo + hi) / 2 : KEY_CENTRE[nearestBody(body)];
    if (!Number.isFinite(s.centre)) s.centre = want;
    s.centre += (want - s.centre) * (1 - Math.exp(-dt / 0.6));
    const bottom = s.centre - SPAN / 2;
    const top = 6;
    const rowH = (h - top - 4) / SPAN;
    const y = (m: number) => axis === "svara"
      ? top + lengthY(m, tonic, bottom, bottom + SPAN, Math.max(1,h-top-4))
      : h - 4 - (m - bottom + 0.5) * rowH;

    // rows: a line at each C (named), dotted lines through the black keys
    if (axis === "svara") {
      let lastY = -Infinity;
      // High notes have smaller lengths; draw in visual order, suppress overlapping labels only.
      for (let i = Math.ceil(bottom + SPAN - tonic)+1; i >= Math.floor(bottom-tonic)-1; i--) {
        const n=svaraAt(i,tonic,tuning), yc=y(n.midi);
        if(yc<top || yc>h-4) continue;
        const root=i%12===0;
        seg(ctx,left,yc,w,yc,root?V.green:V.frame,root?1.3:0.7,{alpha:root?0.85:0.65});
        if(yc-lastY>=12){
          label(ctx,`${n.name}${n.octave===0?"":n.octave>0?`+${n.octave}`:n.octave}  ${n.length.toFixed(3)}`,4,yc+3,{size:9,color:root?V.green:TEXT.secondary,ls:0});
          lastY=yc;
        }
      }
    } else {
    const dotted = new Path2D();
    for (let m = Math.floor(bottom) - 1; m <= Math.ceil(bottom + SPAN) + 1; m++) {
      const pc = ((m % 12) + 12) % 12;
      const yc = y(m);
      if (yc < top || yc > h) continue;
      if (BLACK.includes(pc)) {
        dotted.moveTo(left, yc);
        dotted.lineTo(w, yc);
      }
      if (pc === 0) {
        seg(ctx, left, yc + rowH / 2, w, yc + rowH / 2, V.frame, 1);
        // a C row at the very foot of the roll would be cut by its edge: its name waits until it's in
        if (yc + 5 <= h) label(ctx, `${NAMES[pc]}${Math.floor(m / 12) - 1}`, 6, yc + 3, { size: 9, color: TEXT.secondary, ls: 0.1 });
      }
    }
    beam(ctx, dotted, V.frame, 1, { dash: [1, 5] });
    }

    // notes
    const barH = axis === "svara" ? 5 : Math.max(4, rowH - 3);
    for (const n of roll.notes) {
      const t1 = n.t1 ?? clock;
      if (t1 < tLeft || n.t0 > tRight) continue;
      const x0 = Math.max(left, x(n.t0)), x1 = Math.max(x0 + 3, x(t1));
      const yc = y(n.midi);
      const live = n.t0 <= clock && clock <= t1;
      const future = n.t0 > clock;
      const r = new Path2D();
      r.rect(x0, yc - barH / 2, x1 - x0, barH);
      if (live) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = "rgba(91, 227, 129, 0.12)";
        ctx.fill(r);
        ctx.restore();
      }
      beam(ctx, r, V.green, live ? 1.6 : 1.2, { alpha: n.curve ? 0.2 : live ? 1 : future ? 0.38 : 0.62, hot: live });
      if(n.curve){
        const pts:Pt[]=n.curve.filter(p=>p.t<=t1+0.02).map(p=>[x(p.t),y(hzToMidi(p.hz))]);
        ctx.save(); ctx.beginPath(); ctx.rect(left,top,Math.max(0,w-left),Math.max(0,h-top)); ctx.clip();
        if(pts.length>1)beamPts(ctx,pts,V.green,1.8,{hot:live});
        ctx.restore();
      }
      if (n.text && n.text !== "~") {
        const target = Math.round(n.midi-tonic);
        const svara = svaraAt(target,tonic,tuning);
        const suffix = svara.octave===0?"":svara.octave>0?`+${svara.octave}`:String(svara.octave);
        const text = axis==="svara" ? `${svara.name}${suffix} · ${n.text}` : n.text.toUpperCase();
        const o = { size: 10, color: live ? V.white : TEXT.secondary, ls: 0.12, alpha: future ? 0.6 : 1 };
        // a tune's coming syllables scroll in from the right edge, cut by it until they're in
        label(ctx, text, x0 + 1, yc - barH / 2 - 4, { ...o, moving: x0 + 1 + labelWidth(ctx, text, o) > w });
      }
    }

    // the pitch actually sung
    let run: Pt[] = [];
    const flush = () => {
      if (run.length > 1) beamPts(ctx, run, V.amber, 1.5, { hot: true });
      run = [];
    };
    for (const p of s.trace) {
      if (!(p.v > 0.3) || !Number.isFinite(p.m) || p.t < tLeft) {
        flush();
        continue;
      }
      run.push([x(p.t), y(p.m)]);
    }
    flush();

    // now
    const xn = left + (w - left) * NOW_AT;
    seg(ctx, xn, top, xn, h, V.white, 1, { dash: [3, 4], alpha: 0.6 });
  });
  return <div style={{display:"flex",flexDirection:"column",minHeight:0,flex:1}}>
    <div style={{display:"flex",flexWrap:"wrap",gap:8,alignItems:"center",padding:"4px 6px"}}>
      <label>Scale <select value={axis} onChange={e=>setAxis(e.target.value==="piano"?"piano":"svara")}><option value="svara">Svara · string length</option><option value="piano">Piano · semitones</option></select></label>
      {axis==="svara" && <><label>Sa <select value={tonic} onChange={e=>setTonic(Number(e.target.value))}>{Array.from({length:37},(_,i)=>i+36).map(m=><option key={m} value={m}>{NAMES[m%12]}{Math.floor(m/12)-1} · {midiHz(m).toFixed(1)} Hz</option>)}</select></label><label>Reference <select value={tuning} onChange={e=>setTuning(e.target.value==="equal"?"equal":"just")}><option value="just">5-limit ratios</option><option value="equal">12-TET</option></select></label><small>L / L(Sa) · green = target contour · amber = actual voice</small></>}
    </div>
    <canvas ref={ref} className="instrument-canvas roll-canvas" style={{flex:1,minHeight:140}} aria-label="Live scrolling pitch, score syllables, and actual voice on the selected scale" />
  </div>;
}
