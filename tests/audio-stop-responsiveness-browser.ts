/**
 * Stop responsiveness is a *signal* property, not a button-label property.
 * Measure post-fader audio in real Chrome with the compiled CHIMERA WASM
 * Airway and verify a new gesture re-arms the same output without restarting
 * the AudioContext. Exercise mobile and desktop layouts and a pending start.
 */
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright-core";
type Health = { running:boolean; error:string|null; peak:number; rms:number; halted:boolean; stopVersion:number };
const browser = await chromium.launch({channel:"chrome",headless:true,
  args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});

async function health(page:Page):Promise<Health>{
 return page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
}
async function hear(page:Page,mode:string):Promise<number>{
 let max=0;
 for(let i=0;i<65;i++){
  await page.waitForTimeout(65);
  const h=await health(page);
  assert.equal(h.error,null,mode+" failed AudioWorklet: "+h.error);
  max=Math.max(max,h.peak);
  if(h.peak>.008&&h.rms>.001) {
    assert.equal(h.halted,false,"A real sound must unmute "+mode);
    return max;
  }
 }
 throw Error("Silent: "+mode+" (max post-output peak "+max.toFixed(5)+")");
}
/** Record the true browser pointer event, not Playwright's click-return time.
 * This includes the React event dispatch and native audio ramp in the latency.
 */
async function pressStop(page:Page,button:ReturnType<Page["getByRole"]>):Promise<void>{
 await page.evaluate(()=>{
  document.addEventListener("pointerdown",()=>{
   (window as unknown as {__qaStopInputTime?:number}).__qaStopInputTime=performance.now();
  },{once:true,capture:true});
 });
 await button.click();
}
/** Allow analyser's ~43 ms frame to drain; fail if Stop is a cosmetic toggle. */
async function silent(page:Page,mode:string):Promise<number>{
 let stable=0;
 for(let i=0;i<24;i++){
  await page.waitForTimeout(20);
  const h=await health(page);
  assert.equal(h.error,null,mode+" processor error");
  assert.equal(h.halted,true,mode+" did not latch a hard stop");
  if(h.peak<.004 && h.rms<.001)stable++;
  else stable=0;
  if(stable>=2){
   const latency=await page.evaluate(()=>{
     const input=(window as unknown as {__qaStopInputTime?:number}).__qaStopInputTime;
     return input===undefined ? -1 : Math.round(performance.now()-input);
   });
   assert.ok(latency>=0,"Missing actual Stop pointer input timestamp");
   assert.ok(latency<=350,mode+" Stop took "+latency+" ms to silence the post-output signal");
   return latency;
  }
 }
 throw Error(mode+" remained audible 480ms after Stop: "+JSON.stringify(await health(page)));
}
/** Hold only worklet initialization, not the whole app or the browser clock.
 * This guarantees that Stop really races an outstanding startup on fast CI hosts.
 */
