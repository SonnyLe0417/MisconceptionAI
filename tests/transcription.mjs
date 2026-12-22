import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.argv[2] || "http://localhost:3331";
const correct = ["4(x+3)=0", "4x+12=0", "4x=-12", "x=-3"];
const missingSigns = ["4(x+3)=0", "4x+12=0", "4x=12", "x=3"];
const worksheet = async (lines) => ({
  name: "worksheet.png", mimeType: "image/png",
  buffer: await sharp(Buffer.from(`<svg width="340" height="180" xmlns="http://www.w3.org/2000/svg"><rect width="340" height="180" fill="white"/>${lines.map((line, i) => `<text x="20" y="${35 + i * 36}" font-size="22" font-family="sans-serif">${line}</text>`).join("")}</svg>`)).png().toBuffer(),
});
const photo = await worksheet(correct);
const replacement = await worksheet(["2+3", "5"]);
const browser = await chromium.launch();

function review(page) {
  return page.getByRole("button", { name: "Confirm transcription and check", exact: true });
}
function step(page, i) {
  return page.getByRole("textbox", { name: `Step ${i}`, exact: true });
}
async function upload(page, payload, name = "Upload image") {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name, exact: true }).click();
  await (await chooser).setFiles(payload);
  await page.getByRole("img", { name: "Submitted math" }).waitFor();
}
async function pasteLines(page, lines) {
  await step(page, 1).evaluate((input, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  }, lines.join("\n"));
}

