import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const errors: string[] = [];
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const page = await browser.newPage({ viewport, hasTouch: viewport.width < 500, isMobile: viewport.width < 500 });
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("http://127.0.0.1:5318/chimera-vocal-synth/", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByRole("radiogroup", { name: "Mode" }).waitFor({ timeout: 60000 });
    await page.getByRole("radio", { name: "Speak" }).click();
    const phones = page.locator(".sanskrit-vargas .sanskrit-phone");
    await phones.first().waitFor({ timeout: 30000 });
    assert.equal(await phones.count(), 25, "Five Sanskrit vargas are present");
    await page.getByRole("button", { name: "आ", exact: true }).click();
    await phones.first().click();
    await page.getByRole("radio", { name: "Sing" }).click();
    await page.getByRole("button", { name: "Śiva mantra" }).click();
    assert.equal(await page.getByRole("textbox", { name: "Lyrics to sing" }).inputValue(), "ॐ नमः शिवाय।");
    assert.ok(await page.locator(".syllables .syl").count() >= 3, "Devanagari converted into sung syllables");
    const width = await page.evaluate(() => ({ viewport: innerWidth, doc: document.documentElement.scrollWidth }));
    assert.ok(width.doc < width.viewport + 6, "No viewport overflow: " + JSON.stringify(width));
    assert.equal(errors.length, 0, "No browser runtime exceptions: " + errors.join("; "));
    await page.close();
  }
  console.log("PASS — CHIMERA WASM boot, Sanskrit sound grid, mantra-to-syllables, desktop/mobile responsive UI");
} finally {
  await browser.close();
}
