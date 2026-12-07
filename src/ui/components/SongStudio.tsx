/**
 * Song → CHIMERA: entirely local audio intake, conservative single-pitch estimate,
 * editable note/syllable score, and live physical-voice performance + head video.
 * Never claims to infer words or separate a choir from a mixed recording.
 */
import { useEffect, useRef, useState } from "react";
import { engine } from "../../audio/AudioEngine.ts";
import { canRecord, Clip } from "../../song/record.ts";
import { alignEstimatedNotes, blankScore, midiLabel, toChimeraNotes, updateNote, validateScore,
  type PerformanceScore, type PerformanceNote } from "../../song/performance.ts";
import type { PitchEvent, PitchResponse } from "../../song/pitch.worker.ts";
import { lyricsToSyllables } from "../../wasm/engine.ts";
import { useStore } from "../store.ts";
import { playPerformance, stopSinging, useSing } from "../singing.ts";
import { Chip } from "./Screen.tsx";
import { StemMixer } from "./StemMixer.tsx";
import { KeyboardLauncher } from "./SanskritKeyboard.tsx";
import { useSanskritTextField } from "../sanskritKeyboardBridge.ts";

const MAX_FILE = 80 * 1024 * 1024;
const MAX_SECONDS = 180;
const ANALYSIS_HZ = 11025;
const PAGE_SIZE = 18;
const LIBRARY_KEY = "chimera.svara.songs.v1";
const MAX_SONGS = 24;
function readSongs(): PerformanceScore[] {
  try {
    const raw=localStorage.getItem(LIBRARY_KEY);
    if(!raw || raw.length>2_000_000) return [];
    const parsed:unknown=JSON.parse(raw);
    if(!Array.isArray(parsed)) return [];
    return parsed.slice(0,MAX_SONGS).flatMap(x=>{try{return [validateScore(x)];}catch{return [];}});
  } catch { return []; }
}