try {
  const manual = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const checked = [];
  let failNext = false;
  await manual.route("**/api/classroom/session", route => route.fulfill({ json: { member: null, connected: false, accounts: true } }));
  await manual.route("**/api/diagnose", route => {
    const body = route.request().postDataJSON();
    checked.push(body.work);
    if (failNext) {
      failNext = false;
      return route.fulfill({ status: 503, json: { error: "Synthetic network issue" } });
    }
    return route.continue({ postData: JSON.stringify({ ...body, judge: true }) });
  });
  await manual.goto(base + "/workspace", { waitUntil: "networkidle" });
  await upload(manual, photo);
  await manual.getByText(/Check minus signs/).waitFor();
  assert.ok(await review(manual).isDisabled());
  await pasteLines(manual, missingSigns);
  assert.equal(await step(manual, 4).inputValue(), "x=3");
  assert.equal(await manual.getByRole("button", { name: "Check steps", exact: true }).count(), 0);
  assert.equal(await manual.getByRole("button", { name: "Save private copy" }).count(), 0);
  assert.ok(await manual.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await step(manual, 1).press("Enter");
  await step(manual, 3).fill(correct[2]);
  await step(manual, 4).fill(correct[3]);
  assert.equal(checked.length, 0);
  failNext = true;
  await review(manual).click();
  await manual.getByRole("button", { name: "Retry", exact: true }).click();
  await manual.getByText(/No error detected/).waitFor();
  assert.deepEqual(checked, [correct, correct]);
  assert.equal(await manual.locator(".line.bad").count(), 0);
  await manual.getByRole("button", { name: "Save private copy" }).waitFor();
  assert.ok(await manual.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  const edit = manual.getByRole("button", { name: "Edit transcription" });
  await edit.click();
  assert.equal(await manual.getByRole("button", { name: "Save private copy" }).count(), 0);
  await step(manual, 3).fill(missingSigns[2]);
  await step(manual, 4).fill(missingSigns[3]);
  failNext = true;
  await review(manual).click();
  await manual.getByRole("button", { name: "Retry", exact: true }).waitFor();
  await step(manual, 3).fill(correct[2]);
  assert.equal(await manual.getByRole("button", { name: "Retry", exact: true }).count(), 0);
  assert.equal(await manual.getByRole("button", { name: "Save private copy" }).count(), 0);
  assert.equal(checked.length, 3);
  await step(manual, 3).fill(missingSigns[2]);
  await review(manual).click();
  await manual.locator(".line.bad").waitFor();
  assert.match(await manual.locator(".line.bad").innerText(), /3\s+.*12/s);
  await manual.getByText("How AI Diagnosed This", { exact: true }).click();
  await manual.getByText("Entered manually", { exact: true }).first().waitFor();
  assert.deepEqual(checked.at(-1), missingSigns);
  await edit.click();
  await manual.locator(".profile-menu > summary").click();
  await manual.getByRole("button", { name: "Español", exact: true }).click();
  await manual.keyboard.press("Escape");
  await manual.getByRole("button", { name: "Confirmar transcripción y revisar" }).waitFor();
  assert.ok(await manual.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await manual.getByRole("button", { name: /Reiniciar/ }).click();
  await manual.getByRole("button", { name: "Pizarra", exact: true }).click();
  await manual.getByLabel("Escribe aquí").click();
  await manual.getByRole("button", { name: "Escanear", exact: true }).click();
  await manual.getByRole("img", { name: "Trabajo enviado" }).waitFor();
  assert.ok(await manual.getByRole("button", { name: "Confirmar transcripción y revisar" }).isDisabled());
  assert.equal(checked.length, 4);
  await manual.close();

  const connected = await browser.newPage();
  await connected.route("**/api/classroom/session", route => route.fulfill({ json: {
    member: { room: "DEMO", scope: "a".repeat(43), role: "student" }, connected: true, accounts: true,
  } }));
  let releaseScan, finishScan;
  const scanPending = new Promise(resolve => { releaseScan = resolve; });
  const scanFinished = new Promise(resolve => { finishScan = resolve; });
  let scans = 0;
  await connected.route("**/api/scan", async route => {
    const current = ++scans;
    if (current === 1) await scanPending;
    try {
      await route.fulfill({ json: { lines: (current === 1 ? missingSigns : ["2+3", "5", "5"]).map((latex, i) => ({ latex, ...(i === 0 ? { confidence: 0.8 } : {}) })) } });
    } catch (error) { if (current !== 1) throw error; }
    finally { if (current === 1) finishScan(); }
  });
  await connected.goto(base + "/workspace", { waitUntil: "networkidle" });
  const scanStarted = connected.waitForRequest("**/api/scan");
  await upload(connected, photo);
  await scanStarted;
  await upload(connected, replacement, "Replace image");
  await step(connected, 2).waitFor();
  await connected.waitForFunction(() => document.querySelector('input[aria-label="Step 2"]')?.value === "5");
  releaseScan();
  await scanFinished;
  assert.equal(await step(connected, 1).inputValue(), "2+3");

  let releaseDiagnosis, finishDiagnosis;
  const diagnosisPending = new Promise(resolve => { releaseDiagnosis = resolve; });
  const diagnosisFinished = new Promise(resolve => { finishDiagnosis = resolve; });
  await connected.route("**/api/diagnose", async route => {
    await diagnosisPending;
    try { await route.fulfill({ json: {
      id: randomUUID(), index: 1, skill: 0, passed: true, uncertain: false,
      taxonomyId: "MC-DISTRIBUTION", question: "Stale result", hints: ["", "", ""],
    } }); }
    catch { /* The app may already have aborted this request. */ }
    finally { finishDiagnosis(); }
  }, { times: 1 });
  const diagnosisStarted = connected.waitForRequest("**/api/diagnose");
  await review(connected).click();
  await diagnosisStarted;
  await upload(connected, replacement, "Replace image");
  await connected.waitForFunction(() => document.querySelector('input[aria-label="Step 2"]')?.value === "5");
  releaseDiagnosis();
  await diagnosisFinished;
  await review(connected).waitFor();
  assert.equal(await connected.getByRole("heading", { name: "Your step check" }).count(), 0);
  assert.equal(await connected.getByRole("button", { name: "Retry", exact: true }).count(), 0);
  assert.equal(await connected.getByRole("button", { name: "Save private copy" }).count(), 0);

  await connected.route("**/api/diagnose", route => route.continue({ postData: JSON.stringify({ ...route.request().postDataJSON(), judge: true }) }));
  await step(connected, 3).fill("6");
  await review(connected).click();
  await connected.locator(".line.bad").waitFor();
  await connected.getByText("How AI Diagnosed This", { exact: true }).click();
  await connected.getByText("Handwriting estimate 80.0%", { exact: true }).waitFor();
  await connected.getByText("Handwriting scan · no estimate provided", { exact: true }).waitFor();
  await connected.getByText("Edited after handwriting scan", { exact: true }).waitFor();
  assert.equal(await connected.locator(".evidence code").last().innerText(), "6");
  console.log("Transcription confirmation, minus signs, real errors, retries, Spanish, whiteboard and stale responses passed");
} finally {
  await browser.close();
}
