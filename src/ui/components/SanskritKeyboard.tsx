/** Compact, two-thumb Sanskrit text board for every CHIMERA speech/song textarea.
 * Independently authored UI based on the user's approved Svara Lab screenshot/spec.
 * No Svara Lab GPL implementation was copied. The CHIMERA DSP remains untouched.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useStore } from "../store.ts";
import { caretClamp, CONSONANTS, VOWELS, deleteGrapheme, flickDirection, insertGlyph, keyChoice, moveCaret,
  TARGET_NAMES, type Caret, type Direction, type GlyphGroup, type KeyKind, type VoiceTextTarget } from "../sanskritKeyboardModel.ts";
import { keyboardInputMode, listenBoard, openSanskritBoard, readSanskritCaret, readSanskritField,
  writeSanskritField } from "../sanskritKeyboardBridge.ts";
import "./SanskritKeyboard.css";

type Ink = { ticket:number; value:string; kind:KeyKind } | null;
type Gesture = { ticket:number; id:number; startX:number; startY:number; at:number; group:GlyphGroup; kind:KeyKind };
type Choice = { gesture:Gesture; x:number; y:number; active:Direction };
type UndoFrame = { text:string; range:Caret };
const TARGETS:VoiceTextTarget[]=["speak","sing","studio"];
const directions:Direction[]=["up","left","center","right","down"];
const STORAGE_KEY="chimera-svara-board-layout-v1";

function readLayout() {
  try {
    const s=JSON.parse(localStorage.getItem(STORAGE_KEY)??"null");
    if(s && typeof s==="object") return {
      pinned:s.pinned!==false, folded:s.folded===true, locked:s.locked===true,
      device:s.device===true,
    };
  }catch{ /* private/offline storage unavailable */ }
  return {pinned:true,folded:false,locked:false,device:false};
}
function showGlyph(g:GlyphGroup,d:Direction) {return keyChoice(g,d);}
export function KeyboardLauncher({target,label="अ Keyboard"}:{target:VoiceTextTarget;label?:string}) {
  return <button className="svara-kb-launch-inline" type="button" onClick={()=>openSanskritBoard(target)}
    aria-label={"Open Sanskrit keyboard for "+TARGET_NAMES[target]}>{label}</button>;
}
export function SanskritKeyboard() {
  const mode=useStore(s=>s.mode);
  const setMode=useStore(s=>s.setMode);
  const [layout,setLayout]=useState(readLayout);
  const [visible,setVisible]=useState(false);
  const [target,setTarget]=useState<VoiceTextTarget>("sing");
  const [preview,setPreview]=useState("");
  const [caret,setCaret]=useState<Caret>({start:0,end:0});
  const [message,setMessage]=useState("Tap a center glyph or flick to its visible variant.");
  const [tools,setTools]=useState(false);
  const [paste,setPaste]=useState(false);
  const [pasteText,setPasteText]=useState("");
  const [choice,setChoice]=useState<Choice|null>(null);
  const [position,setPosition]=useState<{left:number;top:number}|null>(null);
  const panel=useRef<HTMLElement>(null);
  const moving=useRef<{id:number;x:number;y:number;left:number;top:number}|null>(null);
  const gestures=useRef(new Map<number,Gesture>());
  const ticket=useRef(0),nextTicket=useRef(0);
  const completions=useRef(new Map<number,Ink>());
  const drafts=useRef<Record<VoiceTextTarget,string>>({speak:"",sing:"",studio:""});
  const undo=useRef<Record<VoiceTextTarget,UndoFrame[]>>({speak:[],sing:[],studio:[]});
  const openRef=useRef(visible);openRef.current=visible;
  const choiceRef=useRef(choice);choiceRef.current=choice;

  const refresh=(key:VoiceTextTarget)=>{
    const value=readSanskritField(key)??drafts.current[key];
    drafts.current[key]=value;
    setPreview(value);
    setCaret(caretClamp(value,readSanskritCaret(key)));
  };
  const go=(key:VoiceTextTarget)=>{
    setTarget(key);refresh(key);setTools(false);setChoice(null);
    if(key==="speak" && mode!=="speak")setMode("speak");
    else if(key!=="speak" && mode!=="sing")setMode("sing");
    if(key==="studio") requestAnimationFrame(() =>
      window.dispatchEvent(new Event("chimera-open-song-studio")));
  };
  useEffect(()=>listenBoard(e=>{
    if(e.kind==="open") {
      setVisible(true);
      go(e.target??(mode==="speak"?"speak":"sing"));
    }else if(e.kind==="focus" && e.target){
      setTarget(e.target);refresh(e.target);
    }else if(e.kind==="change" && e.target===target)refresh(target);
  }),[target,mode]);
  useEffect(()=>{
    if(!visible)return;
    const key=mode==="speak"?"speak":mode==="sing"?(target==="studio"?"studio":"sing"):target;
    if(key!==target){setTarget(key);refresh(key);}
  },[mode]); // switching tabs redirects typing, but Play/Bestiary may keep the current draft

  useEffect(()=>{
    try{localStorage.setItem(STORAGE_KEY,JSON.stringify(layout))}catch{ /* layout still works in-memory */ }
  },[layout]);
  useEffect(()=>{
    keyboardInputMode(visible,layout.device);
    return ()=>keyboardInputMode(false,true);
  },[visible,layout.device]);
  useEffect(()=>{
    if(!visible) return;
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape")return;
      if(choiceRef.current){settle(choiceRef.current.gesture.ticket,null);setChoice(null);}
      else if(paste)setPaste(false);
      else setTools(false);
    };
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[visible,paste]);

  const currentText=()=>readSanskritField(target)??drafts.current[target];
  const currentCaret=()=>readSanskritCaret(target);
  const apply=(text:string,where:Caret)=>{
    drafts.current[target]=text;
    writeSanskritField(target,text,where);
    setPreview(text);setCaret(where);
  };
  const pushUndo=()=>{
    const history=undo.current[target];
    history.push({text:currentText(),range:currentCaret()});
    if(history.length>50)history.shift();
  };
  const write=(glyph:string,kind:KeyKind)=>{
    pushUndo();
    const before=currentText();
    const result=insertGlyph(before,currentCaret(),glyph,kind);
    if(result.text===before){undo.current[target].pop();setMessage("Join marks follow a consonant.");return;}
    apply(result.text,result.caret);setMessage("Inserted "+glyph+" into "+TARGET_NAMES[target]);
  };
  const erase=()=>{
    const before=currentText(),result=deleteGrapheme(before,currentCaret());
    if(result.text===before)return;
    pushUndo();apply(result.text,result.caret);
  };
  const undoOnce=()=>{
    const previous=undo.current[target].pop();
    if(previous){apply(previous.text,previous.range);setMessage("Undid last edit.");}
  };
  const arrow=(step:-1|1)=>{
    const result=moveCaret(currentText(),currentCaret(),step);
    writeSanskritField(target,currentText(),result);
    setCaret(result);
  };
  const settle=(t:number,ink:Ink)=>{
    completions.current.set(t,ink);
    while(completions.current.has(nextTicket.current)){
      const v=completions.current.get(nextTicket.current);
      completions.current.delete(nextTicket.current++);
      if(v)write(v.value,v.kind);
    }
  };
  const setMenu=(v:Choice|null)=>{choiceRef.current=v;setChoice(v);};
  const keyDown=(group:GlyphGroup,kind:KeyKind,e:ReactPointerEvent<HTMLButtonElement>)=>{
    if(e.pointerType==="mouse"&&e.button!==0)return;
    // Preview appears immediately as in the original modal design, not after release.
    if(choiceRef.current){
      settle(choiceRef.current.gesture.ticket,null);setMenu(null);
    }
    const g:Gesture={id:e.pointerId,ticket:ticket.current++,startX:e.clientX,startY:e.clientY,
      at:performance.now(),group,kind};
    gestures.current.set(e.pointerId,g);
    const rect=e.currentTarget.getBoundingClientRect();
    const left=Math.max(5,Math.min(innerWidth-169,rect.left+rect.width/2-82));
    const top=rect.top>154?rect.top-146:Math.max(5,Math.min(innerHeight-148,rect.bottom+5));
    setMenu({gesture:g,x:left,y:top,active:"center"});
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.classList.add("svara-kb-pressed");
  };
  const keyMove=(e:ReactPointerEvent<HTMLButtonElement>)=>{
    const g=gestures.current.get(e.pointerId);
    if(!g)return;
    const dir=flickDirection(e.clientX-g.startX,e.clientY-g.startY);
    const old=choiceRef.current;
    if(old?.gesture.ticket===g.ticket&&old.active!==dir)
      setMenu({...old,active:dir});
  };
  const keyUp=(e:ReactPointerEvent<HTMLButtonElement>)=>{
    const g=gestures.current.get(e.pointerId);
    if(!g)return;
    gestures.current.delete(e.pointerId);
    e.currentTarget.classList.remove("svara-kb-pressed");
    const d=flickDirection(e.clientX-g.startX,e.clientY-g.startY);
    // A long press with no swipe leaves the five-way chooser open for tapping.
    if(d==="center"&&performance.now()-g.at>=330){
      const old=choiceRef.current;
      if(old?.gesture.ticket===g.ticket)setMenu({...old,active:"center"});
      setMessage("Tap a highlighted letter in the preview.");
    }else{
      settle(g.ticket,{ticket:g.ticket,value:showGlyph(g.group,d),kind:g.kind});
      if(choiceRef.current?.gesture.ticket===g.ticket)setMenu(null);
    }
  };
  const keyCancel=(e:ReactPointerEvent<HTMLButtonElement>)=>{
    const g=gestures.current.get(e.pointerId);if(!g)return;
    gestures.current.delete(e.pointerId);
    e.currentTarget.classList.remove("svara-kb-pressed");
    settle(g.ticket,null);
    if(choiceRef.current?.gesture.ticket===g.ticket)setMenu(null);
  };
  const arrowKey=(g:GlyphGroup,kind:KeyKind,e:ReactKeyboardEvent<HTMLButtonElement>)=>{
    const map:Partial<Record<string,Direction>>={ArrowUp:"up",ArrowDown:"down",ArrowRight:"right",ArrowLeft:"left"};
    const d=map[e.key];if(d){e.preventDefault();write(showGlyph(g,d),kind);}
  };
  const selectChoice=(d:Direction)=>{
    if(!choice)return;
    settle(choice.gesture.ticket,{ticket:choice.gesture.ticket,value:showGlyph(choice.gesture.group,d),kind:choice.gesture.kind});
    setChoice(null);choiceRef.current=null;
  };
  const utility=(title:string,glyph:string,onClick:()=>void,id:string)=>
    <button type="button" className="svara-kb-utility" aria-label={title} title={title} key={id}
      data-utility-id={id} onClick={onClick}>{glyph}</button>;
  const glyphKey=(g:GlyphGroup,kind:KeyKind,i:number)=>
    <button type="button" key={kind+i} className="svara-kb-glyph" title={g.explanation}
      aria-label={g.explanation+"; tap center, flick up right down left for alternatives"}
      onPointerDown={e=>keyDown(g,kind,e)} onPointerMove={keyMove} onPointerUp={keyUp} onPointerCancel={keyCancel}
      onKeyDown={e=>arrowKey(g,kind,e)} onClick={e=>{if(e.detail===0)write(g.center,kind)}}>
      <span className="svara-kb-five" aria-hidden="true">
        <span className="svara-kb-up">{g.up}</span><span className="svara-kb-left">{g.left}</span>
        <strong className="svara-kb-middle">{g.center}</strong><span className="svara-kb-right">{g.right}</span>
        <span className="svara-kb-down">{g.down}</span>
      </span>
    </button>;
  const copy=async()=>{
    const s=currentText();if(!s){setMessage("Nothing to copy.");return;}
    try{await navigator.clipboard.writeText(s);setMessage("Copied "+TARGET_NAMES[target]);}
    catch {setMessage("Clipboard blocked. Select the text in its editor to copy with your phone.");}
  };
  const pasteFromDevice=async()=>{
    try {
      const content=await navigator.clipboard.readText();
      if(!content){setMessage("Clipboard is empty.");return;}
      write(content,"literal");
    }catch{setPaste(true);setMessage("Clipboard access denied. Paste into the fallback box, then insert.");}
  };
  const selectAll=()=>{
    const txt=currentText();const r={start:0,end:txt.length};writeSanskritField(target,txt,r);setCaret(r);
  };
  const clear=()=>{pushUndo();apply("",{start:0,end:0});};
  const transfer=(to:VoiceTextTarget)=>{
    const text=currentText();
    writeSanskritField(to,text,{start:text.length,end:text.length});
    drafts.current[to]=text;
    go(to);setMessage("Copied this composition into "+TARGET_NAMES[to]+".");
  };
  const handleDragDown=(e:ReactPointerEvent<HTMLElement>)=>{
    if(!layout.pinned||layout.locked||e.button!==0)return;
    const rect=panel.current?.getBoundingClientRect();if(!rect)return;
    moving.current={id:e.pointerId,x:e.clientX,y:e.clientY,left:rect.left,top:rect.top};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const handleDragMove=(e:ReactPointerEvent<HTMLElement>)=>{
    const d=moving.current;if(!d||d.id!==e.pointerId||!panel.current)return;
    const width=panel.current.offsetWidth,height=panel.current.offsetHeight;
    setPosition({left:Math.max(4,Math.min(innerWidth-width-4,d.left+e.clientX-d.x)),
      top:Math.max(4,Math.min(innerHeight-height-4,d.top+e.clientY-d.y))});
  };
  const releaseDrag=()=>{moving.current=null};
  useEffect(()=>{
    const clampDrag=()=>setPosition(p=>p&&panel.current?{
      left:Math.max(4,Math.min(innerWidth-panel.current.offsetWidth-4,p.left)),
      top:Math.max(4,Math.min(innerHeight-panel.current.offsetHeight-4,p.top)),
    }:p);
    window.addEventListener("resize",clampDrag);return ()=>window.removeEventListener("resize",clampDrag);
  },[]);
  const setOption=(patch:Partial<typeof layout>)=>setLayout(p=>({...p,...patch}));
  const close=()=>{if(choiceRef.current)settle(choiceRef.current.gesture.ticket,null);
    setChoice(null);setVisible(false);setTools(false);setPaste(false);};
  const p=caretClamp(preview,caret);
  const visual=preview.length>140?preview.slice(Math.max(0,p.start-70),Math.max(0,p.start-70)+140):preview;
  const startOffset=preview.length>140?Math.max(0,p.start-70):0;
  const vStart=Math.min(visual.length,p.start-startOffset),vEnd=Math.min(visual.length,p.end-startOffset);

  return createPortal(<>
    {visible&&<aside ref={panel} className={"svara-kb-shell"+(layout.pinned?" svara-kb-pinned":" svara-kb-inline")+(layout.folded?" svara-kb-folded":"")}
      style={layout.pinned&&position?{left:position.left,top:position.top,right:"auto",bottom:"auto"}:undefined}
      aria-label="Compact Sanskrit keyboard" data-testid="sanskrit-keyboard">
      <div className="svara-kb-toolbar">
        <span role="button" tabIndex={0} className={"svara-kb-title"+(layout.locked?" svara-kb-locked":"")}
          title={layout.locked?"Keyboard position locked":"Drag to move keyboard when pinned"}
          onPointerDown={handleDragDown} onPointerMove={handleDragMove}
          onPointerUp={releaseDrag} onPointerCancel={releaseDrag}>◈ Sanskrit keyboard</span>
        <button type="button" onClick={()=>setOption({folded:!layout.folded})}
          aria-expanded={!layout.folded}>{layout.folded?"▸ Expand":"▾ Fold"}</button>
        <button type="button" aria-pressed={layout.pinned} onClick={()=>{setOption({pinned:!layout.pinned});setPosition(null)}}>
          {layout.pinned?"⌖ Unpin":"⌖ Pin"}</button>
        <button type="button" aria-pressed={layout.locked} onClick={()=>setOption({locked:!layout.locked})}>
          {layout.locked?"🔒 Locked":"🔓 Lock"}</button>
        <button type="button" aria-expanded={tools} onClick={()=>setTools(s=>!s)} aria-label="More Sanskrit keyboard options">⋯</button>
        <button type="button" aria-label="Close Sanskrit keyboard" onClick={close}>×</button>
      </div>
      {!layout.folded&&<label className="svara-kb-target">
        <span>Writing for</span>
        <select aria-label="Sanskrit keyboard text destination" value={target} onChange={e=>go(e.target.value as VoiceTextTarget)}>
          {TARGETS.map(t=><option key={t} value={t}>{TARGET_NAMES[t]}</option>)}
        </select>
      </label>}
      <div className="svara-kb-preview" role="status" aria-label={"Editing "+TARGET_NAMES[target]}>
        <span>{TARGET_NAMES[target]}</span>
        <output>{visual.slice(0,vStart)}<mark>{vStart!==vEnd?visual.slice(vStart,vEnd):"│"}</mark>
          {visual.slice(vEnd)||(!preview?"Type Sanskrit…":"")}</output>
      </div>
      {!layout.folded&&<>
        <div className="svara-kb-hands">
          <div className="svara-kb-hand" aria-label="Consonants · left thumb">
            <div className="svara-kb-hand-label">Consonants · left thumb</div>
            <div className="svara-kb-grid">
              {CONSONANTS.map((g,i)=>glyphKey(g,"consonant",i))}
              {utility("Undo last edit","↶",undoOnce,"undo")}
              {utility("Virāma · join consonants","्",()=>write("्","literal"),"join")}
              {utility("Move caret left","◀",()=>arrow(-1),"left")}
              {utility("Move caret right","▶",()=>arrow(1),"right")}
            </div>
          </div>
          <div className="svara-kb-hand" aria-label="Vowels · right thumb">
            <div className="svara-kb-hand-label">Vowels · right thumb</div>
            <div className="svara-kb-grid">
              {VOWELS.map((g,i)=>glyphKey(g,"vowel",i))}
              {utility("Paste text from clipboard","⤓",()=>void pasteFromDevice(),"paste")}
              {utility("Copy current text","⧉",()=>void copy(),"copy")}
              {utility("Insert space","␣",()=>write(" ","literal"),"space")}
              {utility("Delete previous Sanskrit grapheme","⌫",erase,"backspace")}
            </div>
          </div>
        </div>
      </>}
      {tools&&<div className="svara-kb-options" role="group" aria-label="More keyboard options">
        <button type="button" onClick={selectAll}>Select all</button>
        <button type="button" onClick={clear}>Clear text</button>
        <button type="button" onClick={()=>void copy()}>Copy</button>
        <button type="button" onClick={()=>void pasteFromDevice()}>Paste</button>
        <span className="svara-kb-transfer-heading">Copy current text to another voice</span>
        {TARGETS.filter(t=>t!==target).map(t=><button key={t} type="button" onClick={()=>transfer(t)}>
          {TARGET_NAMES[t]}</button>)}
        <label className="svara-kb-device"><input type="checkbox" checked={layout.device}
          onChange={e=>setOption({device:e.target.checked})}/> Allow phone's system keyboard</label>
      </div>}
      {paste&&<div className="svara-kb-paste" role="group" aria-label="Manual paste fallback">
        <label>Paste with your phone keyboard here<textarea value={pasteText} onChange={e=>setPasteText(e.target.value)}/></label>
        <button type="button" onClick={()=>{if(pasteText)write(pasteText,"literal");setPasteText("");setPaste(false)}}>Insert pasted text</button>
        <button type="button" onClick={()=>setPaste(false)}>Cancel</button>
      </div>}
      {choice&&<div className="svara-kb-choice" style={{left:choice.x,top:choice.y}} role="group" aria-label="Choose Sanskrit glyph">
        {directions.map(d=><button type="button" className={"svara-kb-choice-"+d} key={d}
          aria-label={d+" "+showGlyph(choice.gesture.group,d)} data-active={d===choice.active} onClick={()=>selectChoice(d)}>
          {showGlyph(choice.gesture.group,d)}</button>)}
        <button type="button" className="svara-kb-choice-close" aria-label="Cancel glyph selection"
          onClick={()=>{settle(choice.gesture.ticket,null);setChoice(null)}}>×</button>
      </div>}
      <span className="svara-kb-status" aria-live="polite">{message}</span>
    </aside>}
  </>,document.body);
}