function localWavSamples(buf: AudioBuffer): Float32Array {
  const seconds = Math.min(MAX_SECONDS, buf.duration);
  const length = Math.floor(seconds * ANALYSIS_HZ);
  const out = new Float32Array(length);
  const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i));
  for (let i = 0; i < length; i++) {
    const x = i * buf.sampleRate / ANALYSIS_HZ;
    const at = Math.floor(x);
    const frac = x - at;
    let v = 0;
    for (const ch of channels) v += (ch[at] ?? 0) * (1 - frac) + (ch[Math.min(at + 1, ch.length - 1)] ?? 0) * frac;
    out[i] = v / channels.length;
  }
  return out;
}
function download(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fix = (n: number, places = 2) => n.toFixed(places);

export function SongStudio() {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState<PerformanceScore>(() => blankScore());
  const [songs,setSongs]=useState<PerformanceScore[]>(readSongs);
  const [selected,setSelected]=useState("");
  const keyboardField = useSanskritTextField("studio",score.lyrics,(value)=>setScore(prev=>({...prev,lyrics:value})));
  const [reference, setReference] = useState<{ name: string; url: string } | null>(null);
  const [status, setStatus] = useState("Local-only. No files are uploaded.");
  const [progress, setProgress] = useState<number | null>(null);
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<{ name: string; url: string; file: File } | null>(null);
  const worker = useRef<Worker | null>(null);
  const recordingRef = useRef<Clip | null>(null);
  const request = useRef(0);
  const take = useRef(0);
  const playing = useSing(s => s.playing === "imported-score");
  const start = useStore(s => s.start);
  const body = useStore(s => s.body);
  // Expensive Unicode/phonetic analysis is a deliberate operation, never run
  // automatically on every keyboard gesture, note edit or React render.
  const [phonetics, setPhonetics] = useState<{
    source: string; syllables: ReturnType<typeof lyricsToSyllables>; heldGapSeconds: number;
  }>({ source:"", syllables:[], heldGapSeconds:0 });
  const syllables=phonetics.syllables;
  const phoneticsReady=phonetics.source===score.lyrics;
  const calculatePhonetics=()=>{
    try{
      const syllables=lyricsToSyllables(score.lyrics);
      const planned=toChimeraNotes(score,syllables);
      setPhonetics({source:score.lyrics,syllables,heldGapSeconds:planned.heldGapSeconds});
      setStatus("Phonetic preview calculated. It will remain unchanged until you recalculate.");
    }catch(e){setStatus("Phonetic calculation failed: "+String(e));}
  };

  useEffect(()=>{
    const show=()=>setOpen(true);
    window.addEventListener("chimera-open-song-studio",show);
    return ()=>window.removeEventListener("chimera-open-song-studio",show);
  },[]);
  useEffect(() => () => {
    worker.current?.terminate();
    recordingRef.current?.cancel();
  }, []);
  useEffect(() => () => { if (reference) URL.revokeObjectURL(reference.url); }, [reference]);
  useEffect(() => () => { if (clip) URL.revokeObjectURL(clip.url); }, [clip]);

  const stop = () => {
    request.current++; take.current++;
    stopSinging();
    recordingRef.current?.cancel();
    recordingRef.current = null;
    setPending(false); setRecording(false);
  };
  const rememberSong=(candidate:PerformanceScore)=>{
    const clean=validateScore(candidate);
    // Same title replaces the previous revision; imported audio never enters storage.
    const next=[clean,...songs.filter(s=>s.title!==clean.title)].slice(0,MAX_SONGS);
    setSongs(next); setSelected("song:"+clean.title);
    try {
      const json=JSON.stringify(next);
      if(json.length>2_000_000) throw Error("Song library limit reached");
      localStorage.setItem(LIBRARY_KEY,json);
      setStatus("Saved to Songs on this device. Export JSON for a portable copy.");
    } catch {setStatus("Saved for this session only; device storage unavailable or full. Export JSON to keep it.");}
  };
  const chooseSong=(title:string)=>{
    if(!title){setSelected("");return;}
    stop(); worker.current?.terminate(); worker.current=null; setProgress(null);
    setReference(null); setSelected(title); setPage(0); setOpen(true);
    const loaded=title.startsWith("song:")?songs.find(s=>s.title===title.slice(5)):undefined;
    if(loaded){setScore(loaded);setStatus("Loaded "+loaded.title+". Score only; no original audio stored.");}
    else if(title==="__demo__"){setScore(blankScore());setStatus("Loaded editable practice score; not a traditional melody.");}
  };
  const playback = async (record = false) => {
    if (playing || pending) { stop(); return; }
    if (!score.notes.length) { setStatus("No notes available. Load audio or use the demo score."); return; }
    // Actual synthesis prepares the current text once on demand even if its
    // optional preview has not been calculated yet. Never play stale lyrics.
    const token = ++request.current;
    const k = record ? ++take.current : take.current;
    let mine: Clip | null = null;
    setPending(true);
    setStatus(record ? "Preparing voice and video recorder…" : "Preparing CHIMERA airway…");
    try {
      const ready = async () => {
        await start();
        if (!useStore.getState().started) throw Error(useStore.getState().startError ?? "Audio could not start");
        if (record) await engine.quiet();
      };
      const ok = await playPerformance(score, body, ready, record ? {
        onStart: () => {
          const face = () => document.querySelector<HTMLCanvasElement>(".screen.left canvas");
          const stream = engine.recordStream();
          if (token !== request.current || !face() || !stream) throw Error("No active canvas or audio stream");
          mine = recordingRef.current = new Clip(face, stream);
          setRecording(true); setClip(null);
        },
        onEnd: () => {
          const current = mine;
          if (!current || recordingRef.current !== current) return;
          recordingRef.current = null;
          setRecording(false);
          current.stop("svara-chimera-performance").then(file => {
            if (take.current === k) setClip({ file, name: file.name, url: URL.createObjectURL(file) });
          }).catch(e => setStatus("Recording failed: " + String(e)));
        },
        onStop: () => {
          if (mine && recordingRef.current === mine) {
            mine.cancel(); recordingRef.current = null; setRecording(false);
          }
        },
      } : {});
      if (token === request.current) setStatus(ok
        ? "Playing through CHIMERA's physical airway. The head follows the actual vocal tract."
        : "No phonetic events to perform.");
    } catch (e) {
      if (token === request.current) setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      if (token === request.current) setPending(false);
    }
  };
  const analyzeFile = async (file: File) => {
    if (file.size > MAX_FILE) { setStatus("File exceeds 80 MB browser-analysis limit."); return; }
    stop(); setSelected("");
    const token = ++request.current;
    worker.current?.terminate();
    worker.current = null;
    setProgress(0);
    setStatus("Decoding audio locally, then estimating one melody line…");
    try {
      const decoded = await file.arrayBuffer();
      const ctx = new AudioContext();
      let audio: AudioBuffer;
      try { audio = await ctx.decodeAudioData(decoded); } finally { await ctx.close(); }
      if (token !== request.current) return;
      const mono = localWavSamples(audio);
      if (!mono.length) throw Error("No audio samples");
      if (audio.duration > MAX_SECONDS) setStatus("Analyzing the first 180 seconds only. Original audio remains intact.");
      const url = URL.createObjectURL(file);
      setReference({ name: file.name, url });
      const w = new Worker(new URL("../../song/pitch.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      w.onmessage = (event: MessageEvent<PitchResponse>) => {
        const m = event.data;
        if (m.id !== token || token !== request.current) return;
        if (m.type === "progress") setProgress(m.percent);
        else if (m.type === "error") { setStatus("Pitch analysis error: " + m.message); setProgress(null); w.terminate(); worker.current = null; }
        else {
          const estimated: PitchEvent[] = m.notes;
          setScore(prev => validateScore({
            ...prev, title: file.name.replace(/\.[^.]+$/, ""), bpm: prev.bpm,
            source: { name: file.name, durationSeconds: audio.duration, method: "pitch-estimate" },
            notes: alignEstimatedNotes(estimated, lyricsToSyllables(prev.lyrics)),
          }));
          setPage(0); setProgress(null);
          setStatus(estimated.length
            ? estimated.length + " candidate phrases with continuous F0 where available. Enter/verify lyrics and syllables, then Perform."
            : "No stable single voice found. Use demo/manual notes, or upload isolated vocals.");
          w.terminate(); worker.current = null;
        }
      };
      w.onerror = e => { setStatus("Pitch Worker failed: " + e.message); setProgress(null); w.terminate(); worker.current = null; };
      w.postMessage({ id: token, samples: mono, sampleRate: ANALYSIS_HZ }, [mono.buffer]);
    } catch (e) {
      if (token === request.current) { setStatus("Could not decode or analyze audio (try extracting WAV from video): " + String(e)); setProgress(null); }
    }
  };
  const fileChanged = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (f) await analyzeFile(f);
  };
  const scoreChanged = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    if (f.size > 1_000_000) { setStatus("JSON score exceeds 1 MB"); return; }
    try {
      const loaded = validateScore(JSON.parse(await f.text()));
      stop(); worker.current?.terminate(); worker.current=null; setProgress(null); setReference(null); setScore(loaded); setPage(0); rememberSong(loaded);
    } catch (err) { setStatus("Invalid score: " + String(err)); }
  };
  const edit = (i: number, patch: Partial<PerformanceNote>) => {
    try { setScore(updateNote(score, i, patch)); }
    catch (e) { setStatus("Edit rejected: " + String(e)); }
  };
  const transpose = (semitones: number) => {
    try { setScore(prev => validateScore({ ...prev,
      notes: prev.notes.map(n => ({ ...n, midi: n.midi + semitones, ...(n.pitchCurve?{pitchCurve:n.pitchCurve.map(p=>({...p,hz:p.hz*2**(semitones/12)}))}:{}) })) })); }
    catch (e) { setStatus(String(e)); }
  };
  const remove = (i: number) => { setScore(prev => ({ ...prev, notes: prev.notes.filter((_,k) => i !== k) })); };
  const append = () => {
    const last = score.notes.at(-1);
    setScore(prev => validateScore({ ...prev, notes: [...prev.notes, {
      midi: last?.midi ?? 60, startSeconds: +(last ? last.startSeconds + last.durationSeconds : 0).toFixed(3),
      durationSeconds: 0.5, confidence: 1, syllableIndex: Math.max(0, Math.min(syllables.length - 1, (last?.syllableIndex ?? -1) + 1)),
    }]}));
    setPage(Math.floor(score.notes.length / PAGE_SIZE));
  };
  const reassign = () => {
    const text = score.lyrics;
    const calculated=phoneticsReady?syllables:lyricsToSyllables(text);
    if(!phoneticsReady)setPhonetics({source:text,syllables:calculated,heldGapSeconds:0});
    setScore(prev => ({...prev,notes:alignEstimatedNotes(prev.notes,calculated)}));
  };
  const noteRows = score.notes.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const maxPage = Math.max(0, Math.ceil(score.notes.length / PAGE_SIZE) - 1);
  const span = Math.max(1, ...score.notes.map(n => n.startSeconds + n.durationSeconds));
  const contourCount=score.notes.reduce((sum,n)=>sum+(n.pitchCurve?.length??0),0);
  const midis = score.notes.flatMap(n => [n.midi,...(n.pitchCurve??[]).map(p=>69+12*Math.log2(p.hz/440))]);
  const low = Math.min(48, ...midis), high = Math.max(72, ...midis), range = Math.max(1, high - low);
  return (
    <section className="song-studio">
      <button type="button" className="studio-open" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span>{open ? "▾" : "▸"} Song → 3D voice studio</span>
        <small>{open ? "Collapse" : "Upload · detect pitches · edit score · sing · record"}</small>
      </button>
      <div className="studio-toolbar"><label>Songs <select aria-label="Songs" value={selected} onChange={e=>chooseSong(e.target.value)}>
        <option value="">Current / unsaved score</option><option value="__demo__">Svara practice demo</option>
        {songs.map(s=><option key={s.title} value={"song:"+s.title}>{s.title}</option>)}
      </select></label></div>
      {open && <div className="studio-inside">
        <StemMixer />
        <div className="studio-row">
          <label>Song title <input aria-label="Song title" maxLength={200} value={score.title} onChange={e=>setScore(prev=>({...prev,title:e.target.value}))} /></label>
          <Chip toggle={false} disabled={!score.title.trim()} onClick={()=>{try{rememberSong(score);}catch(e){setStatus(String(e));}}}>Save to Songs</Chip>
        </div>
        <div className="studio-toolbar">
          <label className="studio-file">Upload audio or video
            <input type="file" aria-label="Upload reference song audio or video" accept="audio/*,video/*,.wav,.mp3,.flac,.ogg,.m4a,.mp4,.webm,.mov" onChange={e => void fileChanged(e)} />
          </label>
          <label className="studio-file">Import score JSON
            <input type="file" aria-label="Import performance score JSON" accept=".json,application/json" onChange={e => void scoreChanged(e)} />
          </label>
          <Chip toggle={false} onClick={() => chooseSong("__demo__")}>Demo</Chip>
          <Chip toggle={false} onClick={() => download(JSON.stringify(score, null, 2), "svara-performance.json")}>Export JSON</Chip>
        </div>
        {reference && <div className="studio-reference">
          <span title={reference.name}>Reference: {reference.name}</span>
          <audio controls preload="metadata" src={reference.url} aria-label="Locally loaded reference audio" />
        </div>}
        <p className="studio-status" role="status">{status}{progress !== null ? " " + progress + "%" : ""}</p>
        <p className="studio-hint">Offline estimate: one dominant pitch trajectory, including slides and oscillations. This does not identify lyrics, split harmonies, or recover accurate timing from a full mix. No uploads or external models. Measured curves drive the voice; clearing a curve restores ordinary note playback.</p>
        <div className="studio-row">
          <label>Lyrics · Sanskrit / English
            <KeyboardLauncher target="studio" label="अ Compose Sanskrit" />
            <button type="button" className="phonetics-calculate" onClick={calculatePhonetics}
              aria-label="Calculate Song Studio phonetics">Calculate phonetics</button>
            <span className="phonetics-state" aria-live="polite">{phoneticsReady?"Preview ready":"Preview not calculated · editing stays fast"}</span>
            <textarea aria-label="Performance lyrics" rows={2} value={score.lyrics} {...keyboardField}
              onChange={e => setScore(prev => ({ ...prev, lyrics: e.target.value.slice(0, 12000) }))}
              placeholder="Enter lyrics manually; ॐ नमः शिवाय।" />
          </label>
          <label>Tempo (BPM)
            <input type="number" aria-label="Performance tempo" min={30} max={250} value={score.bpm}
              onChange={e => { const n = Number(e.target.value); if (n >= 30 && n <= 250) setScore(prev => ({ ...prev, bpm: n })); }} />
          </label>
        </div>
        <div className="studio-facts">
          {score.notes.length} notes · {contourCount} pitch samples · {syllables.length} syllables · {fix(span,1)} s · estimated timing
          {phoneticsReady && phonetics.heldGapSeconds > 0.15 && " · " + fix(phonetics.heldGapSeconds,1) + (contourCount?" s gaps · approximate breath attenuation":" s silent gaps held (not true rests yet)")}
        </div>
        <div className="studio-roll" role="img" aria-label={"Estimated melody visualization containing " + score.notes.length + " notes"}>
          <svg viewBox="0 0 800 125" preserveAspectRatio="none">
            {[0,1,2,3,4].map(i => <line key={i} x1="0" x2="800" y1={8+i*26} y2={8+i*26} stroke="currentColor" opacity=".13" />)}
            {score.notes.map((n,i) => n.pitchCurve ? <polyline key={i} fill="none" stroke={n.confidence<.6?"#eda66a":"#71e7c9"} strokeWidth="2" points={n.pitchCurve.map(p=>`${8+(n.startSeconds+p.at*n.durationSeconds)/span*775},${6+(high-(69+12*Math.log2(p.hz/440)))/range*105}`).join(" ")} /> : <rect key={i} x={8 + n.startSeconds/span * 775}
              y={6 + (high - n.midi)/range * 105} width={Math.max(2, n.durationSeconds/span*775)} height="5"
              rx="2" fill={n.confidence<.6?"#eda66a":"#71e7c9"} opacity={Math.max(.25,n.confidence)} />)}
          </svg>
        </div>
        <div className="studio-toolbar">
          <Chip toggle={false} onClick={() => transpose(-1)}>−1 semitone</Chip>
          <Chip toggle={false} onClick={() => transpose(1)}>+1 semitone</Chip>
          <Chip toggle={false} onClick={reassign}>Reassign syllables</Chip>
          <Chip toggle={false} onClick={append}>Add note</Chip>
          <Chip toggle={false} onClick={() => playing || pending ? stop() : void playback(false)}>{playing || pending ? "■ Stop" : "▶ Perform with CHIMERA"}</Chip>
          {canRecord() && <Chip toggle={false} onClick={() => recording ? stop() : void playback(true)}>{recording ? "■ Cancel recording" : "● Record head video"}</Chip>}
          {clip && <a className="chip" href={clip.url} download={clip.name}>Save {clip.name.endsWith(".mp4")?"MP4":"WebM"}</a>}
        </div>
        <div className="studio-table-head">
          <strong>Editable note score</strong><span>{page + 1} / {maxPage + 1}</span>
          <Chip toggle={false} disabled={!page} onClick={() => setPage(p => Math.max(0,p-1))}>Previous</Chip>
          <Chip toggle={false} disabled={page >= maxPage} onClick={() => setPage(p => Math.min(maxPage,p+1))}>Next</Chip>
        </div>
        <div className="studio-table-wrap">
          <table className="studio-table">
            <thead><tr><th>#</th><th>Start (s)</th><th>Note</th><th>Hold (s)</th><th>Syllable</th><th>Conf.</th><th /></tr></thead>
            <tbody>{noteRows.map((n,j) => {
              const i = page * PAGE_SIZE + j;
              return <tr key={i}>
                <td>{i+1}</td>
                <td><input aria-label={"Start time note "+(i+1)} type="number" min={0} max={3600} step=".05"
                  value={n.startSeconds} onChange={e => edit(i,{startSeconds:Number(e.target.value)})} /></td>
                <td><input aria-label={"MIDI pitch note "+(i+1)} title={midiLabel(n.midi)} type="number" min={24} max={108} step="1"
                  value={n.midi} onChange={e => edit(i,{midi:Number(e.target.value)})} /></td>
                <td><input aria-label={"Duration note "+(i+1)} type="number" min=".05" max="30" step=".05"
                  value={n.durationSeconds} onChange={e => edit(i,{durationSeconds:Number(e.target.value)})} /></td>
                <td><select aria-label={"Syllable note "+(i+1)} value={syllables.length?Math.min(syllables.length-1,n.syllableIndex):0}
                  onChange={e => edit(i,{syllableIndex:Number(e.target.value)})}>
                  {syllables.length ? syllables.map((s,k) => <option key={k} value={k}>{k+1} · {s.text}</option>) : <option value={0}>a</option>}
                </select></td>
                <td>{Math.round(n.confidence*100)}%{n.pitchCurve && <><br/>{n.pitchCurve.length} pts <button type="button" aria-label={"Clear pitch curve note "+(i+1)} onClick={()=>edit(i,{pitchCurve:undefined})}>Clear</button></>}</td>
                <td><button type="button" aria-label={"Remove note "+(i+1)} onClick={() => remove(i)}>×</button></td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="studio-hint">Performance uses the CHIMERA Rust/WASM vocal tract. The uploaded recording is only a reference; the synthesized voice and animated head are generated from this editable score. Exported JSON contains no audio.</p>
      </div>}
    </section>
  );
}
