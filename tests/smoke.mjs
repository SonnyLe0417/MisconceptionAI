import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1360, height: 900 },
  });
  const base = process.argv[2] || "http://localhost:3231";
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => console.log(e.message));
  await page.addInitScript(() => (localStorage.room = "QA-SMOKE"));
  assert.equal((await page.request.get(base + "/practice")).status(), 404);
  for (const path of ["generate", "submit"]) {
    const response = await page.request.post(base + "/api/practice/" + path, {
      data: { classCode: "DEMO" },
    });
    assert.equal(response.status(), 404);
  }
  for (const [i, answer] of ["2x+6=14", "3/6+2/6", "7+4+2"].entries()) {
    await page.goto(base);
    assert.equal(await page.locator('nav a[href="/practice"]').count(), 0);
    await page.locator(".example").nth(i).click();
    await page.getByText("Check steps").click();
    await page.locator(".bad").waitFor();
    await page.getByPlaceholder("Fix Step 2").fill(answer);
    await page.getByText("Check fix").click();
    await page.getByText(/You corrected step/).waitFor();
    console.log("sample", i);
  }
  await page.goto(base + "/teacher");
  await page.getByText("Generate warm-up").click();
  await page.locator(".formula").first().waitFor();
  console.log("corrections and warmup OK");
  await page.goto(base + "/impact");
  await page.getByText(/pseudonymous roster ID/).waitFor();
  await page.getByRole("button", { name: "Español" }).click();
  await page.getByText(/Solo los docentes autorizados/).waitFor();
  await page.getByRole("button", { name: "English" }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  await page.locator(".drop").waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  console.log("mobile OK");
} finally {
  await browser.close();
}
