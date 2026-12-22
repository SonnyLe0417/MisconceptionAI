import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://localhost:3245";
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 500) errors.push(r.url());
  });
  const text = (s) => page.getByText(s, { exact: true });
  await page.goto(base);
  await page.evaluate(() => {
    localStorage.mastery0 = "0.68";
    localStorage.room = "TESTROOM";
  });
  await page.locator(".profile-menu > summary").click();
  await page.getByRole("link", { name: "All settings" }).click();
  await text("Judge Demo Mode").click();
  await text("Check sample").click();
  await page.locator(".bad").waitFor();
  assert.equal(await page.locator(".bad").count(), 1);
  await text("How AI Diagnosed This").click();
  await text("MC-DISTRIBUTION").waitFor();
  await text("Passed: 0 final answers leaked").waitFor();
  await page.locator(".profile-menu > summary").click();
  await text("Español").click();
  await page.getByRole("checkbox", { name: "Alto contraste" }).check();
  await text("Texto grande").click();
  await page.keyboard.press("Escape");
  await text("Distribución incompleta")
    .or(page.getByText(/Paso 2 · Distribución/))
    .first()
    .waitFor();
  for (let i = 1; i <= 3; i++)
    await page.getByText(new RegExp("Pista " + i + " de 3")).click();
  await page.getByLabel("Corregir paso 2").fill("2x+6=14");
  await text("Verificar").click();
  await page.getByText(/Corregiste el paso/).waitFor();
  await text("Abrir informe de clase").click();
  await text("Crear actividad").click();
  await page.locator(".warmup article").first().waitFor();
  assert.equal(await page.locator(".warmup article").count(), 2);
  assert.equal(await page.evaluate(() => localStorage.mastery0), "0.68");
  assert.equal(await page.evaluate(() => localStorage.room), "TESTROOM");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await text("Ver impacto").click();
  await page.locator(".pipeline").waitFor();
  assert.deepEqual(errors, []);
  console.log("Judge journey, Spanish, data isolation and impact passed");
} finally {
  await browser.close();
}
