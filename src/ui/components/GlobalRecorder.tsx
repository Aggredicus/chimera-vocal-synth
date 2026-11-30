/** Universal (Play / Speak / Sing / Beatbox) user-invoked head and audio recorder.
 * Uses the exact same visual canvas and protected audio tap as the Song recorder.
 * Never starts a performance automatically, and never uploads captured media.
 */
import { useEffect, useRef, useState } from "react";
import { canRecord, Clip, recording } from "../../song/record.ts";
import { engine } from "../../audio/AudioEngine.ts";
import { useStore } from "../store.ts";

export function GlobalRecorder() {
  const start=useStore(s=>s.start);
  const [active,setActive]=useState(false);
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState("");
  const [file,setFile]=useState<{url:string;name:string}|null>(null);
  const owner=useRef<Clip|null>(null);
  const ticket=useRef(0);
  useEffect(()=>{
    const unsub=engine.onReset(()=>{
      ticket.current++;
      owner.current?.cancel(); owner.current=null;
      setActive(false);setBusy(false);setStatus("Audio restarted; recording cancelled safely.");
    });
    return ()=>{
      unsub();ticket.current++;
      owner.current?.cancel();owner.current=null;
    };
  },[]);
  useEffect(()=>()=>{if(file)URL.revokeObjectURL(file.url)},[file]);
  const begin=async()=>{
    if(busy||active)return;
    if(recording.owner){setStatus("Another recording is active. Stop it before recording this view.");return;}
    const id=++ticket.current;
    setBusy(true);setStatus("Preparing head video…");
    try {
      await start();
      if(ticket.current!==id)return;
      if(!engine.running)throw Error("Audio session is not running; use Restart audio.");
      const stream=engine.recordStream();
      const canvas=()=>document.querySelector<HTMLCanvasElement>(".screen.left canvas");
      if(!stream||!canvas())throw Error("Head visualization or audio tap is not available.");
      if(recording.owner)throw Error("A recording is already active.");
      const take=new Clip(canvas,stream);
      owner.current=take;setActive(true);
      setFile(null);setStatus("Recording this view; switch modes freely, then tap Stop.");
    }catch(e){if(ticket.current===id)setStatus("Recording failed: "+String(e))}
    finally{if(ticket.current===id)setBusy(false)}
  };
  const finish=async()=>{
    if(!owner.current||busy)return;
    const id=++ticket.current;
    const take=owner.current;owner.current=null;
    setActive(false);setBusy(true);
    try {
      const result=await take.stop("chimera-head-session");
      if(ticket.current!==id)return;
      const url=URL.createObjectURL(result);
      setFile({url,name:result.name});setStatus("Head video ready — Save it locally.");
    }catch(e){if(ticket.current===id)setStatus("Video could not be saved: "+String(e))}
    finally{if(ticket.current===id)setBusy(false)}
  };
  return <div className="global-recorder" role="group" aria-label="Video recording available in every voice mode">
    {canRecord()?
      <button type="button" className={active?"global-recorder-stop":"global-recorder-start"}
        disabled={busy} aria-label={active?"Stop recording current view":"Record current view"}
        onClick={()=>void(active?finish():begin())}>
        {busy?"Preparing…":active?"■ Stop recording":"● Record"}
      </button>:
      <span className="global-recorder-unavailable" title="This browser does not support canvas and audio MediaRecorder">Video unavailable</span>}
    {file&&<a className="global-recorder-save" href={file.url} download={file.name}
      aria-label="Save recorded head video">Save video</a>}
    {status&&<span className="global-recorder-status" role="status" title={status}>{status}</span>}
  </div>;
}
