/** Real mobile/desktop browser smoke for the screenshot-inspired compact Sanskrit keyboard.
 * Edits existing React-controlled lyrics and speech, not a disconnected mock editor.
 */
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser=await chromium.launch({channel:"chrome",headless:true,args:["--no-sandbox","--autoplay-policy=no-user-gesture-required"]});
try {
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390});
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/",{waitUntil:"domcontentloaded",timeout:45000});
  await page.getByRole("radiogroup",{name:"Mode"}).waitFor({timeout:20000});
  assert.equal(await page.getByRole("radio",{name:"Bestiary"}).count(),0);
  await page.getByRole("button",{name:"Open Sanskrit keyboard for Sing · lyrics"}).click();
  const board=page.getByTestId("sanskrit-keyboard");await board.waitFor();
  const rect=await board.boundingBox();
  assert.ok(rect && rect.height <= 844/2+3,"Keyboard must not take more than half a viewport: "+JSON.stringify(rect));
  assert.ok(rect && rect.width <= width+1,"Keyboard must not be wider than screen");
  const more=board.getByRole("button",{name:"More Sanskrit keyboard options"});
  await more.click();
  await board.getByRole("button",{name:"Clear text"}).click();
  await more.click();
  const keys=board.locator(".svara-kb-glyph");
  assert.equal(await keys.count(),15,"Eight consonant families and seven vowel families");
  await keys.first().click(); // क, first consonant: tap center
  let text=page.getByRole("textbox",{name:"Lyrics to sing"});
  assert.equal(await text.inputValue(),"क");
  await keys.nth(8).focus();
  await page.keyboard.press("ArrowUp"); // first vowel's up variant = आ → dependent ा
  assert.equal(await text.inputValue(),"का");
  assert.equal(await text.getAttribute("readonly"),"","Suppress Android keyboard while thumb composer is active");
  await board.getByRole("button",{name:"▾ Fold"}).click();
  assert.equal(await board.getByRole("button",{name:"▸ Expand"}).count(),1);
  await board.getByRole("button",{name:"▸ Expand"}).click();
  await board.getByRole("button",{name:"⌖ Unpin"}).click();
  await board.getByRole("button",{name:"⌖ Pin"}).click();
  await board.getByRole("button",{name:"🔓 Lock"}).click();
  const to=board.getByRole("combobox",{name:"Sanskrit keyboard text destination"});
  await to.selectOption("speak");
  const speech=page.getByRole("textbox",{name:/Text to speak in English or Devanagari Sanskrit/});
  await speech.waitFor();
  await more.click();
  await board.getByRole("button",{name:"Clear text"}).click();
  await more.click();
  await keys.first().click();
  assert.equal(await speech.inputValue(),"क");
  const speechHandle=page.getByRole("button",{name:"Speak",exact:true});
  await speechHandle.click();
  let peak=0;
  for(let i=0;i<24;i++){
    await page.waitForTimeout(75);
    const h=await page.evaluate(()=>(window as unknown as {__chimeraAudioHealth:()=>{peak:number;error:string|null}}).__chimeraAudioHealth());
    assert.equal(h.error,null);peak=Math.max(peak,h.peak);
  }
  assert.ok(peak>.003,"Keyboard Sanskrit text must reach CHIMERA's sound planner, peak "+peak);
  await to.selectOption("studio");
  await page.getByRole("textbox",{name:"Performance lyrics"}).waitFor({timeout:6500});
  assert.ok(await board.isVisible(),"Board remains open after mode transfer");
  const geom=await board.boundingBox();
  assert.ok(geom && geom.height <= 844/2+3,"Compact even on Song Studio");
  assert.deepEqual(errors,[],"No page errors while transferring keyboard between modes");
  console.log("PASS keyboard "+width+"px: directional glyph, vowel sign, fold, pin, lock, Speak audio "+peak.toFixed(3)+", Studio routing");
  await page.close();
 }
}finally{await browser.close()}
