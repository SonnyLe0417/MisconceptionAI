import { evaluate } from "../../../lib/evaluation";
import { checkGuidance } from "../../../lib/safety";
import { z } from "zod";
import { DemoProvider, guard, provider } from "../../../lib/provider";
import { skills } from "../../../lib/taxonomy";
import {
  record,
  resolve,
  analytics,
  durableClassrooms,
  reserveAi,
  UNCLASSIFIED,
} from "../../../lib/db";
import { problem } from "../../../lib/math";
import { MathInputError } from "../../../lib/expression";
import { learningConfigured } from "../../../lib/learning-server";
import {
  ApiError,
  classCode,
  joinClassroom,
  memberFor,
  publicMember,
  readJson,
  requireMember,
  sameOrigin,
  sessionCookie,
  workProof,
} from "../../../lib/access";
const line = z.string().trim().min(1).max(200);
const work = z.array(line).min(1).max(20);
const json = (data: unknown, options?: ResponseInit) =>
  Response.json(data, {
    ...options,
    headers: { "Cache-Control": "no-store", ...options?.headers },
  });
function input<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, "Check your submission.");
  return parsed.data;
}
export async function GET(req: Request) {
  if (new URL(req.url).pathname !== "/api/classroom/session")
    return json({}, { status: 404 });
  try {
    return json({
      member: learningConfigured() ? null : publicMember(memberFor(req)),
      connected: Boolean(process.env.AI_API_KEY) && durableClassrooms,
      accounts: learningConfigured(),
    });
  } catch {
    return json(
      { error: "Classroom service is unavailable." },
      { status: 503 },
    );
  }
}
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const path = new URL(req.url).pathname.slice(5);
    const payload = await readJson(req, path === "scan" ? 3_601_024 : 32_768);
    if (learningConfigured() && (path === "classroom/join" || path === "classroom/leave"))
      throw new ApiError(404, "Use Classroom to manage account memberships.");
    if (path === "classroom/leave")
      return json(
        { ok: true },
        { headers: { "Set-Cookie": sessionCookie(req) } },
      );
    if (path === "classroom/join") {
      const { room, credential } = input(
        z.strictObject({
          room: classCode,
          credential: z.string().regex(/^[a-zA-Z0-9_-]{43}$/),
        }),
        payload,
      );
      if (!durableClassrooms)
        throw new ApiError(503, "Durable classroom storage is unavailable.");
      return json(
        { ok: true },
        {
          headers: {
            "Set-Cookie": sessionCookie(req, joinClassroom(room, credential)),
          },
        },
      );
    }
    const {
      classCode: code,
      judge,
      event,
      ...body
    } = input(
      z
        .object({
          event: z
            .object({
              skill: z
                .int()
                .min(0)
                .max(skills.length - 1),
              resolved: z.boolean(),
            })
            .nullish()
            .catch(null),
          judge: z.boolean().default(false),
          classCode,
        })
        .passthrough(),
      payload,
    );
    const publicMode = judge || code === "DEMO" || path === "evaluate";
    if (!publicMode && learningConfigured())
      throw new ApiError(403, "Open this classroom from your account.");
    const member = publicMode ? null : requireMember(req, code, path.startsWith("teacher/"));
    const connected = Boolean(member && process.env.AI_API_KEY);
    const engine = connected ? provider : new DemoProvider();
    switch (path) {
      case "evaluate":
        return json(await evaluate());
      case "scan": {
        const { image } = input(
          z.strictObject({
            image: z
              .string()
              .max(3600000)
              .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/),
          }),
          body,
        );
        if (member && connected) await reserveAi(member, 1);
        return json({ lines: await engine.scan(image) });
      }
      case "diagnose": {
        const data = input(z.strictObject({ work }), body);
        if (member) await reserveAi(member, 1, Date.now(), connected);
        const inspected = await engine.inspect(data.work);
        const operationEvidence = "match" in inspected && inspected.match?.source === "operation";
        const result = !judge && inspected.index >= 0 && !inspected.uncertain && !operationEvidence
          ? { ...inspected, uncertain: true, skill: 16, ...guard(16) }
          : inspected;
        const prefix =
          result.index < 0 ? data.work : data.work.slice(0, result.index + 1);
        const day = new Date().toISOString().slice(0, 10);
        return json({
          ...result,
          ...checkGuidance(result.skill, result.question, result.hints),
          id: member
            ? await record(
                member,
                result.index < 0
                  ? -1
                  : result.uncertain
                    ? UNCLASSIFIED
                    : result.skill,
                workProof(member, prefix),
                workProof(member, [day, ...prefix]),
              )
            : crypto.randomUUID(),
        });
      }
      case "verify-step": {
        const data = input(
          z.strictObject({ work, fix: line, id: z.uuid() }),
          body,
        );
        const valid = await engine.verify(data.work, data.fix);
        if (
          valid &&
          member &&
          !(await resolve(member, data.id, workProof(member, data.work)))
        )
          throw new ApiError(
            409,
            "This correction no longer matches a recorded diagnosis.",
          );
        return json({ valid });
      }
      case "teacher/analytics":
        return json(await analytics(code, judge, judge ? event : null));
      case "teacher/warmup": {
        const { rank } = await analytics(code, judge, judge ? event : null);
        return json({
          items: rank.slice(0, 2).map(({ skill }) => ({
            latex: problem(skill, 0.55, Math.floor(Math.random() * 100))[0],
            question: skills[skill][1],
          })),
        });
      }
      default:
        return json({}, { status: 404 });
    }
  } catch (e) {
    if (e instanceof MathInputError)
      return json({ error: e.message }, { status: 422 });
    if (e instanceof ApiError)
      return json(
        { error: e.message },
        {
          status: e.status,
          headers: e.retryAfter
            ? { "Retry-After": String(e.retryAfter) }
            : undefined,
        },
      );
    if (e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name))
      return json(
        { error: "The service timed out. Please retry." },
        { status: 504 },
      );
    return json(
      { error: "The service is temporarily unavailable. Please retry." },
      { status: 503 },
    );
  }
}
