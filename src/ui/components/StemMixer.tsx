import { useEffect,useRef,useState } from "react";

const TRACKS=["Vocal","Sitar","Residual"] as const;
type Track=typeof TRACKS[number];
type Clip={name:string;buffer:AudioBuffer};
type Run={ctx:AudioContext;sources:AudioBufferSourceNode[];gains:GainNode[];start:number;end:number};
const LIMIT=30*1024*1024;

export function StemMixer(){
  const [clips,setClips]=useState<Partial<Record<Track,Clip>>>({});
  const [levels,setLevels]=useState([1,1,0]);
  const [playing,setPlaying]=useState(false);
  const [status,setStatus]=useState("Import separated WAV stems with the same time origin.");
  const [loading,setLoading]=useState(false);
  const run=useRef<Run|null>(null);
  const generation=useRef(0);
  const alive=useRef(true);
  const stop=()=>{
    generation.current++;
    const old=run.current;run.current=null;
    if(old){for(const src of old.sources){try{src.stop();}catch{/* already ended */}src.disconnect();}void old.ctx.close().catch(()=>{});}
    if(alive.current){setPlaying(false);setLoading(false);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;stop();};},[]);
  useEffect(()=>{const r=run.current;if(r)r.gains.forEach((gain,i)=>gain.gain.setTargetAtTime(levels[i]??0,r.ctx.currentTime,.015));},[levels]);
  const load=async(track:Track,file:File)=>{
    stop();const token=generation.current;
    if(file.size>LIMIT){setStatus("Stem exceeds 30 MB; split the recording.");return;}
    let ctx:AudioContext|undefined;
    setLoading(true);
    try{
      ctx=new AudioContext();
      const buffer=await ctx.decodeAudioData(await file.arrayBuffer());
      if(buffer.duration>60||buffer.duration<.1)throw Error("Use stems between 0.1 and 60 seconds.");
      if(!alive.current||token!==generation.current)return;
      setClips(prev=>({...prev,[track]:{name:file.name,buffer}}));
      setStatus(track+" loaded locally. Playback uses the original audio, not CHIMERA synthesis.");
    }catch(e){if(alive.current&&token===generation.current)setStatus(String(e));}
    finally{if(ctx)void ctx.close().catch(()=>{});if(alive.current&&token===generation.current)setLoading(false);}
  };
  const play=async()=>{
    stop();const token=generation.current;
    if(!Object.keys(clips).length)return;
    let ctx:AudioContext|undefined;
    try{
      ctx=new AudioContext();
      setLoading(true);
      await ctx.resume();
      if(!alive.current||token!==generation.current){void ctx.close().catch(()=>{});return;}
      const start=ctx.currentTime+.06;
      const sources:AudioBufferSourceNode[]=[];
      const gains:GainNode[]=[];
      let duration=0;
      for(const [i,track] of TRACKS.entries()){
        const gain=ctx.createGain();gain.gain.value=levels[i];gain.connect(ctx.destination);gains.push(gain);
        const clip=clips[track];if(!clip)continue;
        const src=ctx.createBufferSource();src.buffer=clip.buffer;src.connect(gain);sources.push(src);
        duration=Math.max(duration,clip.buffer.duration);
      }
      const current:Run={ctx,sources,gains,start,end:start+duration};run.current=current;
      let ended=0;
      for(const src of sources){src.onended=()=>{if(++ended===sources.length&&run.current===current)stop();};src.start(start);}
      setPlaying(true);setLoading(false);setStatus("Playing stems on one audio clock. Adjust levels or choose a solo.");
    }catch(e){if(ctx&&ctx.state!=="closed")void ctx.close().catch(()=>{});if(alive.current&&token===generation.current){stop();setStatus(String(e));}}
  };
  return <section className="studio-row" aria-label="Separated audio mixer" style={{display:"flex",flexDirection:"column",gap:8}}>
    <strong>Voice / sitar stems</strong>
    <small>Local synchronized audio audition. Import previously separated stems; this mixer does not separate or resynthesize audio.</small>
    {TRACKS.map((track,i)=><div key={track} style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8}}>
      <label>{track} WAV <input type="file" accept=".wav,audio/wav,audio/*" disabled={loading||playing} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void load(track,f);}}/></label>
      <small>{clips[track]?.name??"Not loaded"}</small>
      <label>{track} level <input type="range" min="0" max="1" step=".01" value={levels[i]} onChange={e=>setLevels(prev=>prev.map((v,k)=>k===i?Number(e.target.value):v))}/></label>
      <button type="button" onClick={()=>setLevels(TRACKS.map((_,k)=>k===i?1:0))}>Solo {track}</button>
    </div>)}
    <div className="studio-toolbar">
      <button type="button" disabled={loading||!Object.keys(clips).length} onClick={()=>playing?stop():void play()}>{playing?"Stop stems":"Play stems"}</button>
      <button type="button" onClick={()=>setLevels([1,1,0])}>Voice + sitar</button>
      <button type="button" onClick={()=>setLevels([1,1,1])}>All stems</button>
    </div>
    <p role="status">{status}</p>
  </section>;
}
