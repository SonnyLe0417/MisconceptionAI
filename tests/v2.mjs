import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
const base = process.argv[2] || "http://localhost:3242";
try {
  const page = await browser.newPage({
    viewport: { width: 375, height: 812 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  async function layout() {
    const widths = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      innerWidth,
    ]);
    assert.ok(widths[0] <= widths[1], JSON.stringify(widths));
  }
  const text = (s) => page.getByText(s, { exact: true });
  await page.goto(base + "/workspace");
  await page.getByRole("button", { name: "Whiteboard", exact: true }).click();
  const canvas = page.locator("canvas"),
    box = await canvas.boundingBox();
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 90);
  await page.mouse.up();
  await text("Scan work").click();
  await page.getByLabel("Step 1", { exact: true }).fill("x+".repeat(90) + "1");
  await layout();
  console.log("Whiteboard and long math OK");
  await page.goto(base + "/teacher");
  const pending = page.waitForEvent("download");
  await text("Export CSV").click();
  assert.match((await pending).suggestedFilename(), /csv$/);
  await text("Generate warm-up").click();
  await text("Copy").click();
  await text("Copied").waitFor();
  await layout();
  await text("Launch Projector View").click();
  await text("Exit projector").click();
  await page.emulateMedia({ media: "print" });
  assert.equal(await page.locator("header").isVisible(), false);
  assert.equal(await page.locator(".warmup").isVisible(), true);
  assert.deepEqual(errors, []);
  console.log("Teacher tools and 375px layout OK");
} finally {
  await browser.close();
}
