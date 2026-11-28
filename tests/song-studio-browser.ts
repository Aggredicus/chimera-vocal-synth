/** Built-web browser smoke test: actual file upload + Worker + score + CHIMERA playback. */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

function sineWav(): Buffer {
  const sr=11025, length=Math.round(sr*2.5);
  const b=Buffer.alloc(44+2*length);
  b.write("RIFF",0);b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write("data",36);b.writeUInt32LE(length*2,40);
  for(let i=0;i<length;i++){
    const hz=i<sr*1.3?220:330;
    const signal=.4*Math.sin(2*Math.PI*hz*i/sr);
    b.writeInt16LE(Math.round(signal*32767),44+2*i);
  }
  return b;
}
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try {
  for(const width of [390,1440]) {
    const page=await browser.newPage({viewport:{width,height:840},hasTouch:width===390,isMobile:width===390});
    const errors:string[]=[];
    const requests:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("response",r=>{if(r.status()>=400)requests.push(r.status()+" "+r.url());});
    await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:60000});
    await page.getByRole("radiogroup",{name:"Mode"}).waitFor({timeout:18000});
    await page.getByRole("button",{name:/Song → 3D voice studio/}).click();
    await page.getByLabel("Performance lyrics").fill("ॐ नमः शिवाय।");
    await page.getByLabel("Upload reference song audio").setInputFiles({name:"two-notes.wav",mimeType:"audio/wav",buffer:sineWav()});
    await page.getByText(/candidate notes\./).waitFor({timeout:30000});
    const candidateCount=await page.locator(".studio-table tbody tr").count();
    assert.ok(candidateCount>=2,"Two isolated frequencies should yield at least two detected note events, got "+candidateCount);
    assert.equal(await page.getByLabel("Locally loaded reference audio").count(),1);
    await page.getByRole("button",{name:"Reassign syllables"}).click();
    await page.getByRole("button",{name:"▶ Perform with CHIMERA"}).click();
    await page.getByText(/Playing through CHIMERA/).waitFor({timeout:12000});
    await page.waitForTimeout(350);
    const body=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
    assert.ok(body.width<=body.viewport+6,"Unexpected horizontal scroll: "+JSON.stringify(body));
    const stop=page.getByRole("button",{name:"■ Stop"});
    if(await stop.count())await stop.click();
    assert.deepEqual(errors,[],"Runtime errors");
    assert.deepEqual(requests,[],"All asset requests resolve");
    console.log("PASS",width,"px: uploaded local WAV, Worker notes",candidateCount,", edit, phoneme performance, no runtime errors");
    await page.close();
  }
}finally{await browser.close();}
