/** Sanskrit speech must work even when the optional English spelling dictionary never loads. */
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
type Health={running:boolean;error:string|null;rms:number;peak:number};
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try{
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
  const failures:string[]=[];page.on("pageerror",e=>failures.push(e.message));
  await page.route("**/data/cmudict.txt.gz",r=>r.abort("failed"));
  await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.getByRole("radio",{name:"Speak"}).click();
  await page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/}).fill("ॐ नमः शिवाय। सर्वे भवन्तु सुखिनः।");
  await page.getByRole("button",{name:"Speak",exact:true}).click();
  let max=0;for(let i=0;i<36;i++){
   await page.waitForTimeout(80);
   const h=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
   assert.equal(h.error,null,"Worklet failure");
   max=Math.max(max,h.peak);
  }
  assert.ok(max>.008,"Sanskrit remained silent while dictionary request was blocked");
  await page.getByRole("radio",{name:"Beatbox"}).click();
  await page.getByRole("button",{name:"Play beat",exact:true}).click();
  let beatMax=0;for(let i=0;i<28;i++){
   await page.waitForTimeout(75);
   const h=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
   beatMax=Math.max(beatMax,h.peak);
  }
  assert.ok(beatMax>.008,"Beatbox silent after offline Speak");
  assert.deepEqual(failures,[],"No JavaScript errors");
  console.log("PASS offline Sanskrit and Beatbox "+width+"px: peak "+max.toFixed(4)+", beat "+beatMax.toFixed(4));
  await page.close();
 }
}finally{await browser.close();}