async function holdColdStartup(page:Page):Promise<void>{
 await page.addInitScript(()=>{
  const w=window as unknown as {__qaReleaseWorklet:()=>void;__qaWorkletWaiting:boolean};
  const original=AudioWorklet.prototype.addModule;
  const gate=new Promise<void>(resolve=>{w.__qaReleaseWorklet=resolve;});
  AudioWorklet.prototype.addModule=async function(url,options){
   w.__qaWorkletWaiting=true;
   await gate;
   return original.call(this,url,options);
  };
 });
}
async function waitForColdStartup(page:Page):Promise<void>{
 await page.waitForFunction(()=>(window as unknown as {__qaWorkletWaiting:boolean}).__qaWorkletWaiting);
}
async function finishCancelledStartup(page:Page,label:string):Promise<void>{
 const before=await health(page);
 assert.equal(before.halted,true,label+" did not latch Stop during startup");
 assert.equal(before.running,false,label+" was not a cold-start race");
 await page.evaluate(()=>(window as unknown as {__qaReleaseWorklet:()=>void}).__qaReleaseWorklet());
 await page.waitForFunction(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth().running,
   undefined,{timeout:16000});
 // Cold initialization is not acoustic stop latency. Measure the 350ms limit
 // only when a real signal is playing; check this separate cancellation for
 // sustained silence and an unchanged latch after the worklet actually starts.
 for(let i=0;i<25;i++){
  const h=await health(page);
  assert.equal(h.error,null,label+" worklet error");
  assert.equal(h.halted,true,label+" stale continuation re-armed output");
  assert.ok(h.peak<.004 && h.rms<.001,label+" cancelled sound restarted");
  await page.waitForTimeout(40);
 }
 console.log("PASS "+label+" (no delayed sound after initialization)");
}
async function play(page:Page,tab:"Play"|"Speak"|"Sing"|"Beatbox"):Promise<void>{
 await page.getByRole("radio",{name:tab,exact:true}).click();
 if(tab==="Play")await page.getByRole("button",{name:"Breathe",exact:true}).click();
 if(tab==="Speak"){
  await page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/})
    .fill("ॐ नमः शिवाय। सर्वे भवन्तु सुखिनः।");
  await page.getByRole("button",{name:"Speak",exact:true}).click();
 }
 if(tab==="Sing")await page.getByRole("button",{name:"Sing",exact:true}).click();
 if(tab==="Beatbox")await page.getByRole("button",{name:"Play beat",exact:true}).click();
}
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await holdColdStartup(page);
  await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.getByRole("radiogroup",{name:"Mode"}).waitFor({timeout:20000});
  const panic=page.getByRole("button",{name:"Stop all audio"});
  assert.equal(await panic.count(),1,"Always-visible Stop must exist exactly once");

  // The first Speak click may spend seconds loading WASM. Stop must be enabled
  // even during that initialization and prevent its continuation from sounding.
  await page.getByRole("radio",{name:"Speak",exact:true}).click();
  await page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/})
    .fill("ॐ नमः शिवाय।");
  await page.getByRole("button",{name:"Speak",exact:true}).click();
  await waitForColdStartup(page);
  const stopDuringStart=page.getByRole("button",{name:"Stop",exact:true}).first();
  await stopDuringStart.waitFor({timeout:1500});
  assert.equal(await stopDuringStart.isEnabled(),true,"Stop disabled while preparing audio");
  await pressStop(page,stopDuringStart);
  await finishCancelledStartup(page,width+"px Speak pending-start cancellation");

  // Exercise a separate producer that previously bypassed cancellation:
  // a queued beat pad, stopped or switched away before the worklet exists.
  for(const cancel of ["global Stop","mode switch"] as const){
   const cold=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
   try{
    cold.on("pageerror",e=>errors.push(e.message));
    await holdColdStartup(cold);
    await cold.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
    await cold.getByRole("radio",{name:"Beatbox",exact:true}).click();
    await cold.locator(".pads .pad").first().click();
    await waitForColdStartup(cold);
    if(cancel==="global Stop")await cold.getByRole("button",{name:"Stop all audio"}).click();
    else await cold.getByRole("radio",{name:"Speak",exact:true}).click();
    await finishCancelledStartup(cold,width+"px Beatbox pad / "+cancel);
   }finally{await cold.close();}
  }

  const times:number[]=[];
  for(let round=0;round<2;round++){
   for(const tab of ["Play","Speak","Sing","Beatbox"] as const){
    await play(page,tab);
    const peak=await hear(page,tab+" round "+round);
    // Stop via that mode's own stop control, then via the permanent Stop button
    // on the second round. Both routes must silence the *actual audio*.
    if(round===0){
     await pressStop(page,page.getByRole("button",{name:"Stop",exact:true}).first());
    }else{
     await pressStop(page,panic);
    }
    const ms=await silent(page,tab+" round "+round);
    times.push(ms);
    // Prove the next explicit start can re-arm output, not remain permanently
    // muted by the new safety fader.
    console.log("PASS "+width+"px "+tab+" round "+round+" peak="+peak.toFixed(3)+" silence="+ms+"ms");
   }
  }

  // Repeated Stop does not re-arm audio; mode switches do not play leftovers.
  await panic.click();
  await pressStop(page,panic);
  await silent(page,"Stop idempotence");
  await page.getByRole("radio",{name:"Speak",exact:true}).click();
  await page.waitForTimeout(300);
  assert.ok((await health(page)).peak<.004,"Old voice leaked across mode switch");

  assert.deepEqual(errors,[],"No browser exceptions");
  const worst=Math.max(...times);
  assert.ok(worst<=350,"Worst stop latency "+worst+" ms");
  console.log("PASS stop-responsiveness "+width+"px: 8 sound-stop cycles, max "+worst+"ms, async cancel, repeated stop and clean re-arm");
  await page.close();
 }
}finally{await browser.close()}
