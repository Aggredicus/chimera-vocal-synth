/** Small typed registry between the persistent floating keyboard and React-controlled
 * speech/singing textareas. A target writes via its React setter, NOT DOM value mutation.
 * Edits queued while switching modes apply once the destination component mounts. */
import { useEffect, useRef, useState } from "react";
import type { Caret, VoiceTextTarget } from "./sanskritKeyboardModel.ts";
import { caretClamp } from "./sanskritKeyboardModel.ts";

export type Editor = {
  read: () => string;
  write: (v: string) => void;
  el: () => HTMLTextAreaElement | null;
};
const live = new Map<VoiceTextTarget, Editor>();
const queued = new Map<VoiceTextTarget,string>();
const carets = new Map<VoiceTextTarget,Caret>();
export const BOARD_EVENT = "chimera-sanskrit-board";
type BoardEventDetail = { kind: "open" | "change" | "focus" | "input-mode"; target?: VoiceTextTarget };
let inputMode = { visible:false, device:false };
export function keyboardInputMode(visible:boolean,device:boolean):void {
  inputMode={visible,device};
  signal("input-mode");
}
function signal(kind:BoardEventDetail["kind"],target?:VoiceTextTarget):void {
  if(typeof window!=="undefined") window.dispatchEvent(new CustomEvent<BoardEventDetail>(BOARD_EVENT,{detail:{kind,target}}));
}
export function listenBoard(callback:(event:BoardEventDetail)=>void):()=>void {
  const listener=(event:Event)=>callback((event as CustomEvent<BoardEventDetail>).detail);
  window.addEventListener(BOARD_EVENT,listener);
  return ()=>window.removeEventListener(BOARD_EVENT,listener);
}
export function openSanskritBoard(target:VoiceTextTarget="sing"):void { signal("open",target); }
export function activateSanskritField(target:VoiceTextTarget):void { signal("focus",target); }
export function readSanskritField(target:VoiceTextTarget):string | null {
  return live.get(target)?.read()??queued.get(target)??null;
}
export function readSanskritCaret(target:VoiceTextTarget):Caret {
  const text=readSanskritField(target)??"";
  const el=live.get(target)?.el();
  const stored=carets.get(target)??{start:text.length,end:text.length};
  if(el&&document.activeElement===el){
    const r={start:el.selectionStart??text.length,end:el.selectionEnd??text.length};
    carets.set(target,r);
    return caretClamp(text,r);
  }
  return caretClamp(text,stored);
}
export function writeSanskritField(target:VoiceTextTarget,text:string, caret?:Caret):void {
  const max=target==="studio"?12000:12000;
  const next=text.slice(0,max);
  const editor=live.get(target);
  const r=caretClamp(next,caret??{start:next.length,end:next.length});
  carets.set(target,r);
  if(editor){
    editor.write(next);
    requestAnimationFrame(()=>{
      const t=live.get(target)?.el();
      if(t) try{t.setSelectionRange(r.start,r.end)}catch{ /* field no longer mounted */ }
    });
  }else queued.set(target,next);
  signal("change",target);
}
export function useSanskritTextField(target:VoiceTextTarget,text:string,setText:(value:string)=>void){
  const ref=useRef<HTMLTextAreaElement>(null);
  const [readonly,setReadonly]=useState(()=>inputMode.visible&&!inputMode.device);
  const currentText=useRef(text);currentText.current=text;
  const write=useRef(setText);write.current=setText;
  useEffect(()=>{
    const editor:Editor={ read:()=>currentText.current, write:(s)=>{currentText.current=s;write.current(s);},
      el:()=>ref.current };
    live.set(target,editor);
    if(queued.has(target)){
      const s=queued.get(target)!;queued.delete(target);editor.write(s);
    }
    signal("change",target);
    return ()=>{if(live.get(target)===editor)live.delete(target);signal("change",target)};
  },[target]);
  useEffect(()=>{signal("change",target)},[target,text]);
  useEffect(()=>listenBoard(e=>{
    if(e.kind==="input-mode")setReadonly(inputMode.visible&&!inputMode.device);
  }),[]);
  return {
    ref,
    readOnly:readonly,
    "data-sanskrit-target":target,
    onFocus:()=>activateSanskritField(target),
    onSelect:()=>{
      const el=ref.current;
      if(el)carets.set(target,{start:el.selectionStart,end:el.selectionEnd});
    },
  };
}
