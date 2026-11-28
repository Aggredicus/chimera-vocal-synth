/** Audio-session recovery QA: synthetic processorerror + suspended output in real Chromium.
 * Test hooks wrap native browser constructors only in this isolated Playwright test page.
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

type Health={running:boolean;error:string|null;peak:number;load:number};
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try {
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:840},isMobile:width===390,hasTouch:width===390});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const w=window as unknown as {AudioContext:typeof AudioContext;AudioWorkletNode:typeof AudioWorkletNode;
      __qaCtx?:AudioContext;__qaNode?:AudioWorkletNode;__qaCount?:number};
    const BaseContext=w.AudioContext, BaseNode=w.AudioWorkletNode;
    w.AudioContext=class extends BaseContext {
      constructor(options?:AudioContextOptions){super(options);w.__qaCtx=this;}
    };
    w.AudioWorkletNode=class extends BaseNode {
      constructor(context:BaseAudioContext,name:string,options?:AudioWorkletNodeOptions){
        super(context,name,options);w.__qaNode=this;w.__qaCount=(w.__qaCount??0)+1;
      }
    };
  });
  await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.getByRole("radio",{name:"Speak"}).click();
  await page.locator(".sanskrit-phone").first().click();
  await page.waitForFunction(()=>(window as unknown as {__qaNode?:AudioWorkletNode}).__qaNode!==undefined,{timeout:15000});
  await page.waitForTimeout(200);
  const before=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
  assert.ok(before.running&&!before.error,"Initial physical voice must run");
  // Real browser backgrounding can suspend an AudioContext. Subsequent gestures must resume it.
  await page.evaluate(async()=>{
    const w=window as unknown as {__qaCtx:AudioContext};
    await w.__qaCtx.suspend();
  });
  await page.locator(".sanskrit-phone").nth(1).click();
  await page.waitForTimeout(180);
  const afterSuspend=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
  assert.ok(afterSuspend.running&&!afterSuspend.error,"Voice should restart after suspended AudioContext");
  // Simulate the processorerror event emitted when the audio processor becomes unusable.
  const original=await page.evaluate(()=>{
    const w=window as unknown as {__qaNode:AudioWorkletNode;__qaCount:number};
    w.__qaNode.onprocessorerror?.call(w.__qaNode,new ErrorEvent("processorerror",{message:"simulated processor fault"}));
    return w.__qaCount;
  });
  await page.getByRole("button",{name:/Restart audio/}).waitFor({timeout:5000});
  await page.getByRole("button",{name:/Restart audio/}).click();
  await page.waitForFunction((oldCount:number)=>{
    const w=window as unknown as {__qaCount?:number;__chimeraAudioHealth:()=>Health};
    return (w.__qaCount??0)>oldCount && w.__chimeraAudioHealth().running;
  },original,{timeout:16000});
  await page.locator(".sanskrit-phone").nth(2).click();
  await page.waitForTimeout(220);
  const recovered=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
  assert.ok(recovered.running&&!recovered.error,"New speech works after rebuilding audio graph");
  assert.deepEqual(errors,[],"No page errors during reset");
  console.log("PASS recovery "+width+"px: suspended context resumed, fatal processor rebuilt, next Sanskrit voice operational");
  await page.close();
 }
}finally{await browser.close()}
