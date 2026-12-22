import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { checkWorksheetCorrection, checkWorksheetProblem } from "../lib/worksheet-check";
import { initialWorksheetMastery, verifyWorksheetAnswer, worksheetExercise } from "../lib/worksheet-practice";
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
  assert.equal(second.evidence.reason, "solution-set-changed");
  assert.equal(second.evidence.line, "3y=36");
  assert.ok(second.question);
  assert.deepEqual(third, { status: "outside" });
  assert.deepEqual(fourth, { status: "review" });
  assert.equal(fifth.status, "outside");
  assert.deepEqual(checkWorksheetProblem(problem(["x=1", "x=1"])), { status: "correct", strength: undefined });
});

test("evidence preserves the original transition and labels only a matching error pattern", () => {
  const result = checkWorksheetProblem(problem(["3(x + 2)", " 3x + 2 ", "x + 2"]));
  assert.equal(result.status, "mistake");
  if (result.status !== "mistake") return;
  assert.equal(result.index, 1);
  assert.deepEqual(result.evidence, {
    original: "3(x + 2)", transformed: "3x + 2", line: " 3x + 2 ", reason: "expression-changed",
  });
  assert.deepEqual(result.diagnosis, { certainty: "supported", skill: 0 });
  assert.match(result.question, /terms inside the parentheses/);

  const ambiguous = checkWorksheetProblem(problem(["2x+7=15", "12x-3=-54"]));
  assert.equal(ambiguous.status, "mistake");
  if (ambiguous.status !== "mistake") return;
  assert.equal(ambiguous.evidence.reason, "solution-set-changed");
  assert.deepEqual(ambiguous.diagnosis, { certainty: "uncertain" });
  assert.equal(worksheetExercise(ambiguous, initialWorksheetMastery, 0), undefined);

  const falseEquality = checkWorksheetProblem(problem(["2+2=5"]));
  assert.equal(falseEquality.status, "mistake");
  if (falseEquality.status === "mistake") {
    assert.deepEqual(falseEquality.evidence, {
      original: "2+2", transformed: "5", line: "2+2=5", reason: "false-equality",
    });
  }
  const valueChange = checkWorksheetProblem(problem(["2+2", "5"]));
  assert.equal(valueChange.status === "mistake" && valueChange.evidence.reason, "value-changed");
});

test("checks corrections against the original prefix and accepts alternative valid methods", () => {
  assert.equal(checkWorksheetProblem(problem(["3(x+2)=24", "x+2=8", "x=6"])).status, "correct");
  const work = problem(["3(x+2)=24", "3x+2=24", "x=22/3"]);
  assert.equal(checkWorksheetCorrection(work, "3x+6=24").valid, true);
  assert.equal(checkWorksheetCorrection(work, "x+2=8").valid, true);
  assert.equal(checkWorksheetCorrection(work, "3(x+2)=24").valid, false);
  assert.equal(checkWorksheetCorrection(work, "3x+2=24").valid, false);
  assert.equal(checkWorksheetCorrection(problem(["2+2=5"]), "2+2=4").valid, true);
  assert.equal(checkWorksheetCorrection(problem(["2+2=5"]), "2+3=5").valid, false);
});

test("follow-up changes the operands and verifies an exact numeric answer", () => {
  const finding = checkWorksheetProblem(problem(["3(x+2)", "3x+2"]));
  assert.equal(finding.status, "mistake");
  if (finding.status !== "mistake") return;
  const practice = worksheetExercise(finding, initialWorksheetMastery, 0);
  assert.ok(practice);
  assert.match(practice.prompt, /^\d+\(x\+\d+\)=\d+x\+\\square$/);
  assert.doesNotMatch(practice.prompt, /^3\(|\(x\+2\)/);
  assert.equal(verifyWorksheetAnswer(practice.answer, practice.answer), "correct");
  assert.equal(verifyWorksheetAnswer(`${practice.answer} * 2/2`, practice.answer), "correct");
  assert.equal(verifyWorksheetAnswer("1", practice.answer), "incorrect");
  for (const input of ["x-x", "1/0", "4=4"])
    assert.equal(verifyWorksheetAnswer(input, practice.answer), "review");

  const subtraction = checkWorksheetProblem(problem(["8-3", "4"]));
  assert.equal(subtraction.status, "mistake");
  if (subtraction.status === "mistake")
    assert.match(worksheetExercise(subtraction, initialWorksheetMastery, 4)?.prompt ?? "", /^\d+-\d+$/);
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
