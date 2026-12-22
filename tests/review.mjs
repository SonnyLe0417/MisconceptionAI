import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(10000);
  let sent = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/")) sent++;
  });
  await page.goto((process.argv[2] || "http://localhost:3269") + "/review", {
    waitUntil: "networkidle",
  });
  const click = (s) => page.getByText(s, { exact: true }).click();
  let deferred = 0;
  for (const [i, [n, skill]] of [
    [1, 0],
    [2, 4],
    [-1, -1],
    [2, 1],
    [1, 3],
    [2, 2],
  ].entries()) {
    assert.ok(await page.locator(".blindReveal").isDisabled());
    assert.equal(await page.getByText("Reference", { exact: true }).count(), 0);
    await page.locator(".blindWork button").nth(n).click();
    if (skill >= 0) await page.selectOption(".blindChoice", String(skill));
    await click("Compare decisions");
    await page.getByText("Reference", { exact: true }).waitFor();
    if (await page.locator(".blindDecision").getByText(/General check/).count()) deferred++;
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click(i === 5 ? "View summary" : "Next case");
  }
  assert.deepEqual(
    await page.locator(".reviewTotals strong").allTextContents(),
    ["6 / 6", "6 / 6", deferred + " / 6"],
  );
  await click("Start again");
  await page.locator(".profile-menu > summary").click();
  await click("Español");
  await page.keyboard.press("Escape");
  await page.getByText("Comparar decisiones", { exact: true }).waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  assert.equal(sent, 0);
  console.log(
    "Six blind cases, summary, Spanish, mobile layout and zero API writes passed",
  );
} finally {
  await browser.close();
}
