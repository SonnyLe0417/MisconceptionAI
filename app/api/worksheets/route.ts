import { createHash, createHmac } from "node:crypto";
import { z } from "zod";
import { ApiError, readJson, sameOrigin } from "../../../lib/access";
import { authClient, learningAdmin, learningCommand, worksheetCommand } from "../../../lib/learning-server";
import { followUpPrompt, lineLength, scanBudget, worksheetProblem, worksheetProblems, type Problem, type ScanBudget, type WorksheetMistake } from "../../../lib/worksheet";
import { checkWorksheetCorrection, checkWorksheetProblem, worksheetPrefix } from "../../../lib/worksheet-check";
import { initialWorksheetMastery, verifyWorksheetAnswer, worksheetExercise } from "../../../lib/worksheet-practice";
import { previewMath } from "../../../lib/expression";
import { update } from "../../../lib/bkt";
import { prepareScan, transcribeWorksheet } from "../../../lib/worksheet-vision";

const payloadLimit = 5_400_000;
const work = z.uuid().optional();
const entry = z.string().trim().min(1).max(lineLength);
const action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("scan"), image: z.string().max(payloadLimit) }),
  z.strictObject({ action: z.literal("check"), problems: worksheetProblems.min(1), work }),
  z.strictObject({ action: z.literal("correct"), problem: worksheetProblem, work, fix: entry }),
  z.strictObject({ action: z.literal("follow-up"), problem: worksheetProblem, work, answer: entry }),
]);
const state = z.object({
  exercise: followUpPrompt.extend({ answer: z.string() }).nullable(),
  outcomes: z.array(z.boolean()),
});

function observation(actor: string, problem: Problem, finding: WorksheetMistake, work?: string) {
  const normalized = worksheetPrefix(problem, finding.index).map(line => previewMath(line) ?? line.trim());
  const progressProof = createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
  const proof = createHmac("sha256", process.env.SUPABASE_SECRET_KEY!)
    .update(JSON.stringify([actor, normalized])).digest("hex");
  return { work, proof, progressProof, skill: finding.diagnosis.certainty === "supported" ? finding.diagnosis.skill : null };
}

function mastery(outcomes: boolean[]) {
  return outcomes.reduce(update, initialWorksheetMastery);
}

async function actor(request: Request) {
  const client = await authClient(request);
  const { data, error } = await client.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError" && error.status !== 401 && error.status !== 403)
    throw new ApiError(503, "Sign-in service is temporarily unavailable.");
  if (!data.user?.email_confirmed_at) throw new ApiError(401, "Sign in with a verified email to continue.");
  return data.user.id;
}

async function budget(id: string, reserve: boolean) {
  const { data, error } = await learningAdmin().rpc("learning_scan_budget", { actor: id, reserve });
  if (!error && data?.error === "profile") throw new ApiError(403, "Set up an active account profile first.");
  const result = scanBudget.safeParse(data);
  if (error || !result.success) throw new ApiError(503, "The scan allowance is temporarily unavailable.");
  return result.data;
}

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown, allowance?: ScanBudget) {
  if (error instanceof ApiError) return json({ error: error.message, budget: allowance }, error.status);
  return json({ error: "The worksheet could not be processed. Try again.", budget: allowance }, 503);
}

export async function GET(request: Request) {
  try {
    const id = await actor(request);
    const available = !!process.env.OPENAI_API_KEY;
    return json({ available, budget: available ? await budget(id, false) : null });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  let allowance: ScanBudget | undefined;
  try {
    sameOrigin(request);
    const id = await actor(request);
    const message = action.safeParse(await readJson(request, payloadLimit));
    if (!message.success) throw new ApiError(400, "Check the worksheet details and try again.");
    const body = message.data;
    if (body.action === "check") {
      if (body.work) {
        const context = await learningCommand(id, "work", { id: body.work });
        if (context.readOnly) throw new ApiError(409, "This worksheet is not accepting changes.");
      }
      const results = body.problems.map(checkWorksheetProblem);
      if (body.work) {
        for (const [index, result] of results.entries()) {
          if (result.status === "mistake")
            await worksheetCommand(id, "check", observation(id, body.problems[index], result, body.work));
        }
      }
      return json({ results });
    }
    if (body.action === "correct") {
      const correction = checkWorksheetCorrection(body.problem, body.fix);
      if (!correction.valid || !correction.finding) return json({ valid: false });
      const event = observation(id, body.problem, correction.finding, body.work);
      const previous = state.parse(await worksheetCommand(id, "state", event));
      const exercise = previous.exercise ?? worksheetExercise(correction.finding, mastery(previous.outcomes), parseInt(event.proof.slice(0, 8), 16));
      const stored = state.parse(await worksheetCommand(id, "correct", { ...event, exercise }));
      return json({ valid: true, followUp: stored.exercise ? followUpPrompt.parse(stored.exercise) : undefined });
    }
    if (body.action === "follow-up") {
      const finding = checkWorksheetProblem(body.problem);
      if (finding.status !== "mistake" || finding.diagnosis.certainty !== "supported")
        throw new ApiError(409, "A supported diagnosis and verified correction are required.");
      const event = observation(id, body.problem, finding, body.work);
      const previous = state.parse(await worksheetCommand(id, "state", event));
      if (!previous.exercise) throw new ApiError(409, "Check your correction first.");
      const status = verifyWorksheetAnswer(body.answer, previous.exercise.answer);
      if (status === "review") return json({ status });
      const updated = state.parse(await worksheetCommand(id, "answer", { ...event, correct: status === "correct" }));
      return json({ status, mastery: mastery(updated.outcomes) });
    }
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new ApiError(503, "Automatic transcription is unavailable. You can enter the steps manually.");
    const photo = await prepareScan(body.image);
    allowance = await budget(id, true);
    if (!allowance.accepted) throw new ApiError(429, "You have used all 10 scans for today.");
    return json({ problems: await transcribeWorksheet(photo, key), budget: allowance });
  } catch (error) {
    return failure(error, allowance);
  }
}
