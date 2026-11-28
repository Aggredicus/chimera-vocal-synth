/** Cross-mode long-session smoke: independent voices remain usable after repeated transitions. */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

type Health = {running:boolean;error:string|null;load:number;rms:number;peak:number};
const browser = await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({viewport:{width,height:840},isMobile:width===390,hasTouch:width===390});
    const errors:string[] = [], health:Health[] = [];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
    await page.getByRole("radiogroup",{name:"Mode"}).waitFor({timeout:20000});
    const sample = async () => {
      const h = await page.evaluate(() => (window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
      health.push(h);
      assert.equal(h.error,null,"Audio engine failed: "+h.error);
      assert.ok(Number.isFinite(h.peak)&&h.peak>=0&&h.peak<=1.01,"Finite, bounded post-master peak "+JSON.stringify(h));
      assert.ok(Number.isFinite(h.load),"Finite worklet load");
      assert.ok(h.running,"AudioContext should remain playable after a mode switch: "+JSON.stringify(h));
    };
    for (let round=0;round<3;round++) {
      await page.getByRole("radio",{name:"Speak"}).click();
      await page.locator(".sanskrit-phone").first().waitFor();
      await page.locator(".sanskrit-phone").first().click();
      await page.waitForTimeout(160);
      await sample();
      await page.getByRole("radio",{name:"Sing"}).click();
      await page.getByRole("button",{name:"Sing",exact:true}).click();
      await page.waitForTimeout(260);
      await sample();
      await page.getByRole("radio",{name:"Play"}).click();
      await page.getByRole("button",{name:"Breathe",exact:true}).click();
      await page.waitForTimeout(160);
      await sample();
      await page.getByRole("radio",{name:"Beatbox"}).click();
      await page.getByRole("button",{name:"Play beat",exact:true}).click();
      await page.waitForTimeout(240);
      await sample();
      await page.getByRole("radio",{name:"Bestiary"}).click();
      await page.locator(".act-call").first().click();
      await page.waitForTimeout(200);
      await sample();
      await page.getByRole("radio",{name:"Speak"}).click();
      await page.locator(".sanskrit-phone").nth(4).click();
      await page.waitForTimeout(220);
      await sample();
    }
    // A video recorder must surrender its tracks and song score on cancellation,
    // so the next speech function is never blocked by the previous head-video run.
    await page.getByRole("radio",{name:"Sing"}).click();
    await page.getByRole("button",{name:/Song → 3D voice studio/}).click();
    await page.getByRole("button",{name:"Demo",exact:true}).click();
    const record=page.getByRole("button",{name:/Record head video/});
    if(await record.count()){
      await record.click();
      await page.getByRole("button",{name:/Cancel recording/}).waitFor({timeout:10000});
      await page.waitForTimeout(190);
      await page.getByRole("radio",{name:"Speak"}).click();
      await page.locator(".sanskrit-phone").nth(3).click();
      await page.waitForTimeout(200);
      await sample();
    }
    // Rebuilding the physical airway for a different body must invalidate the old
    // voice's score but still permit the next new phoneme.
    const bodies=page.getByRole("radiogroup",{name:"Body"});
    await page.getByRole("radio",{name:"Speak"}).click();
    for (const voice of ["Female","Child","Male"]) {
      await bodies.getByRole("radio",{name:voice,exact:true}).click();
      await page.locator(".sanskrit-phone").nth(2).click();
      await page.waitForTimeout(240);
      await sample();
    }
    assert.deepEqual(errors,[],"No browser exceptions across 18 transitions: "+errors.join("; "));
    assert.equal(await page.getByRole("button",{name:"↻ Restart audio"}).count(),0,"No recovery should be necessary in ordinary use");
    const peaks=health.map(h=>h.peak);
    const end=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth}));
    assert.ok(end.width<=end.viewport+6,"No viewport overflow");
    console.log("PASS "+width+"px: "+health.length+" post-master samples, peak "+Math.max(...peaks).toFixed(3)+", repeated 5-mode transitions");
    await page.close();
  }
} finally {await browser.close();}
