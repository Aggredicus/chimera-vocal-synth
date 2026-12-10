import { useState, type PointerEvent } from "react";
import { ORNAMENTS, preset, getOrnament, setOrnament, centsAt, type OrnamentId, type OrnamentSettings } from "../ornaments.ts";

export function OrnamentPanel() {
  const [s, setS] = useState(getOrnament);
  const [draft, setDraft] = useState(() => getOrnament().points.join(", "));
  const [error, setError] = useState("");
  const change = (next: OrnamentSettings) => { setS(next); setOrnament(next); setError(""); };
  const patch = (v: Partial<OrnamentSettings>) => change({ ...s, ...v });
  const select = (id: OrnamentId) => {
    const next = preset(id);
    change(next);
    setDraft(next.points.join(", "));
  };
  const custom = () => {
    const points = Array.from({ length: 17 }, (_, i) =>
      i === 16 ? 0 : +(centsAt(s, i / 16) / Math.max(1, s.depth)).toFixed(3));
    change({ ...s, id: "custom", depth: s.depth || 200, cycles: 1, direction: 1, points });
    setDraft(points.join(", "));
  };
  const draw = (e: PointerEvent<SVGSVGElement>) => {
    if (s.id !== "custom") return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    const y = Math.max(-1, Math.min(1, 1 - 2 * (e.clientY - r.top) / r.height));
    const points = [...getOrnament().points];
    const i = Math.round(x * (points.length - 1));
    points[i] = i === points.length - 1 ? 0 : +y.toFixed(3);
    patch({ points });
    setDraft(points.join(", "));
  };
  const applyPoints = () => {
    const parts = draft.split(/[\s,]+/).filter(Boolean);
    const points = parts.map(Number);
    if (points.length < 2 || points.length > 48 || points.some(v => !Number.isFinite(v) || Math.abs(v) > 1)) {
      setError("Enter 2–48 numbers between −1 and +1."); return;
    }
    points[points.length - 1] = 0;
    patch({ points }); setDraft(points.join(", "));
  };
  const path = Array.from({ length: 193 }, (_, i) =>
    (i === 0 ? "M" : "L") + (i / 192 * 320).toFixed(2) + " " +
    (60 - (i === 192 ? 0 : centsAt(s, i / 192)) / Math.max(1, s.depth) * 54).toFixed(2)).join(" ");
  return (
    <details className="ornament-panel">
      <summary>Vocal ornamentation · {ORNAMENTS[s.id].name}</summary>
      <div className="ornament-inner">
        <label>Pitch contour
          <select value={s.id} onChange={e => select(e.target.value as OrnamentId)}>
            {Object.entries(ORNAMENTS).map(([id, p]) => <option key={id} value={id}>{p.name}</option>)}
          </select>
        </label>
        <svg viewBox="0 0 320 120" preserveAspectRatio="none" role="img" aria-label="Target pitch contour, time from left to right and pitch offset from bottom to top"
          style={{ width: "100%", height: 120, touchAction: s.id === "custom" ? "none" : "auto", background: "#171f26", cursor: s.id === "custom" ? "crosshair" : "default" }}
          onPointerDown={e => { if (s.id === "custom") { e.currentTarget.setPointerCapture(e.pointerId); draw(e); } }}
          onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) draw(e); }}>
          {[6, 33, 60, 87, 114].map(y => <line key={y} x1="0" x2="320" y1={y} y2={y} stroke="#819099" opacity={y === 60 ? .8 : .25} strokeDasharray={y === 60 ? undefined : "4 4"} />)}
          <path d={path} fill="none" stroke="#8ddbc3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <small>Target ±{s.depth} cents · {s.ms} ms · center = written note. Actual pitch is smoothed by the vocal engine.</small>
        <div className="ornament-controls">
          <label>Depth · {s.depth} cents<input type="range" min="0" max="1200" step="5" value={s.depth} onChange={e => patch({ depth: +e.target.value })} /></label>
          <label>Duration · {s.ms} ms<input type="range" min="120" max="3000" step="10" value={s.ms} onChange={e => patch({ ms: +e.target.value })} /></label>
          <label>Cycles · {s.cycles}<input type="range" min="1" max="8" step="1" value={s.cycles} onChange={e => patch({ cycles: +e.target.value })} /></label>
          <label>Direction<select value={s.direction} onChange={e => patch({ direction: e.target.value === "-1" ? -1 : 1 })}><option value="1">Original</option><option value="-1">Inverted</option></select></label>
          <label>Interpolation<select value={s.smooth ? "smooth" : "linear"} onChange={e => patch({ smooth: e.target.value === "smooth" })}><option value="smooth">Smooth</option><option value="linear">Linear</option></select></label>
        </div>
        <div className="ornament-buttons"><button type="button" onClick={custom}>Edit a copy</button><button type="button" onClick={() => select(s.id)}>Reset contour</button><button type="button" onClick={() => select("none")}>Plain / off</button></div>
        {s.id === "custom" && <>
          <small>Draw on the graph or type normalized points. The final point returns to zero. For a fall at the end, put the dip just before the final point.</small>
          <label>Custom points (−1 to +1)<textarea rows={3} value={draft} onChange={e => setDraft(e.target.value)} /></label>
          <button type="button" onClick={applyPoints}>Apply points</button>
          {error && <p role="alert">{error}</p>}
        </>}
        <small>Play the Sing keyboard or perform a song. Changes apply to new notes or the next song; short vowels may stay plain. These are experimental pitch-only approximations, not rāga-specific prescriptions.</small>
      </div>
    </details>
  );
}
