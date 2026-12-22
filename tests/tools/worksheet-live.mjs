import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";
import { request } from "playwright";
import sharp from "sharp";

// Requires the isolated local Supabase/Mailpit stack. Only --live sends a photo to OpenAI.
const base = new URL(process.argv[2] || "http://127.0.0.1:3331");
const live = process.argv.includes("--live");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname));
const mail = "http://127.0.0.1:54384";
const mailName = `worksheet-${randomUUID()}@example.com`;
const password = "Synthetic-worksheet-password-42";
const client = await request.newContext({ baseURL: base.origin, extraHTTPHeaders: { Origin: base.origin }, timeout: 65_000 });
const exec = promisify(execFile);

async function call(action, data, status = 200) {
  const response = await client.post("/api/learn?action=" + action, { data });
  const body = await response.json();
  assert.equal(response.status(), status, `${action}: ${body.error ?? response.status()}`);
  return body;
}

async function verificationCode() {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { messages } = await fetch(mail + "/api/v1/messages").then(response => response.json());
    const found = messages.find(message => message.To.some(recipient => recipient.Address === mailName));
    if (found) {
      const message = await fetch(mail + "/api/v1/message/" + found.ID).then(response => response.json());
      return (message.HTML || message.Text).match(/\b\d{6}\b/)?.[0];
    }
    await wait(350);
  }
  assert.fail("No local verification email arrived for the fixture account.");
}

async function sql(query) {
  const { stdout } = await exec("docker", ["exec", "supabase_db_misconception-learning", "psql", "-XAt", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", query]);
  return stdout.trim();
}

let verified = false;
let liveFailure;
try {
  assert.equal((await client.get("/api/worksheets")).status(), 401);
  await call("signup", { email: mailName, password });
  assert.equal((await client.post("/api/worksheets", { data: { action: "scan", image: "invalid" } })).status(), 401);
  const code = await verificationCode();
  assert.ok(code);
  await call("verify", { email: mailName, code });
  verified = true;
  await call("onboard", { name: "Synthetic worksheet student", role: "student" });
  const { profile } = await (await client.get("/api/learn")).json();
  assert.match(profile.id, /^[a-f0-9-]{36}$/i);
  const capability = await (await client.get("/api/worksheets")).json();
  assert.ok(capability.available, "The server did not find OPENAI_API_KEY.");
  assert.equal(capability.budget.remaining, 10);
  assert.equal((await client.post("/api/worksheets", { data: { action: "scan", image: "invalid" } })).status(), 400);
  assert.equal((await (await client.get("/api/worksheets")).json()).budget.remaining, 10);
  const positive = ["4(x+3)=0", "4x+12=0", "4x=-12", "x=-3"];
  const wrong = ["3(y+4)=24", "3y+4=24", "3y=20"];
  const system = ["a+b=5", "a-b=1"];
  const fixture = [positive, wrong, system];
  const makeProblems = () => fixture.map((lines, i) => ({ label: String(i + 1), kind: i === 2 ? "system" : "single", lines: lines.map(math => ({ math, unreadable: false })) }));
  const check = async problems => {
    const response = await client.post("/api/worksheets", { data: { action: "check", problems } });
    assert.equal(response.status(), 200);
    const { results } = await response.json();
    assert.deepEqual(results.map(result => result.status), ["correct", "mistake", "outside"]);
    assert.equal(results[1].index, 1);
  };
  await check(makeProblems());

  const svg = `<svg width="850" height="850" xmlns="http://www.w3.org/2000/svg"><rect width="850" height="850" fill="white"/><g fill="#20365e" font-size="36" font-family="Segoe Print, cursive">${fixture.map((lines, i) => {
    const top = [42, 300, 520][i];
    return `<text x="24" y="${top}">${i + 1}.</text>` + lines.map((math, j) => `<text x="84" y="${top + 50 * j}">${math}</text>`).join("");
  }).join("")}</g></svg>`;
  const jpeg = await sharp(Buffer.from(svg)).jpeg().toBuffer();
  const image = "data:image/jpeg;base64," + jpeg.toString("base64");
  if (live) {
    try {
      const started = performance.now();
      const response = await client.post("/api/worksheets", { data: { action: "scan", image } });
      const scan = await response.json();
      assert.equal(response.status(), 200, `Live OCR: ${scan.error ?? response.status()}`);
      assert.equal(scan.budget.remaining, 9);
      assert.deepEqual(scan.problems.map(value => value.kind), ["single", "single", "system"]);
      assert.deepEqual(scan.problems.map(value => value.lines.map(line => {
        assert.equal(line.unreadable, false);
        return line.math.replace(/\s/g, "").replaceAll("−", "-");
      })), fixture);
      await check(scan.problems);
      await call("independent", { title: "Private synthetic worksheet problem", lines: positive });
      console.log(`Live GPT-6 Luna: one synthetic worksheet, three problems, nine preserved lines, correct first-error feedback, and private save (${Math.round(performance.now() - started)} ms).`);
    } catch (error) {
      liveFailure = error;
    }
  }
  const remaining = (await (await client.get("/api/worksheets")).json()).budget.remaining;
  const permissions = await sql("select (not has_function_privilege('anon', 'public.learning_scan_budget(uuid,boolean)', 'execute')) and (not has_function_privilege('authenticated', 'public.learning_scan_budget(uuid,boolean)', 'execute')) and (not has_table_privilege('authenticated', 'learning.worksheet_scan_usage', 'select')) and (select relrowsecurity from pg_class where oid = 'learning.worksheet_scan_usage'::regclass);");
  assert.equal(permissions, "t");
  const reservations = await Promise.all(Array.from({ length: remaining + 3 }, () =>
    sql(`set role service_role; select public.learning_scan_budget('${profile.id}'::uuid, true)->>'accepted';`)));
  assert.equal(reservations.filter(stdout => stdout.endsWith("true")).length, remaining);
  assert.equal(reservations.filter(stdout => stdout.endsWith("false")).length, 3);
  const exhausted = await client.post("/api/worksheets", { data: { action: "scan", image } });
  assert.equal(exhausted.status(), 429);
  assert.equal((await exhausted.json()).budget.remaining, 0);
  await check(makeProblems());
  console.log("Local Supabase: verified authentication, independent math check, private quota, concurrent admissions, and HTTP 429 passed.");
  if (liveFailure) throw liveFailure;
} finally {
  try {
    if (verified) await call("delete", { password, confirmation: "DELETE" });
  } finally {
    await client.dispose();
  }
}
