import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { writeFile, mkdir, readdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const out = resolve(process.env.QA_OUTPUT || "output/remediation");
const browserPath = resolve("node_modules/.audit-browser");
await mkdir(out, { recursive: true });
const base = "http://127.0.0.1:3281",
  remote = "http://127.0.0.1:3282";
const registry = [];
const credential = (room, member, role) => {
  const value = randomBytes(32).toString("base64url");
  registry.push({
    room,
    member,
    role,
    digest: createHash("sha256").update(value).digest("hex"),
  });
  return { room, credential: value };
};
const runId = randomBytes(4).toString("hex").toUpperCase();
const teacher = credential("QA-A-" + runId, "teacher", "teacher");
const student = credential(teacher.room, "learner", "student");
const alternate = credential("QA-B-" + runId, "learner", "student");
const remoteTeacher = credential("QA-C-" + runId, "teacher", "teacher");
const env = {
  ...process.env,
  NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: process.env.QA_DB_URL || "file:./qa-remediation.db",
  PLAYWRIGHT_BROWSERS_PATH: browserPath,
  CLASSROOM_MEMBERS_JSON: JSON.stringify(registry),
  CLASSROOM_SESSION_SECRET: randomBytes(32).toString("base64url"),
};
for (const name of [
  "VERCEL",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "AI_BASE_URL",
  "AI_API_KEY",
])
  delete env[name];
const hosts = [];
const work = ["4(x+6)=40", "4x+6=40"];
function child(args, overrides = {}) {
  const processHandle = spawn(process.execPath, args, {
    env: { ...env, ...overrides },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let log = "";
  processHandle.stdout.on("data", (data) => (log += data));
  processHandle.stderr.on("data", (data) => (log += data));
  return {
    processHandle,
    result: once(processHandle, "close").then(([status]) => ({ status, log })),
  };
}
async function start(origin, overrides = {}) {
  const process = child(
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      new URL(origin).port,
    ],
    overrides,
  );
  hosts.push(process);
  for (let i = 0; i < 24; i++) {
    try {
      if ((await fetch(origin, { signal: AbortSignal.timeout(1400) })).ok)
        return process;
    } catch {}
    if (process.processHandle.exitCode !== null) break;
    await delay(500);
  }
  process.processHandle.kill();
  throw Error((await process.result).log || "Server unavailable");
}
async function post(origin, path, data, cookie, room = "DEMO") {
  const headers = {
    "Content-Type": "application/json",
    ...(cookie ? { cookie } : {}),
  };
  const response = await fetch(origin + "/api/" + path, {
    method: "POST",
    headers,
    body: JSON.stringify(
      path.startsWith("classroom/") ? data : { classCode: room, ...data },
    ),
    signal: AbortSignal.timeout(26000),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}
async function joinMember(origin, access) {
  const result = await post(origin, "classroom/join", access);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.ok(result.cookie);
  return result.cookie;
}
const results = [];
let browserFailures = 0;
async function verify(name, fn) {
  try {
    results.push({ name, status: "pass", detail: await fn() });
  } catch (error) {
    results.push({ name, status: "fail", detail: String(error.stack) });
  }
  console.log(JSON.stringify(results.at(-1)));
  await writeFile(
    join(out, "regressions.json"),
    JSON.stringify(results, null, 2),
  );
}
let stub, browser;
try {
  const local = await start(base);
  const legacy = (async () => {
    const rows = [];
    for (const name of (await readdir("tests"))
      .filter((name) => name.endsWith(".mjs") && name !== "local-checks.mjs")
      .sort()) {
      const run = await child(["--import", "tsx", "tests/" + name, base])
        .result;
      await writeFile(join(out, "browser-" + name + ".log"), run.log);
      rows.push({ name, exit: run.status });
      if (run.status !== 0) browserFailures++;
      console.log(JSON.stringify(rows.at(-1)));
      await writeFile(
        join(out, "existing-browser.json"),
        JSON.stringify(rows, null, 2),
      );
    }
  })();
  const teacherCookie = await joinMember(base, teacher),
    studentCookie = await joinMember(base, student);
  const summary = () =>
    post(base, "teacher/analytics", {}, teacherCookie, teacher.room);
  const before = (await summary()).body.total;
  await verify(
    "S-01 private reports and writes require classroom membership and teacher access",
    async () => {
      assert.equal(
        (await post(base, "teacher/analytics", {}, undefined, teacher.room))
          .status,
        401,
      );
      assert.equal(
        (await post(base, "diagnose", { work }, undefined, teacher.room))
          .status,
        401,
      );
      assert.equal(
        (await post(base, "teacher/warmup", {}, studentCookie, teacher.room))
          .status,
        403,
      );
      assert.equal(
        (
          await post(
            base,
            "teacher/analytics",
            {},
            teacherCookie,
            alternate.room,
          )
        ).status,
        403,
      );
      const result = await summary();
      assert.equal(result.status, 200);
      return { total: result.body.total };
    },
  );
  let saved;
  await verify(
    "R-03 membership and one-day deduplication preserve diagnosis integrity",
    async () => {
      const first = await post(
        base,
        "diagnose",
        { work },
        studentCookie,
        teacher.room,
      );
      const duplicate = await post(
        base,
        "diagnose",
        { work: ["4( x + 6 ) = 40", "4x + 6 = 40"] },
        studentCookie,
        teacher.room,
      );
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.equal(duplicate.body.id, first.body.id);
      saved = first.body.id;
      const verified = await post(
        base,
        "verify-step",
        { work, fix: "4x+24=40", id: saved },
        studentCookie,
        teacher.room,
      );
      assert.deepEqual(verified.body, { valid: true });
      assert.equal((await summary()).body.total, before + 1);
    },
  );
  await verify(
    "AI-02 unclassified work stays out of skills and warm-ups",
    async () => {
      const row = await post(
        base,
        "diagnose",
        { work: ["23(x+11)=187", "7x-13=5"] },
        studentCookie,
        teacher.room,
      );
      assert.equal(row.status, 200);
      assert.equal(row.body.uncertain, true);
      const after = await summary();
      assert.ok(after.body.unclassified >= 1);
      assert.ok(!after.body.rank.some((x) => x.skill === 16));
      const warmup = await post(base,"teacher/warmup",{},teacherCookie,teacher.room);
      assert.equal(warmup.status,200);
      assert.equal(warmup.body.items.length,1);
      return { unclassified: after.body.unclassified };
    },
  );
  await verify(
    "Judge reports remain independent of private room events",
    async () => {
      const old = (await summary()).body;
      assert.equal(
        (
          await post(
            base,
            "diagnose",
            { work, judge: true },
            studentCookie,
            teacher.room,
          )
        ).status,
        200,
      );
      const example = await post(
        base,
        "teacher/analytics",
        { judge: true },
        undefined,
        teacher.room,
      );
      assert.equal(example.body.temporary, true);
      assert.deepEqual((await summary()).body, old);
    },
  );
  const chromiumOptions = process.env.PLAYWRIGHT_BROWSERS_PATH
    ? {}
    : {
        executablePath: resolve(
          browserPath,
          "chromium_headless_shell-1260/chrome-headless-shell-win64/chrome-headless-shell.exe",
        ),
      };
  browser = await chromium.launch({
    ...chromiumOptions,
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
    ],
  });
  await verify(
    "S-05 selecting another source stops the active camera track",
    async () => {
      const ctx = await browser.newContext({ permissions: ["camera"] });
      try {
        const p = await ctx.newPage();
        await p.goto(base + "/workspace");
        await p.getByRole("button", { name: "Use camera" }).click();
        await p.waitForFunction(
          () => document.querySelector("video")?.videoWidth > 0,
        );
        await p.evaluate(() => {
          window.qaVideoTrack = document
            .querySelector("video")
            .srcObject.getTracks()[0];
        });
        await p.locator(".example").first().click();
        await p.getByText("Review your work").waitFor();
        assert.equal(
          await p.evaluate(() => window.qaVideoTrack.readyState),
          "ended",
        );
      } finally {
        await ctx.close();
      }
    },
  );
  await verify(
    "R-01 and R-02 protocol and upstream errors recover through Retry",
    async () => {
      for (const errorResponse of [
        { status: 503, json: { error: "Service unavailable." } },
        { status: 200, json: { n: 6 } },
      ]) {
        const p = await browser.newPage();
        try {
          await p.route(
            "**/api/diagnose",
            (route) => route.fulfill(errorResponse),
            { times: 1 },
          );
          await p.goto(base + "/workspace");
          await p.locator(".example").first().click();
          await p.getByText("Check steps", { exact: true }).click();
          await p.getByRole("button", { name: "Retry", exact: true }).click();
          await p.getByLabel("Fix Step 2").waitFor();
        } finally {
          await p.close();
        }
      }
    },
  );
  const model = { mode: "healthy", requests: 0 };
  stub = createServer(async (req, res) => {
    let value = "";
    for await (const part of req) value += part;
    const data = JSON.parse(value || "{}");
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url.endsWith("/class_summary"))
      return send(model.mode === "database-down" ? 503 : 200, []);
    if (req.url.endsWith("/class_record"))
      return send(200, crypto.randomUUID());
    if (req.url.endsWith("/class_reserve_ai"))
      return send(200, model.mode !== "quota");
    model.requests++;
    if (model.mode === "timeout") return;
    if (model.mode === "invalid") return send(200, { choices: [] });
    const image = data.messages
      .at(-1)
      .content.some((x) => x.type === "image_url");
    const content = image
      ? { lines: [{ latex: "4(x+6)=40", box: [0, 0, 1, 1] }] }
      : { skill: model.mode === "defer" ? null : 0 };
    send(200, { choices: [{ message: { content: JSON.stringify(content) } }] });
  });
  stub.listen(0, "127.0.0.1");
  await once(stub, "listening");
  const stubUrl = "http://127.0.0.1:" + stub.address().port;
  await start(remote, {
    AI_API_KEY: "synthetic-remediation-key",
    AI_BASE_URL: stubUrl,
    SUPABASE_URL: stubUrl,
    SUPABASE_SECRET_KEY: "synthetic-storage-key",
  });
  const remoteCookie = await joinMember(remote, remoteTeacher);
  const connected = (path, data) =>
    post(remote, path, data, remoteCookie, remoteTeacher.room);
  await verify(
    "Connected classification uses one provider call after exact verification",
    async () => {
      const before = model.requests;
      const result = await connected("diagnose", { work });
      assert.equal(result.status, 200);
      assert.equal(result.body.skill, 0);
      assert.equal(model.requests, before + 1);
    },
  );
  await verify(
    "Connected OCR adapter accepts the reviewed response schema",
    async () => {
      const scan = await connected("scan", {
        image: "data:image/jpeg;base64,AA==",
      });
      assert.equal(scan.status, 200);
      assert.equal(scan.body.lines[0].latex, "4(x+6)=40");
    },
  );
  await verify(
    "S-02 rejected quota prevents spending through the API",
    async () => {
      model.mode = "quota";
      const current = model.requests;
      assert.equal((await connected("diagnose", { work })).status, 429);
      assert.equal(model.requests, current);
      model.mode = "healthy";
    },
  );
  for (const [mode, path, status] of [
    ["invalid", "diagnose", 503],
    ["database-down", "teacher/analytics", 503],
    ["timeout", "diagnose", 504],
  ]) {
    await verify(
      "R-01 service failure " + mode + " is handled as an upstream error",
      async () => {
        model.mode = mode;
        try {
          assert.equal(
            (await connected(path, path === "diagnose" ? { work } : {})).status,
            status,
          );
        } finally {
          model.mode = "healthy";
        }
      },
    );
  }
  await verify("RC-03 repeats refresh teacher rankings and preserve correction credit", async () => {
    const origin = "http://127.0.0.1:3284";
    await start(origin, { AI_API_KEY: "synthetic-remediation-key", AI_BASE_URL: stubUrl });
    const cookie = await joinMember(origin, remoteTeacher);
    const call = (path, data) => post(origin, path, data, cookie, remoteTeacher.room);
    const initial = await call("diagnose", { work });
    assert.equal(initial.status, 200);
    assert.equal(initial.body.uncertain, false);
    const id = initial.body.id;
    assert.deepEqual((await call("verify-step", { work, id, fix: "4x+24=40" })).body,
      { valid: true });
    model.mode = "defer";
    try {
      const deferred = await call("diagnose", { work });
      assert.equal(deferred.status, 200);
      assert.equal(deferred.body.id, id);
      assert.equal(deferred.body.uncertain, true);
      const { body } = await call("teacher/analytics", {});
      assert.equal(body.total, 1);
      assert.equal(body.unclassified, 1);
      assert.deepEqual(body.rank, []);
      assert.deepEqual((await call("teacher/warmup", {})).body.items, []);
    } finally {
      model.mode = "healthy";
    }
    const restored = await call("diagnose", { work });
    assert.equal(restored.status, 200);
    assert.equal(restored.body.id, id);
    assert.equal(restored.body.uncertain, false);
    const { body } = await call("teacher/analytics", {});
    assert.equal(body.total, 1);
    assert.equal(body.unclassified, 0);
    assert.equal(body.rank[0].skill, 0);
    assert.equal(body.rate, 100);
    assert.equal((await call("teacher/warmup", {})).body.items.length, 1);
  });
  await verify("Eight concurrent authorized diagnoses produce eight distinct events", async () => {
    const prior = (await summary()).body.total;
    const startTime = performance.now();
    const rows = await Promise.all(Array.from({length:8},(_,i) =>
      post(base,"diagnose",{work:[String(71+i)+"+7",String(79+i)]},studentCookie,teacher.room)));
    assert.deepEqual(rows.map(row=>row.status),Array(8).fill(200));
    assert.equal(new Set(rows.map(row=>row.body.id)).size,8);
    assert.equal((await summary()).body.total,prior+8);
    return { count:8, elapsedMs:Math.round(performance.now()-startTime) };
  });
  await verify("R-04 missing durable storage disables private join", async () => {
    const disabled="http://127.0.0.1:3283";
    await start(disabled,{VERCEL:"1",DATABASE_URL:""});
    assert.equal((await post(disabled,"classroom/join",teacher)).status,503);
    assert.equal((await post(disabled,"teacher/analytics",{})).status,200);
  });
  await legacy;
  const beforeRestart = (await summary()).body;
  local.processHandle.kill();
  await local.result;
  await start(base);
  await verify(
    "R-04 private records persist across process restart",
    async () => {
      const result = await summary();
      assert.equal(result.status, 200);
      assert.equal(result.body.temporary, false);
      assert.equal(result.body.total, beforeRestart.total);
      assert.ok(result.body.total > 0);
    },
  );
  if (browserFailures || results.some((result) => result.status !== "pass")) {
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close();
  if (stub) {
    stub.closeAllConnections();
    await new Promise((resolve) => stub.close(resolve));
  }
  for (const host of hosts)
    if (host.processHandle.exitCode === null) host.processHandle.kill();
  await Promise.all(hosts.map((host) => host.result));
}
