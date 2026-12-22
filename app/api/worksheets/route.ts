import { z } from "zod";
import { ApiError, readJson, sameOrigin } from "../../../lib/access";
import { authClient, learningAdmin } from "../../../lib/learning-server";
import { scanBudget, worksheetProblems, type ScanBudget } from "../../../lib/worksheet";
import { checkWorksheetProblem } from "../../../lib/worksheet-check";
import { prepareScan, transcribeWorksheet } from "../../../lib/worksheet-vision";

const payloadLimit = 5_400_000;
const action = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("scan"), image: z.string().max(payloadLimit) }),
  z.strictObject({ action: z.literal("check"), problems: worksheetProblems.min(1) }),
]);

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
    if (message.data.action === "check") return json({ results: message.data.problems.map(checkWorksheetProblem) });
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new ApiError(503, "Automatic transcription is unavailable. You can enter the steps manually.");
    const photo = await prepareScan(message.data.image);
    allowance = await budget(id, true);
    if (!allowance.accepted) throw new ApiError(429, "You have used all 10 scans for today.");
    return json({ problems: await transcribeWorksheet(photo, key), budget: allowance });
  } catch (error) {
    return failure(error, allowance);
  }
}
