/** Browser regression for user-reported keyboard layout/preview, expensive phonetics,
 * universal recording and cold Play audio startup. Runs compiled WASM in real Chrome.
 */
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
type Health={running:boolean;peak:number;error:string|null};
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try {
 for(const width of [390,1440]) {
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
  const mode=page.getByRole("radiogroup",{name:"Mode"});
  await mode.waitFor({timeout:20000});
  // Cold-start Play from a held piano note, without first starting a Sing tune.
  await page.getByRole("radio",{name:"Play"}).click();
  const note=page.getByRole("button",{name:/Note \d+/}).first();
  await note.scrollIntoViewIfNeeded();
  const box=await note.boundingBox(); assert.ok(box,"Play keys missing");
  await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);
  await page.mouse.down();
  let notePeak=0;
  for(let i=0;i<22;i++){
    await page.waitForTimeout(65);
    const h=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
    notePeak=Math.max(notePeak,h.peak);
  }
  await page.mouse.up();
  assert.ok(notePeak>.004,"First held Play note silent, peak="+notePeak);
  await page.getByRole("button",{name:"Breathe",exact:true}).click();
  let peak=0;
  for(let i=0;i<32;i++){
    await page.waitForTimeout(65);
    const h=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>Health}).__chimeraAudioHealth());
    assert.equal(h.error,null);
    peak=Math.max(peak,h.peak);
  }
  assert.ok(peak>.008,"Cold Play mode produced no measurable sound, peak="+peak);
  await page.getByRole("button",{name:"Breathe",exact:true}).click();
  // One central Record action persists while changing mode and survives a recording.
  for(const tab of ["Play","Speak","Sing","Beatbox"]) {
    await page.getByRole("radio",{name:tab}).click();
    assert.equal(await page.getByRole("button",{name:"Record current view"}).count(),1,tab+" missing recorder");
  }
  await page.getByRole("radio",{name:"Play"}).click();
  const record=page.getByRole("button",{name:"Record current view"});
  if(await record.count()&&!await record.isDisabled()){
    await record.click();
    await page.getByRole("button",{name:"Stop recording current view"}).waitFor({timeout:12000});
    await page.getByRole("radio",{name:"Speak"}).click(); // continue same take across modes
    await page.waitForTimeout(1050);
    await page.getByRole("button",{name:"Stop recording current view"}).click();
    await page.getByRole("link",{name:"Save recorded head video"}).waitFor({timeout:10000});
    assert.equal(await page.getByRole("button",{name:"Record current view"}).count(),1);
  }
  await page.getByRole("radio",{name:"Sing"}).click();
  const lyrics=page.getByRole("textbox",{name:"Lyrics to sing"});
  await lyrics.fill("नमः");
  await page.getByText("Preview out of date · calculate when ready").waitFor();
  await page.getByRole("button",{name:"Calculate singing phonetics"}).click();
  await page.getByText("Phonetic preview ready").waitFor();
  await lyrics.fill("ॐ नमः");
  await page.getByText("Preview out of date · calculate when ready").waitFor();
  await page.getByRole("button",{name:"Open Sanskrit keyboard for Sing · lyrics"}).click();
  const board=page.getByTestId("sanskrit-keyboard");
  await board.waitFor();
  const key=board.locator(".svara-kb-glyph").first();
  const centers=await key.evaluate((b)=>{
    const m=b.querySelector(".svara-kb-middle")!.getBoundingClientRect(),k=b.getBoundingClientRect();
    return {dx:Math.abs(m.left+m.width/2-k.left-k.width/2),dy:Math.abs(m.top+m.height/2-k.top-k.height/2)};
  });
  assert.ok(centers.dx<=1.5&&centers.dy<=1.5,"Key glyph is not geometrically centered: "+JSON.stringify(centers));
  const rect=await key.boundingBox(); assert.ok(rect);
  const x=rect!.x+rect!.width/2,y=rect!.y+rect!.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  const choice=board.getByRole("group",{name:"Choose Sanskrit glyph"});
  await choice.waitFor({timeout:2500});
  assert.equal(await choice.locator('[data-active="true"]').count(),1,"Modal must highlight center as soon as touch begins");
  await page.mouse.move(x,y-30,{steps:3});
  await choice.locator('.svara-kb-choice-up[data-active="true"]').waitFor({timeout:2500});
  await page.mouse.up();
  await choice.waitFor({state:"hidden",timeout:2500});
  assert.ok((await lyrics.inputValue()).includes("ख"),"Up-flick did not enter ख");
  // Long-press and release without movement keeps the animated five-way preview
  // open so another letter can be picked by tap.
  const next=await key.boundingBox();assert.ok(next);
  await page.mouse.move(next!.x+next!.width/2,next!.y+next!.height/2);
  await page.mouse.down();await page.waitForTimeout(375);await page.mouse.up();
  await choice.waitFor({timeout:2500});
  await choice.getByRole("button",{name:"left ङ"}).click();
  await choice.waitFor({state:"hidden",timeout:2500});
  assert.ok((await lyrics.inputValue()).includes("ङ"),"Long-press preview choice not inserted");
  await board.getByRole("button",{name:"Close Sanskrit keyboard"}).click();
  await page.getByRole("button",{name:/Song → 3D voice studio/}).click();
  const studio=page.getByRole("textbox",{name:"Performance lyrics"});
  await studio.fill("ॐ नमः शिवाय।");
  await page.getByText("Preview not calculated · editing stays fast").waitFor();
  await page.getByRole("button",{name:"Calculate Song Studio phonetics"}).click();
  await page.getByText("Preview ready",{exact:true}).waitFor();
  await studio.fill("नमः");
  await page.getByText("Preview not calculated · editing stays fast").waitFor();
  assert.deepEqual(errors,[],"Browser exceptions");
  const bounds=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert.ok(bounds.scroll<=bounds.viewport+7,"Unexpected horizontal overflow "+JSON.stringify(bounds));
  console.log("PASS "+width+"px cold Play note peak "+notePeak.toFixed(3)+" breath "+peak.toFixed(3)+", record across tabs, centered keys, live modal and manual phonetics");
  await page.close();
 }
}finally{await browser.close();}
