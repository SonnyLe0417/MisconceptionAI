import assert from "node:assert/strict";
import { chromium } from "playwright";
import sharp from "sharp";
import { setTimeout as delay } from "node:timers/promises";

const base = process.argv[2] || "http://localhost:3331";
const browser = await chromium.launch();
const engineInput = (label, kind, ...lines) => ({ label, kind, lines: lines.map(math => ({ math, unreadable: false })) });
const problems = [
  engineInput("1", "single", "4(x+3)=0", "4x+12=0", "4x=-12", "x=-3"),
  engineInput("2", "single", "4+5", "10"),
  engineInput("3", "system", "x+y=2", "x-y=0"),
];
const budget = remaining => ({ remaining, accepted: remaining !== 0, resetsAt: "2035-01-01T00:00:00Z" });
const savedId = "e170cc8e-a951-4e1d-bfba-51328f4dd4ea";
const fixture = { name: "synthetic.png", mimeType: "image/png", buffer:
  await sharp({ create: { width: 500, height: 400, channels: 3, background: "#ffffff" } }).png().toBuffer() };

try {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  let scans = 0, checks = 0, saves = 0;
  let blockCheck;
  let failedScan = false;
  let exhausted = false;
  await page.route("**/api/learn**", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.get("libraryCover") === savedId) return route.fulfill({ contentType: fixture.mimeType, body: fixture.buffer });
    if (route.request().method() === "GET") return route.fulfill({ json: { configured: true, signedIn: true, profile: { id: "test", name: "Synthetic student", role: "student" } } });
    const action = query.get("action");
    const item = { id: savedId, title: "1", lines: problems[0].lines.map(line => line.math), updated_at: "2026-12-22T19:00:00Z", has_cover: true };
    if (action === "library") return route.fulfill({ json: { items: saves ? [item] : [], next: null } });
    if (action === "library-item") return route.fulfill({ json: item });
    assert.equal(action, "independent");
    const { cover, ...work } = route.request().postDataJSON();
    assert.deepEqual(work, { title: "1", lines: item.lines });
    assert.match(cover, /^\/9j\//);
    saves++;
    return route.fulfill({ json: { id: savedId } });
  });
  await page.route("**/api/worksheets", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { available: true, budget: budget(exhausted ? 0 : 10 - scans) } });
    const data = route.request().postDataJSON();
    if (data.action === "scan") {
      scans++;
      assert.match(data.image, /^data:image\/jpeg;base64,/);
      if (failedScan) return route.fulfill({ status: 504, json: { error: "Synthetic scan timeout.", budget: budget(10 - scans) } });
      if (exhausted) return route.fulfill({ status: 429, json: { error: "You have used all 10 scans for today.", budget: budget(0) } });
      return route.fulfill({ json: { problems, budget: budget(10 - scans) } });
    }
    if (data.action === "correct") {
      assert.deepEqual(data.problem, problems[1]);
      return route.fulfill({ json: data.fix === "9" ?
        { valid: true, followUp: { prompt: "7+3", question: "What changed between these lines?", input: "number" } } :
        { valid: false } });
    }
    if (data.action === "follow-up") {
      assert.deepEqual(data.problem, problems[1]);
      return route.fulfill({ json: { status: data.answer === "10" ? "correct" : "incorrect" } });
    }
    checks++;
    assert.deepEqual(data.problems, problems);
    if (blockCheck) await blockCheck;
    return route.fulfill({ json: { results: [{ status: "correct", strength: 3 }, {
      status: "mistake", index: 1,
      evidence: { original: "4+5", transformed: "10", line: "10", reason: "value-changed" },
      diagnosis: { certainty: "supported", skill: 16 },
      question: "What changed between these lines?", hints: ["Estimate the size first.", "Break the operation into smaller parts."],
    }, { status: "outside" }] } });
  });
  await page.goto(base + "/workspace", { waitUntil: "networkidle" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload image", exact: true }).click();
  await (await chooser).setFiles(fixture);
  await page.getByRole("heading", { name: "Review your worksheet" }).waitFor();
  const scan = page.getByRole("button", { name: "Scan worksheet", exact: true });
  assert.equal(scans, 0);
  await page.getByRole("button", { name: "Crop", exact: true }).click();
  await page.getByRole("slider", { name: /Top/ }).press("ArrowRight");
  await page.getByRole("button", { name: "Apply crop", exact: true }).click();
  await page.getByText(/Crop applied/).waitFor();
  await page.getByRole("button", { name: "Rotate", exact: true }).click();
  await page.getByRole("button", { name: "Restore original photo" }).click();
  await scan.click();
  await page.getByText(/9 of 10 scans left/).waitFor();
  const first = page.getByRole("group", { name: "Problem 1", exact: true });
  const second = page.getByRole("group", { name: "Problem 2", exact: true });
  assert.equal(await first.getByRole("textbox", { name: "Step 3" }).inputValue(), "4x=-12");
  assert.equal(await second.locator("button[aria-expanded]").getAttribute("aria-expanded"), "false");
  await first.locator("button[aria-expanded]").press("Enter");
  assert.equal(await first.getByRole("textbox", { name: "Step 3" }).count(), 0);
  await first.locator("button[aria-expanded]").press("Enter");
  assert.equal(await first.getByRole("textbox", { name: "Step 3" }).inputValue(), "4x=-12");
  assert.equal(await first.getByRole("button", { name: "Save to Library" }).count(), 0);
  assert.equal(checks, 0);
  const thirdOptions = first.getByLabel("Options for step 3", { exact: true });
  await thirdOptions.press("Enter");
  await first.getByRole("button", { name: "Mark unreadable" }).click();
  await first.getByText("Unreadable", { exact: true }).waitFor();
  assert.equal(await first.getByRole("button", { name: "Mark readable" }).count(), 0);
  await thirdOptions.press("Enter");
  await first.getByRole("button", { name: "Mark readable" }).click();
  assert.equal(await first.getByText("Unreadable", { exact: true }).count(), 0);
  const fourthOptions = first.getByLabel("Options for step 4", { exact: true });
  await fourthOptions.press("Enter");
  await fourthOptions.press("Escape");
  assert.equal(await first.getByRole("button", { name: "Split here" }).count(), 0);
  await fourthOptions.click();
  await first.getByRole("button", { name: "Split here" }).click();
  await page.getByRole("group", { name: "Problem 4", exact: true }).waitFor();
  await first.getByRole("button", { name: "Merge with next" }).click();
  await first.getByRole("button", { name: "Move problem down" }).click();
  await second.getByRole("button", { name: "Move problem up" }).click();
  await page.getByRole("button", { name: "Confirm transcription and check" }).click();
  await first.getByText(/Step 4 correctly/).waitFor();
  await second.getByText("Check step 2", { exact: true }).waitFor();
  await second.locator("button[aria-expanded]").click();
  await second.getByText(/First mistake at step 2/).waitFor();
  assert.equal(await second.getByRole("textbox", { name: "Step 2", exact: true }).getAttribute("aria-invalid"), "true");
  await second.getByText("This step changes the value of the calculation.").waitFor();
  assert.equal(await second.getByText("Estimate the size first.").count(), 0);
  await second.getByRole("button", { name: "Show a hint", exact: true }).click();
  await second.getByText("Estimate the size first.").waitFor();
  await second.getByRole("textbox", { name: "Corrected step" }).fill("11");
  await second.getByRole("button", { name: "Check correction" }).click();
  await second.getByText(/This correction didn’t pass/).waitFor();
  await second.getByRole("textbox", { name: "Corrected step" }).fill("9");
  await second.getByRole("button", { name: "Check correction" }).click();
  await second.getByRole("heading", { name: "Try one more" }).waitFor();
  await second.getByRole("textbox", { name: "Your answer" }).fill("11");
  await second.getByRole("button", { name: "Check answer" }).click();
  await second.getByText(/Try again. What changed between these lines/).waitFor();
  await second.getByRole("textbox", { name: "Your answer" }).fill("10");
  await second.getByRole("button", { name: "Check answer" }).click();
  await second.getByRole("button", { name: "Continue with correction" }).waitFor();
  assert.equal(await page.getByText(/^Outside the checker/).count(), 1);
  await first.getByRole("button", { name: "Save to Library" }).click();
  await first.getByRole("link", { name: "View in Library" }).waitFor();
  assert.equal(saves, 1);
  const step = first.getByRole("textbox", { name: "Step 3", exact: true });
  await step.fill("4x=12");
  assert.equal(await page.getByText(/First mistake at step 2/).count(), 0);
  assert.equal(await first.getByRole("link", { name: "View in Library" }).count(), 0);
  await step.fill("4x=-12");
  const delayed = Promise.withResolvers();
  blockCheck = delayed.promise;
  const sentCheck = page.waitForRequest(request => request.url().endsWith("/api/worksheets") && request.method() === "POST");
  await page.getByRole("button", { name: "Confirm transcription and check" }).click();
  await sentCheck;
  await step.fill("4x=12");
  delayed.resolve();
  blockCheck = undefined;
  await page.getByRole("button", { name: "Confirm transcription and check" }).waitFor();
  await delay(100);
  assert.equal(await page.getByText(/First mistake at step 2/).count(), 0);
  assert.equal(await step.inputValue(), "4x=12");
  page.on("dialog", dialog => dialog.accept());
  failedScan = true;
  await scan.click();
  await page.getByRole("alert").filter({ hasText: "Synthetic scan timeout." }).waitFor();
  assert.equal(await step.inputValue(), "4x=12");
  failedScan = false;
  exhausted = true;
  await scan.click();
  await page.getByRole("alert").filter({ hasText: "You have used all 10 scans for today." }).waitFor();
  assert.ok(await scan.isDisabled());
  assert.equal(await step.inputValue(), "4x=12");
  await page.getByRole("button", { name: "Add problem", exact: true }).click();
  const fourth = page.getByRole("group", { name: "Problem 4", exact: true });
  await fourth.getByRole("textbox", { name: "Step 1", exact: true }).evaluate((input, text) => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/plain", text);
    input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }));
  }, ["8+2", ...Array(12).fill("=10")].join("\n"));
  assert.equal(await fourth.getByRole("textbox", { name: "Step 2", exact: true }).inputValue(), "=10");
  assert.equal(await fourth.getByRole("textbox").count(), 14);
  const rows = fourth.locator(".worksheet-lines");
  assert.ok((await rows.boundingBox()).height < 13 * 64, "long problems should use compact single-row steps");
  await fourth.getByLabel("Options for step 13", { exact: true }).click();
  await fourth.getByRole("button", { name: "Remove step", exact: true }).click();
  assert.equal(await fourth.getByRole("textbox").count(), 13);
  for (const width of [375, 768, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.locator(".worksheet-photo").evaluate(sheet => window.scrollBy(0, sheet.getBoundingClientRect().top + 175));
  const imageTop = await page.locator(".worksheet-original").evaluate(card => card.getBoundingClientRect().top);
  assert.ok(imageTop >= 0 && imageTop <= 24, `photo should stay in view while reviewing steps, top ${imageTop}`);
  const actionBottom = await page.locator(".worksheet-review-actions").evaluate(bar => bar.getBoundingClientRect().bottom);
  assert.ok(actionBottom > 0 && actionBottom <= 900, "confirmation should stay reachable while reviewing steps");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Library", exact: true }).click();
  await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
  const saved = page.locator(".library-problem");
  await saved.locator("img").waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await saved.click();
  await page.waitForURL(`**/library/${savedId}`);
  await page.getByRole("heading", { name: "Saved steps", exact: true }).waitFor();
  await page.getByRole("img", { name: "Worksheet cover" }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(await page.locator(".library-content li").allTextContents(), problems[0].lines.map(line => line.math));
  console.log("Worksheet photo: compact steps, scan, thumbnail save, Library card and worksheet detail passed.");
} finally {
  await browser.close();
}
