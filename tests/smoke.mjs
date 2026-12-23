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
  const accountsDisabled = page.waitForResponse("**/api/learn");
  await page.route("**/api/learn", (route) => route.fulfill({
    json: { configured: false, registration: false },
  }), { times: 1 });
  await page.goto(base);
  await page.getByRole("heading", { name: "Find the first math misstep" }).waitFor();
  await accountsDisabled;
  const signIn = page.getByRole("button", { name: "Sign in", exact: true });
  const dialog = page.getByRole("dialog", { name: "Classroom account" });
  await signIn.waitFor({ state: "hidden" });
  assert.equal(await page.getByRole("button", { name: "Create account" }).count(), 0);
  await page.getByRole("link", { name: "Try the worksheet checker" }).click();
  await page.waitForURL(base + "/workspace");
  await page.locator(".drop").waitFor();

  await page.route("**/api/learn", (route) => route.fulfill({ status: 503, json: { error: "Unavailable" } }), { times: 1 });
  await page.goto(base);
  await signIn.focus();
  await page.keyboard.press("Enter");
  await dialog.getByRole("alert").waitFor();
  await dialog.getByRole("link", { name: "Continue as a guest" }).waitFor();
  await page.route("**/api/learn", (route) => route.fulfill({
    json: { configured: true, registration: false, signedIn: false },
  }), { times: 1 });
  await dialog.getByRole("button", { name: "Retry", exact: true }).click();
  await dialog.getByLabel("Email", { exact: true }).waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Create account" }).count(), 0);
  await dialog.getByRole("button", { name: "Enter verification code" }).click();
  await dialog.getByRole("heading", { name: "Verify your email" }).waitFor();
  assert.equal(await dialog.getByRole("link", { name: "Open the local email inbox" }).count(), 0);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await signIn.evaluate((button) => button === document.activeElement));

  for (const [i, answer] of ["2x+6=14", "3/6+2/6", "7+4+2"].entries()) {
    await page.goto(base + "/workspace");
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
  await page.locator(".profile-menu > summary").click();
  await page.getByRole("button", { name: "Español" }).click();
  await page.getByText(/Solo los docentes autorizados/).waitFor();
  await page.getByRole("button", { name: "English" }).click();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(base);
  await page.getByRole("heading", { name: "Find the first math misstep" }).waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("link", { name: "Try the worksheet checker" }).click();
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
