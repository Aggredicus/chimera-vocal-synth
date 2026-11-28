/** Verify that each public mode produces AUDIBLE samples, not merely a "running" AudioContext.
 * Checks the four retained voice modes after the Bestiary removal.
 * Runs both first-start and after switching from another physical voice.
 */
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
type Health={running:boolean;error:string|null;load:number;rms:number;peak:number};
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
const details:string[]=[];
try {
  for(const width of [390,1440]){
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<500,isMobile:width<500});
    const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
    await page.getByRole("radiogroup",{name:"Mode"}).waitFor({timeout:20000});
    assert.equal(await page.getByRole("radio",{name:"Bestiary"}).count(),0,"Retired mode must not render");
    assert.equal(await page.getByRole("radio",{name:"Play"}).count(),1);
    assert.equal(await page.getByRole("radio",{name:"Speak"}).count(),1);
    assert.equal(await page.getByRole("radio",{name:"Sing"}).count(),1);
    assert.equal(await page.getByRole("radio",{name:"Beatbox"}).count(),1);
    const audio=async(name:string,duration=2400)=>{
      let maxPeak=0,maxRms=0,maxLoad=0,samples=0;
      for(let ms=0;ms<duration;ms+=75){
        await page.waitForTimeout(75);
        const h:Health=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
        maxPeak=Math.max(maxPeak,h.peak);maxRms=Math.max(maxRms,h.rms);maxLoad=Math.max(maxLoad,h.load);samples++;
        if(h.error)throw new Error(name+": fatal worklet error: "+h.error);
      }
      const entry=width+"px "+name+": "+samples+" samples maxPeak="+maxPeak.toFixed(5)+
        " maxRMS="+maxRms.toFixed(5)+" maxLoad="+maxLoad.toFixed(2);
      console.log(entry);details.push(entry);
      assert.ok(maxPeak>0.008&&maxRms>0.0015,"SILENT: "+entry);
    };
    // First start into Speak, with Sanskrit instead of just the default English dictionary.
    await page.getByRole("radio",{name:"Speak"}).click();
    await page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/}).fill("ॐ नमः शिवाय। सर्वे भवन्तु सुखिनः।");
    await page.getByRole("button",{name:"Speak",exact:true}).click();
    await audio("Speak (initial Sanskrit)",2800);
    await page.getByRole("radio",{name:"Beatbox"}).click();
    await page.getByRole("button",{name:"Play beat",exact:true}).click();
    await audio("Beatbox sequence",3000);
    await page.getByRole("radio",{name:"Play"}).click();
    await page.getByRole("button",{name:"Breathe",exact:true}).click();
    await audio("Play human breathing",1800);
    await page.getByRole("radio",{name:"Sing"}).click();
    await page.getByRole("button",{name:"Sing",exact:true}).click();
    await audio("Sing",2700);
    await page.getByRole("radio",{name:"Speak"}).click();
    await page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/}).fill("अ आ इ ई उ ऊ");
    await page.getByRole("button",{name:"Speak",exact:true}).click();
    await audio("Speak after mode changes",2400);
    await page.getByRole("radio",{name:"Beatbox"}).click();
    await page.getByRole("button",{name:"Play beat",exact:true}).click();
    await audio("Beatbox after mode changes",3000);
    await page.getByRole("radio",{name:"Play"}).click();
    await page.getByRole("button",{name:"Breathe",exact:true}).click();
    await audio("Play after mode changes",1800);
    assert.deepEqual(errors,[],"No page errors expected");
    await page.close();
  }
  console.log("PASS all voice modes emitted real post-master audio, not merely scheduled gestures");
}catch(e){
  console.log("AUDIT DETAILS\n"+details.join("\n"));
  throw e;
}finally{await browser.close();}
