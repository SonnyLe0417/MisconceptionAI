import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  const step = (n) => p.getByLabel("Step " + n, { exact: true });
  // Exercise the ordinary editor while keeping synthetic work out of class analytics.
  await p.route("**/api/{diagnose,verify-step}", (route) =>
    route.continue({
      postData: JSON.stringify({
        ...route.request().postDataJSON(),
        judge: true,
      }),
    }),
  );
  await p.goto((process.argv[2] || "http://localhost:3260") + "/workspace", {
    waitUntil: "networkidle",
  });
  await click("Type steps");
  await step(1).evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "3(y+2)=24\r\n3y+2=24\r\n3y=22");
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  assert.equal(await step(3).inputValue(), "3y=22");
  await click("Check steps");
  await p.getByLabel("Fix Step 2", { exact: true }).fill("3y+6=24");
  await click("Check fix");
  await p.getByText("Corrected", { exact: true }).waitFor();
  assert.equal(await p.locator(".line.bad").count(), 0);
  assert.equal(await p.locator(".line.dim").count(), 1);
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await click("Continue with my correction");
  assert.equal(await step(2).inputValue(), "3y+6=24");
  await click("Check steps");
  await p.getByLabel("Fix Step 3", { exact: true }).waitFor();
  await click("Edit transcription");
  await step(3).press("Enter");
  await step(4).waitFor();
  console.log("Paste, first correction, downstream review and keyboard passed");
} finally {
  await browser.close();
}
