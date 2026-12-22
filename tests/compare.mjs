import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const url = process.argv[2] || "http://localhost:3252";
  await page.goto(url + "/workspace", { waitUntil: "networkidle" });
  await page.locator('a[href="/compare"]').first().click();
  await page.getByText("See the steps").click();
  await page.locator("button.pathLine").first().click();
  await page.locator("button.pathLine").last().click();
  await page.getByText("Reveal diagnoses").click();
  assert.equal(await page.getByText("You picked this step too.").count(), 2);
  await page.locator(".profile-menu > summary").click();
  await page.getByText("Español").click();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".pathFeedback").count(), 2);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.getByText("Siguiente par").click();
  assert.equal(await page.locator(".hiddenStep").count(), 2);
  console.log("Comparison passed");
} finally {
  await browser.close();
}
