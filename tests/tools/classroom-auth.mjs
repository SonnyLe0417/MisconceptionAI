import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { chromium, request } from "playwright";
import sharp from "sharp";
import { verifyProfileLayouts, verifyProfileZoom } from "./profile-layout.mjs";

const base = process.env.CLASSROOM_TEST_URL || "http://127.0.0.1:3331";
const mail = process.env.CLASSROOM_TEST_MAIL || "http://127.0.0.1:54384";
for (const url of [base, mail]) {
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname), "This test requires a disposable loopback Supabase stack.");
}
const tag = randomUUID().slice(0, 8);
const password = "Fixture-password-41";
const replacement = "Fixture-password-42";
const contexts = [];
async function context() {
  const client = await request.newContext({ baseURL: base, extraHTTPHeaders: { Origin: base } });
  contexts.push(client);
  return client;
}
async function call(client, action, data = {}, status = 200) {
  const response = await client.post("/api/learn?action=" + action, { data });
  const body = await response.json();
  assert.equal(response.status(), status, action + " expected " + status + " · " + JSON.stringify(body));
  return body;
}
async function tutor(client, data, status = 200) {
  const response = await client.post("/api/worksheets", { data });
  const body = await response.json();
  assert.equal(response.status(), status, data.action + " · " + JSON.stringify(body));
  return body;
}
async function session(client) {
  return (await client.get("/api/learn")).json();
}
async function emailCode(email, subject, previous) {
  for (let i = 0; i < 30; i++) {
    const data = await fetch(mail + "/api/v1/messages").then((response) => response.json());
    const found = data.messages.find((message) => message.ID !== previous &&
      message.Subject.includes(subject) && message.To.some((to) => to.Address === email));
    if (found) {
      const message = await fetch(mail + "/api/v1/message/" + found.ID).then((response) => response.json());
      const code = (message.HTML || message.Text).match(/\b\d{6}\b/)?.[0];
      assert.ok(code, "Email contains a six-digit code");
      return { id: found.ID, code };
    }
    await wait(350);
  }
  assert.fail("A local verification or recovery email was not delivered");
}

async function account(prefix, role, exerciseResend = false) {
  const client = await context();
  const email = `${prefix.toLowerCase()}-${tag}@example.com`;
  await call(client, "signup", { email, password });
  assert.equal((await session(client)).signedIn, false);
  await call(client, "signin", { email, password }, 401);
  await call(client, "onboard", { role, name: prefix }, 401);
  let message = await emailCode(email, "Verify");
  if (exerciseResend) {
    await wait(1350);
    await call(client, "resend", { email });
    message = await emailCode(email, "Verify", message.id);
  }
  await call(client, "verify", { email, code: message.code });
  await call(client, "onboard", { role, name: prefix });
  assert.equal((await session(client)).profile.role, role);
  return { client, email };
}

