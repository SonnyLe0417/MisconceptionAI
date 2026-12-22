import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { checkWorksheetProblem } from "../lib/worksheet-check";
import { prepareScan, transcribeWorksheet } from "../lib/worksheet-vision";
import type { Problem } from "../lib/worksheet";

const problem = (math: string[], kind: Problem["kind"] = "single"): Problem => ({
  label: "", kind, lines: math.map(text => ({ math: text, unreadable: false })),
});

test("each confirmed problem starts a fresh exact check and stops at its first error", () => {
  const correct = problem(["4(x+3)=0", "4x+12=0", "4x=-12", "x=-3"]);
  const wrong = problem(["3(y+4)=24", "3y+12=24", "3y=36", "y=12"]);
  const system = problem(["x+y=3", "x-y=1"], "system");
  const unreadable = problem(["5-8", "3"]);
  unreadable.lines[1].unreadable = true;
  const [first, second, third, fourth, fifth] = [correct, wrong, system, unreadable, problem(["4/0", "0"])].map(checkWorksheetProblem);
  assert.deepEqual(first, { status: "correct", strength: 3 });
  assert.equal(second.status, "mistake");
  if (second.status !== "mistake") assert.fail("Missing first mistake");
  assert.equal(second.index, 2);
  assert.equal(second.strength, 1);
  assert.ok(second.hint);
  assert.deepEqual(third, { status: "outside" });
  assert.deepEqual(fourth, { status: "review" });
  assert.equal(fifth.status, "outside");
  assert.deepEqual(checkWorksheetProblem(problem(["x=1", "x=1"])), { status: "correct", strength: undefined });
});

test("scan validates raster images and normalizes them without metadata", async () => {
  const image = await sharp({ create: { width: 50, height: 30, channels: 3, background: "white" } }).png().toBuffer();
  assert.match(await prepareScan("data:image/png;base64," + image.toString("base64")), /^data:image\/jpeg;base64,/);
  await assert.rejects(prepareScan("data:image/jpeg;base64," + image.toString("base64")), { status: 400 });
  await assert.rejects(prepareScan("https://example.test/a.png"), { status: 400 });
});

test("Luna integration requests schema-bound transcription and rejects malformed or incomplete output", async context => {
  const problems = [problem(["4x=-12", "x=-3"]), problem(["x+y=1", "x-y=2"], "system")];
  let payload: object = { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ problems }) }] }] };
  context.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(String(options.body));
    assert.equal(body.model, "gpt-6-luna");
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.equal(body.input[1].content[0].type, "input_image");
    return Response.json(payload);
  });
  assert.deepEqual(await transcribeWorksheet("data:image/jpeg;base64,AA==", "test-key"), problems);
  payload = { status: "incomplete", output: [] };
  await assert.rejects(transcribeWorksheet("", "test-key"), { status: 502 });
  payload = { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"problems":[{}]}' }] }] };
  await assert.rejects(transcribeWorksheet("", "test-key"), { status: 502 });
});