let browser;
try {
  const guest = await context();
  assert.equal((await session(guest)).registration, true);
  assert.equal((await session(guest)).localEmailInbox, "http://localhost:54384");
  await call(guest, "list", {}, 401);
  assert.equal((await guest.post("/api/diagnose", { data: { classCode: "DEMO", work: ["2+3", "6"] } })).status(), 200);
  const teacher = await account("Teacher-A", "teacher");
  const outsider = await account("Teacher-B", "teacher");
  const student = await account("Student-A", "student", true);
  const classmate = await account("Student-B", "student");
  await call(student.client, "rename", { name: "Verified student" });
  assert.equal((await session(student.client)).profile.name, "Verified student");
  await call(student.client, "onboard", { name: "Attempted role edit", role: "teacher" });
  assert.equal((await session(student.client)).profile.role, "student");
  const room = await call(teacher.client, "create-room", { name: "Algebra", description: "Verified workflow" });
  const extra = await call(teacher.client, "create-room", { name: "Second class", description: "" });
  assert.equal((await call(student.client, "join", { code: room.code })).id, room.id);
  await call(student.client, "join", { code: room.code });
  await call(student.client, "join", { code: extra.code });
  await call(classmate.client, "join", { code: room.code });
  assert.equal((await call(student.client, "list")).rooms.length, 2);
  await call(outsider.client, "room", { id: room.id }, 403);
  const studentId = (await session(student.client)).profile.id;
  const profilePhoto = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#6655dd" } }).png().toBuffer();
  const otherPhoto = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#559966" } }).png().toBuffer();
  const profile = { name: "Verified student", username: "Learner_" + tag, bio: "I enjoy geometry.", pronouns: "they/them", shareBio: false, sharePronouns: false };
  for (const [field, max, unit] of [["name", 80, "é"], ["username", 24, "a"], ["bio", 160, "🧮"], ["pronouns", 40, "í"]]) {
    for (const n of [max - 1, max, max + 1])
      await call(student.client, "save-profile", { ...profile, [field]: unit.repeat(n) }, n > max ? 400 : 200);
  }
  await call(student.client, "save-profile", { ...profile, photo: Buffer.from("not an uploaded image").toString("base64") }, 400);
  await call(student.client, "save-profile", { ...profile, photo: Buffer.alloc(1_000_001).toString("base64") }, 400);
  await call(guest, "save-profile", profile, 401);
  await call(student.client, "save-profile", { ...profile, photo: profilePhoto.toString("base64") });
  await call(classmate.client, "save-profile", { ...profile, username: profile.username.toUpperCase() }, 409);
  const viewPeer = async () => {
    const projection = await call(classmate.client, "room", { id: room.id });
    assert.equal(projection.roster, null);
    return projection.members.find(person => person.id === studentId);
  };
  const initialPhoto = await viewPeer();
  assert.equal(initialPhoto.username, profile.username.toLowerCase());
  assert.equal(initialPhoto.bio, undefined);
  assert.equal(initialPhoto.pronouns, undefined);
  assert.equal(initialPhoto.email, undefined);
  const photoUrl = "/api/learn?photo=" + studentId;
  const sharedPhoto = photoUrl + "&room=" + room.id;
  const servedPhoto = await classmate.client.get(sharedPhoto);
  assert.equal(servedPhoto.status(), 200);
  assert.equal(servedPhoto.headers()["content-type"], "image/webp");
  assert.equal(servedPhoto.headers()["cache-control"], "private, no-store");
  assert.equal((await teacher.client.get(sharedPhoto)).status(), 200);
  assert.equal((await classmate.client.get(photoUrl + "&room=" + extra.id)).status(), 403);
  assert.equal((await outsider.client.get(sharedPhoto)).status(), 403);
  assert.equal((await guest.get(sharedPhoto)).status(), 401);
  assert.equal((await classmate.client.get(photoUrl)).status(), 403);
  await call(student.client, "save-profile", { ...profile, shareBio: true, photo: otherPhoto.toString("base64") });
  const replaced = await viewPeer();
  assert.notEqual(replaced.photo, initialPhoto.photo);
  assert.equal(replaced.bio, profile.bio);
  assert.equal(replaced.pronouns, undefined);
  await call(student.client, "save-profile", { ...profile, sharePronouns: true, photo: null });
  const removed = await viewPeer();
  assert.equal(removed.photo, undefined);
  assert.equal(removed.bio, undefined);
  assert.equal(removed.pronouns, profile.pronouns);
  assert.equal((await classmate.client.get(sharedPhoto)).status(), 404);
  await call(student.client, "save-profile", { ...profile, shareBio: true, sharePronouns: true, photo: profilePhoto.toString("base64") });
  const assignment = await call(teacher.client, "assignment-create", { id: room.id, title: "Algebra worksheet", instructions: "Show each step.", due: "2030-12-01" });
  await call(student.client, "assignment-start", assignment, 403);
  await call(teacher.client, "assignment-state", { ...assignment, state: "published" });
  await call(teacher.client, "attachment-set", { ...assignment, name: "worksheet.pdf", mime: "application/pdf", content: Buffer.from("%PDF-1.7 fixture").toString("base64") });
  assert.equal((await student.client.get("/api/learn?attachment=" + assignment.id)).status(), 200);
  assert.equal((await outsider.client.get("/api/learn?attachment=" + assignment.id)).status(), 403);
  const draft = await call(student.client, "assignment-start", assignment);
  const lines = ["3(x+4)=21", "3x+4=21"];
  await call(student.client, "save", { ...draft, lines, revision: 0 });
  const fix = await call(student.client, "correct", { ...draft, lines, fix: "3x+12=21" });
  assert.equal(fix.valid, true);
  const secondDevice = await context();
  await call(secondDevice, "signin", { email: student.email, password });
  assert.deepEqual((await call(secondDevice, "work", draft)).work.lines, lines);
  assert.equal((await call(secondDevice, "list")).progress[0].verified, 1);
  const makeProblem = (...steps) => ({ kind: "single", label: "", lines: steps.map(math => ({ math, unreadable: false })) });
  const problem = makeProblem(...lines);
  const ambiguous = makeProblem("2x+7=15", "12x-3=-54");
  const scope = { work: draft.id };
  const report = async () => (await call(teacher.client, "room", { id: room.id })).tutoring;
  const { results } = await tutor(student.client, { action: "check", problems: [problem, ambiguous], ...scope });
  assert.deepEqual(results[0].diagnosis, { certainty: "supported", skill: 0 });
  assert.deepEqual(results[1].diagnosis, { certainty: "uncertain" });
  assert.equal((await report()).errors, 0, "Draft tutoring stays private until turn-in");
  assert.equal((await call(classmate.client, "room", { id: room.id })).tutoring, null);
  await tutor(classmate.client, { action: "check", problems: [problem], ...scope }, 403);
  await tutor(student.client, { action: "follow-up", problem, answer: "1", ...scope }, 409);
  const badCorrection = await tutor(student.client, { action: "correct", problem, fix: "3x+4=21", ...scope });
  assert.equal(badCorrection.valid, false);
  const repair = await tutor(student.client, { action: "correct", problem, fix: "3x+12=21", ...scope });
  assert.equal(repair.valid, true);
  assert.equal(repair.followUp.answer, undefined, "The expected answer stays on the server");
  const factors = /^(\d+)\(x\+(\d+)\)/.exec(repair.followUp.prompt);
  assert.ok(factors);
  const expected = String(Number(factors[1]) * Number(factors[2]));
  assert.notEqual(factors[1], "3");
  assert.notEqual(factors[2], "4");
  const repeatRepair = await tutor(secondDevice, { action: "correct", problem, fix: "x+4=7", ...scope });
  assert.deepEqual(repeatRepair, repair);
  assert.equal((await call(secondDevice, "list")).progress[0].verified, 1);
  const answer = { action: "follow-up", problem, ...scope };
  assert.deepEqual(await tutor(student.client, { ...answer, answer: "1/0" }), { status: "review" });
  const duplicate = await Promise.all([student.client, secondDevice].map(client => tutor(client, { ...answer, answer: "1" })));
  const firstMastery = 0.35 * 0.1 / (0.35 * 0.1 + 0.65 * 0.8);
  for (const response of duplicate) {
    assert.equal(response.status, "incorrect");
    assert.ok(Math.abs(response.mastery - (firstMastery + 0.12 * (1 - firstMastery))) < 1e-12);
  }
  assert.deepEqual(await tutor(secondDevice, { ...answer, answer: expected }), { status: "correct", mastery: duplicate[0].mastery });
  assert.equal((await tutor(student.client, { action: "correct", problem: ambiguous, fix: "x=4", ...scope })).followUp, undefined);
  await tutor(student.client, { action: "follow-up", problem: ambiguous, answer: "1", ...scope }, 409);
  const privateProblem = makeProblem("8-3", "4");
  const privateCorrection = await tutor(student.client, { action: "correct", problem: privateProblem, fix: "5" });
  const subtraction = /^(\d+)-(\d+)$/.exec(privateCorrection.followUp.prompt);
  assert.ok(subtraction);
  const privateAnswer = { action: "follow-up", problem: privateProblem, answer: String(Number(subtraction[1]) - Number(subtraction[2])) };
  const privateResult = await tutor(student.client, privateAnswer);
  const privatePosterior = 0.35 * 0.9 / (0.35 * 0.9 + 0.65 * 0.2);
  assert.equal(privateResult.status, "correct");
  assert.ok(Math.abs(privateResult.mastery - (privatePosterior + 0.12 * (1 - privatePosterior))) < 1e-12);
  assert.deepEqual(await tutor(secondDevice, privateAnswer), privateResult);
  const cookieState = await secondDevice.storageState();
  const authCookies = cookieState.cookies.filter((item) => /^misconception_auth(?:\.\d+)?$/.test(item.name));
  const combined = authCookies.sort((a, b) => a.name.localeCompare(b.name)).map((item) => item.value).join("");
  assert.ok(combined.startsWith("base64-"), "Local SSR auth session cookie is available");
  const expired = JSON.parse(Buffer.from(combined.slice(7), "base64url").toString("utf8"));
  expired.expires_at = Math.floor(Date.now() / 1000) - 3600;
  expired.refresh_token = "expired-local-fixture";
  const expiredClient = await request.newContext({
    baseURL: base,
    storageState: {
      origins: [],
      cookies: [{ ...authCookies[0], name: "misconception_auth", value: "base64-" + Buffer.from(JSON.stringify(expired)).toString("base64url") }],
    },
  });
  contexts.push(expiredClient);
  await call(expiredClient, "list", {}, 401);
  assert.deepEqual((await call(teacher.client, "assignment-submissions", assignment)).submissions, []);
  const turnIn = { ...draft, lines, revision: 1, retry: randomUUID() };
  await call(secondDevice, "submit", turnIn);
  await call(secondDevice, "submit", turnIn);
  assert.deepEqual(await report(), {
    errors: 2, uncertain: 1, corrected: 2, firstCorrect: 0, firstIncorrect: 1, solved: 1,
    predictions: [{ skill: 0, total: 1 }],
  });
  const submissions = await call(teacher.client, "assignment-submissions", assignment);
  assert.equal(submissions.submissions[0].versions.length, 1);
  await call(teacher.client, "assignment-review", { ...assignment, work: draft.id, version: 1, status: "Needs Revision", feedback: "Distribute to both terms." });
  await call(secondDevice, "submit", { ...draft, lines: ["3(x+4)=21", "3x+12=21"], revision: 2, retry: randomUUID() });
  await call(teacher.client, "assignment-review", { ...assignment, work: draft.id, version: 2, status: "Reviewed", feedback: "" });
  assert.equal((await call(teacher.client, "assignment-submissions", assignment)).submissions[0].versions.length, 2);

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(base);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const studentForm = page.getByRole("dialog", { name: "Classroom account" });
  await studentForm.getByLabel("Email", { exact: true }).fill(student.email);
  await studentForm.getByLabel("Password", { exact: true }).fill(password);
  await studentForm.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL(base + "/classroom");
  await page.locator(".profile-menu > summary").click();
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: base });
  await page.evaluate(() => navigator.clipboard.writeText("Z"));
  for (const [name, max] of [["Display name", 80], ["Username", 24], ["Bio (optional)", 160], ["Pronouns (optional)", 40]]) {
    const input = page.getByLabel(name, { exact: true });
    const original = await input.inputValue();
    await input.fill("A".repeat(max - 1));
    await page.getByText(`${max - 1} / ${max} characters`, { exact: true }).waitFor();
    await input.press("End");
    await input.press("Control+v");
    await page.getByText(`${max} / ${max} characters`, { exact: true }).waitFor();
    await input.press("Control+v");
    await page.getByText(`${max + 1} / ${max} characters · over the limit`, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Save profile" }).click();
    await page.getByText(/shorten the highlighted fields/i).waitFor();
    await input.fill(original);
  }
  await page.getByLabel("Profile photo", { exact: true }).setInputFiles({ name: "profile.png", mimeType: "image/png", buffer: otherPhoto });
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Remove photo" }).click();
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved.", { exact: true }).waitFor();
  assert.equal((await session(student.client)).profile.photo, null);
  await call(student.client, "save-profile", {
    name: "N".repeat(80), username: ("layout_" + tag).padEnd(24, "x"), bio: "B".repeat(160), pronouns: "P".repeat(40),
    shareBio: true, sharePronouns: true, photo: profilePhoto.toString("base64"),
  });
  await verifyProfileLayouts(browser, base, await student.client.storageState(), await classmate.client.storageState(), "Algebra");
  await verifyProfileZoom(base, await student.client.storageState());
  await call(student.client, "save-profile", { ...profile, shareBio: true, sharePronouns: true });
  await page.goto(base + "/classroom?work=" + draft.id);
  await page.getByLabel("Your steps").waitFor();
  assert.equal(await page.getByLabel("Your steps").inputValue(), "3(x+4)=21\n3x+12=21");

  const privateWork = await call(student.client, "independent", { title: "Private notes", lines });
  await call(teacher.client, "work", privateWork, 403);
  await call(teacher.client, "library", {}, 403);
  await call(guest, "library", {}, 401);
  assert.deepEqual(await call(classmate.client, "library"), { items: [], next: null });
  const initialLibrary = await call(student.client, "library");
  assert.deepEqual(initialLibrary.items.map(item => item.id), [privateWork.id]);
  assert.deepEqual(initialLibrary.items[0].lines, lines);
  assert.equal(initialLibrary.items[0].has_cover, false);
  await call(classmate.client, "library-item", privateWork, 404);
  await call(student.client, "library-item", draft, 404);
  await call(student.client, "library-cover-set", { ...privateWork, cover: Buffer.from("not a JPEG").toString("base64") }, 400);
  assert.equal((await call(student.client, "library-item", privateWork)).has_cover, false);
  await page.goto(base);
  await page.getByRole("link", { name: "Open Classroom" }).click();
  await page.getByRole("button", { name: "Private notes", exact: true }).click();
  await page.getByLabel("Your steps").waitFor();
  assert.equal(await page.getByLabel("Your steps").inputValue(), lines.join("\n"));
  await page.goto(base + "/workspace");
  await page.getByRole("button", { name: "Type steps", exact: true }).click();
  await page.getByLabel("Step 1", { exact: true }).fill("3+4");
  await page.getByLabel("Step 2", { exact: true }).fill("7");
  await page.getByRole("button", { name: "Save to Library" }).click();
  await page.waitForURL(base + "/library");
  const savedProblem = page.locator(".library-problem").filter({ hasText: "Independent worksheet" });
  await savedProblem.click();
  await page.getByRole("heading", { name: "Saved steps", exact: true }).waitFor();
  assert.deepEqual(await page.locator(".library-content li").allTextContents(), ["3+4", "7"]);
  await page.goto(base + "/library/" + privateWork.id);
  const coverChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add cover", exact: true }).click();
  await (await coverChooser).setFiles({ name: "synthetic-cover.png", mimeType: "image/png", buffer: profilePhoto });
  await page.getByRole("button", { name: "Replace cover", exact: true }).waitFor();
  await page.getByRole("img", { name: "Worksheet cover" }).waitFor();
  const coverLocation = "/api/learn?libraryCover=" + privateWork.id;
  const savedCover = await student.client.get(coverLocation);
  assert.equal(savedCover.status(), 200);
  assert.equal(savedCover.headers()["content-type"], "image/jpeg");
  assert.match(savedCover.headers()["cache-control"], /private, no-store/);
  assert.equal((await teacher.client.get(coverLocation)).status(), 404);
  assert.equal((await classmate.client.get(coverLocation)).status(), 404);
  assert.equal((await guest.get(coverLocation)).status(), 401);
  const cover = (await savedCover.body()).toString("base64");
  await call(classmate.client, "library-cover-set", { ...privateWork, cover }, 404);
  const extraProblems = await Promise.all(Array.from({ length: 20 }, (_, index) =>
    call(student.client, "independent", { title: `Library problem ${index + 1}`, lines, ...(index === 0 ? { cover } : {}) })));
  assert.equal((await call(student.client, "library-item", extraProblems[0])).has_cover, true);
  assert.equal((await student.client.get("/api/learn?libraryCover=" + extraProblems[0].id)).status(), 200);
  const firstLibraryPage = await call(student.client, "library");
  assert.equal(firstLibraryPage.items.length, 20);
  const older = await call(student.client, "library", { before: firstLibraryPage.next });
  assert.equal(older.items.length, 2);
  assert.equal(older.next, null);
  assert.equal(new Set([...firstLibraryPage.items, ...older.items].map(item => item.id)).size, extraProblems.length + 2);
  await page.goto(base + "/library");
  await page.getByRole("button", { name: "Load older problems" }).click();
  await page.locator(".library-problem").filter({ hasText: "Private notes" }).locator("img").waitFor();
  await page.goto(base + "/?judge=1");
  await page.waitForURL(base + "/workspace?judge=1");
  await page.getByRole("button", { name: "Check sample" }).click();
  await page.getByRole("link", { name: "Open class report" }).click();
  await page.getByText(/synthetic class data|sample diagnosis/i).first().waitFor();
  assert.deepEqual((await call(student.client, "work", privateWork)).work.lines, lines);

  const teacherPage = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const browserEmail = `homepage-teacher-${tag}@example.com`;
  await teacherPage.goto(base);
  await teacherPage.getByRole("button", { name: "Create account", exact: true }).click();
  const teacherForm = teacherPage.getByRole("dialog", { name: "Classroom account" });
  await teacherForm.getByLabel("Email", { exact: true }).fill(browserEmail);
  await teacherForm.getByLabel("Password", { exact: true }).fill(password);
  await teacherForm.getByRole("button", { name: "Create an account", exact: true }).click();
  await teacherForm.getByRole("heading", { name: "Verify your email" }).waitFor();
  assert.equal(await teacherForm.getByRole("link", { name: "Open the local email inbox" }).getAttribute("href"), "http://localhost:54384");
  assert.equal(teacherPage.url(), base + "/");
  const verification = await emailCode(browserEmail, "Verify");
  await teacherForm.getByLabel("Email code", { exact: true }).fill(verification.code);
  await teacherForm.getByRole("button", { name: "Verify your email" }).click();
  await teacherPage.getByLabel("Display name").fill("Homepage Teacher");
  await teacherPage.getByLabel("Account role").selectOption("teacher");
  await teacherPage.getByRole("button", { name: "Continue", exact: true }).click();
  await teacherPage.getByRole("button", { name: "Add class" }).click();
  await teacherPage.getByRole("button", { name: "Create classroom" }).waitFor();
  await teacherPage.getByRole("button", { name: "Close", exact: true }).click();
  await teacherPage.locator(".profile-menu > summary").click();
  await teacherPage.getByRole("link", { name: "Profile", exact: true }).click();
  await teacherPage.getByLabel("Username", { exact: true }).fill("teacher_" + tag);
  await teacherPage.getByRole("button", { name: "Save profile" }).click();
  await teacherPage.getByText("Profile saved.", { exact: true }).waitFor();
  await teacherPage.goto(base);
  const openClassroom = teacherPage.getByRole("link", { name: "Open Classroom" });
  await openClassroom.waitFor();
  assert.equal(teacherPage.url(), base + "/");
  assert.equal(await teacherPage.getByRole("button", { name: "Sign in", exact: true }).count(), 0);
  await openClassroom.click();
  await teacherPage.locator(".profile-menu > summary").click();
  await teacherPage.getByRole("button", { name: "Sign out", exact: true }).click();
  await teacherPage.waitForURL(base + "/");
  await teacherPage.goto(base);
  await teacherPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await teacherForm.getByRole("button", { name: "Forgot password" }).click();
  await teacherForm.getByLabel("Email", { exact: true }).fill(browserEmail);
  await teacherForm.getByRole("button", { name: "Recover your account" }).click();
  await teacherForm.getByRole("heading", { name: "Set a new password" }).waitFor();
  assert.equal(await teacherForm.getByRole("link", { name: "Open the local email inbox" }).getAttribute("target"), "_blank");
  const newCode = await emailCode(browserEmail, "Reset");
  await teacherForm.getByLabel("Email code", { exact: true }).fill(newCode.code);
  await teacherForm.getByLabel("New password").fill(replacement);
  await teacherForm.getByRole("button", { name: "Set a new password" }).click();
  await teacherForm.getByText("Password changed. Sign in with your new password.").waitFor();
  const browserTeacher = await context();
  await call(browserTeacher, "signin", { email: browserEmail, password: replacement });
  await call(browserTeacher, "delete", { password: replacement, confirmation: "DELETE" });

  await call(teacher.client, "archive", { id: room.id, archived: true });
  assert.equal((await classmate.client.get(sharedPhoto)).status(), 403);
  assert.deepEqual((await call(classmate.client, "room", { id: room.id })).members, []);
  assert.equal((await call(student.client, "work", draft)).readOnly, true);
  await call(teacher.client, "archive", { id: room.id, archived: false });
  assert.equal((await classmate.client.get(sharedPhoto)).status(), 200);
  await call(classmate.client, "leave", { id: room.id });
  assert.equal((await classmate.client.get(sharedPhoto)).status(), 403);
  await call(teacher.client, "remove", { id: room.id, student: (await session(student.client)).profile.id });
  await call(student.client, "work", draft, 403);
  assert.equal((await teacher.client.get(sharedPhoto)).status(), 404);
  assert.equal((await teacher.client.get(photoUrl + "&room=" + extra.id)).status(), 200);
  await call(student.client, "leave", { id: extra.id });
  await call(student.client, "password", { password, nextPassword: replacement });
  await call(student.client, "signout");
  await call(student.client, "list", {}, 401);
  await call(student.client, "recover", { email: student.email });
  const recovery = await emailCode(student.email, "Reset");
  await call(student.client, "reset", { email: student.email, code: recovery.code, password });
  await call(student.client, "signin", { email: student.email, password });
  assert.ok((await call(student.client, "work", privateWork)).work.id);

  if (process.env.CLASSROOM_TEST_EXPIRE_CODES === "1") {
    const expired = await context();
    const email = `expired-${tag}@example.com`;
    await call(expired, "signup", { email, password });
    const stale = await emailCode(email, "Verify");
    execFileSync("docker", ["exec", "-i", "supabase_db_misconception-learning", "psql", "-U", "postgres",
      "-v", "ON_ERROR_STOP=1", "-v", "student_email=" + email], {
      input: "update auth.users set confirmation_sent_at=now()-interval '2 hours' where email=:'student_email';\n",
      stdio: ["pipe", "pipe", "pipe"],
    });
    await call(expired, "verify", { email, code: stale.code }, 400);
  }

  await call(student.client, "delete", { password, confirmation: "DELETE" });
  await call(secondDevice, "list", {}, 401);
  await call(teacher.client, "delete", { password, confirmation: "DELETE" });
  await call(outsider.client, "delete", { password, confirmation: "DELETE" });
  await call(classmate.client, "delete", { password, confirmation: "DELETE" });
  console.log("PASS homepage auth, Mailpit, scoped classrooms, Library save and pagination, student isolation, progress sync, deletion and Judge isolation");
} finally {
  if (browser) await browser.close();
  await Promise.all(contexts.map((client) => client.dispose()));
}
