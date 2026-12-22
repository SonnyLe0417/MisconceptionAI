import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { ApiError, readJson, sameOrigin } from "../../../lib/access";
import { MathInputError, previewMath } from "../../../lib/expression";
import { authClient, learningAdmin, learningCommand, learningConfigured, profileCommand, worksheetCommand } from "../../../lib/learning-server";
import { profileLength, profileLimits, profilePhotoLimit } from "../../../lib/profile";
import { libraryCoverBytes, libraryCoverDimension, libraryCursor, libraryEntry, libraryPageSize } from "../../../lib/library";
import { DemoProvider } from "../../../lib/provider";
import { checkWorksheetProblem } from "../../../lib/worksheet-check";

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const id = z.uuid();
const email = z.email().max(254).transform((s) => s.toLowerCase());
const password = z.string().min(1).max(72);
const newPassword = password.min(10);
const code = z.string().trim().regex(/^\d{6,10}$/);
const name = z.string().trim().min(1).max(80);
const profileText = (limit: number) => z.string().refine(s => profileLength(s) <= limit && !s.includes("\0")).transform(s => s.trim());
const role = z.enum(["teacher", "student"]);
const roomDetails = { name, description: z.string().trim().max(1000) };
const assignmentDetails = {
  title: z.string().trim().min(1).max(120),
  instructions: z.string().trim().max(8000),
  due: z.iso.date().nullable(),
};
const lines = z.array(z.string().trim().min(1).max(200)).max(20);
const coverCharacters = 4 * Math.ceil(libraryCoverBytes / 3);
const coverData = z.string().min(12).max(coverCharacters).regex(/^[a-zA-Z0-9+/]+={0,2}$/);
const work = { id, lines, revision: z.int().min(0).max(2147483646) };
const schemas = {
  signup: z.strictObject({ email, password: newPassword }),
  signin: z.strictObject({ email, password }),
  verify: z.strictObject({ email, code }),
  resend: z.strictObject({ email }),
  recover: z.strictObject({ email }),
  reset: z.strictObject({ email, code, password: newPassword }),
  password: z.strictObject({ password, nextPassword: newPassword }),
  delete: z.strictObject({ password, confirmation: z.literal("DELETE") }),
  signout: z.strictObject({}),
  onboard: z.strictObject({ name, role }),
  rename: z.strictObject({ name }),
  "save-profile": z.strictObject({
    name: profileText(profileLimits.name).refine(Boolean),
    username: z.string().max(profileLimits.username).regex(/^[a-zA-Z0-9_]*$/).toLowerCase(),
    bio: profileText(profileLimits.bio),
    pronouns: profileText(profileLimits.pronouns),
    shareBio: z.boolean(), sharePronouns: z.boolean(),
    photo: z.string().min(12).max(4 * Math.ceil(profilePhotoLimit / 3)).regex(/^[a-zA-Z0-9+/]+={0,2}$/).nullable().optional(),
  }),
  list: z.strictObject({}),
  library: z.strictObject({ before: libraryCursor.nullable().optional() }),
  "library-item": z.strictObject({ id }),
  "library-cover-set": z.strictObject({ id, cover: coverData }),
  room: z.strictObject({ id }),
  "create-room": z.strictObject(roomDetails),
  "edit-room": z.strictObject({ id, ...roomDetails }),
  archive: z.strictObject({ id, archived: z.boolean() }),
  code: z.strictObject({ id, enabled: z.boolean() }),
  join: z.strictObject({ code: z.string().trim().toUpperCase().regex(/^[0-9A-F]{18}$/) }),
  leave: z.strictObject({ id }),
  remove: z.strictObject({ id, student: id }),
  "assignment-create": z.strictObject({ id, ...assignmentDetails }),
  "assignment-edit": z.strictObject({ id, ...assignmentDetails }),
  "assignment-state": z.strictObject({ id, state: z.enum(["published", "unpublished", "archived"]) }),
  "assignment-start": z.strictObject({ id }),
  "assignment-submissions": z.strictObject({ id }),
  "assignment-review": z.strictObject({
    id, work: id, version: z.int().positive(), status: z.enum(["Reviewed", "Needs Revision"]),
    feedback: z.string().trim().max(2000),
  }).refine((v) => v.status !== "Needs Revision" || v.feedback.length > 0),
  "attachment-set": z.union([
    z.strictObject({ id, content: z.null() }),
    z.strictObject({
      id, name: z.string().trim().min(1).max(160),
      mime: z.enum(["application/pdf", "image/png", "image/jpeg"]),
      content: z.string().min(12).max(2666668).regex(/^[a-zA-Z0-9+/]+={0,2}$/),
    }),
  ]),
  independent: z.strictObject({ title: name, lines: lines.optional(), cover: coverData.optional() }),
  work: z.strictObject({ id }),
  save: z.strictObject(work),
  submit: z.strictObject({ ...work, lines: lines.min(1), retry: id }),
  inspect: z.strictObject({ id, lines: lines.min(1) }),
  correct: z.strictObject({ id, lines: lines.min(1), fix: z.string().trim().min(1).max(200) }),
};
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const tutor = new DemoProvider();

function fail(error: unknown) {
  if (error instanceof ApiError) return json({ error: error.message }, error.status);
  if (error instanceof MathInputError) return json({ error: error.message }, 422);
  return json({ error: "Something went wrong. Try again." }, 503);
}

function validateFile(body: z.infer<typeof schemas["attachment-set"]>) {
  if (!body.content) return;
  const bytes = Buffer.from(body.content, "base64");
  const signature = {
    "application/pdf": "255044462d",
    "image/png": "89504e470d0a1a0a",
    "image/jpeg": "ffd8ff",
  }[body.mime];
  if (bytes.length > 2_000_000 || !bytes.subarray(0, signature.length / 2).toString("hex").startsWith(signature))
    throw new ApiError(400, "Choose a PDF, PNG, or JPEG under 2 MB.");
}

async function confirmedUser(supabase: Awaited<ReturnType<typeof authClient>>) {
  const { data } = await supabase.auth.getUser();
  if (!data.user?.email_confirmed_at) throw new ApiError(401, "Sign in with a verified email to continue.");
  return data.user;
}

async function encodeProfilePhoto(base64: string) {
  try {
    const input = Buffer.from(base64, "base64");
    if (input.length > profilePhotoLimit) throw new Error();
    const image = sharp(input, { limitInputPixels: 12_000_000, failOn: "warning" });
    const { format } = await image.metadata();
    if (!format || !["jpeg", "png", "webp"].includes(format)) throw new Error();
    const result = await image.rotate().resize(256, 256, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
    return result.toString("base64");
  } catch {
    throw new ApiError(400, "Choose a valid PNG, JPEG, or WebP photo under 1 MB and 12 megapixels.");
  }
}

async function encodeLibraryCover(base64: string) {
  try {
    const input = Buffer.from(base64, "base64");
    if (input.length > libraryCoverBytes) throw new Error();
    const image = sharp(input, { limitInputPixels: libraryCoverDimension ** 2, failOn: "warning" });
    if ((await image.metadata()).format !== "jpeg") throw new Error();
    const cover = await image.rotate().resize(libraryCoverDimension, libraryCoverDimension, {
      fit: "inside", withoutEnlargement: true,
    }).jpeg({ quality: 76 }).toBuffer();
    if (cover.length > libraryCoverBytes) throw new Error();
    return cover.toString("base64");
  } catch {
    throw new ApiError(400, "Could not prepare this worksheet cover. Choose another image.");
  }
}

async function libraryItem(actor: string, target: string, operation: "item" | "cover" | "set-cover", cover?: string) {
  const { data, error } = await learningAdmin().rpc("learning_library_item", { actor, target, operation, cover });
  if (error) throw new ApiError(503, "Your worksheet is temporarily unavailable.");
  if (!data) throw new ApiError(404, "This worksheet or cover is unavailable.");
  return data;
}

export async function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams;
    const attachment = query.get("attachment");
    const photo = query.get("photo");
    const libraryCover = query.get("libraryCover");
    const registration = process.env.ENABLE_CLASSROOM_REGISTRATION === "true";
    if (!learningConfigured()) {
      if (attachment || photo || libraryCover) throw new ApiError(404, "The file is unavailable.");
      return json({ configured: false, registration: false });
    }
    const localEmailInbox = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):54381\/?$/.test(process.env.SUPABASE_URL ?? "")
      ? "http://localhost:54384" : undefined;
    const supabase = await authClient(request);
    if (libraryCover) {
      const target = id.safeParse(libraryCover);
      if (!target.success) throw new ApiError(404, "The cover is unavailable.");
      const user = await confirmedUser(supabase);
      const { content } = z.object({ content: z.string() }).parse(await libraryItem(user.id, target.data, "cover"));
      return new Response(new Uint8Array(Buffer.from(content, "base64")), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    }
    if (photo) {
      const keys = z.object({ target: id, room: id.nullable() }).safeParse({ target: photo, room: query.get("room") });
      if (!keys.success) throw new ApiError(404, "The photo is unavailable.");
      const user = await confirmedUser(supabase);
      const result = await profileCommand(user.id, "photo", keys.data);
      if (!result.content) throw new ApiError(404, "The photo is unavailable.");
      return new Response(new Uint8Array(Buffer.from(result.content, "base64")), {
        headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    }
    if (attachment) {
      const key = id.safeParse(attachment);
      if (!key.success) throw new ApiError(404, "The attachment is unavailable.");
      const user = await confirmedUser(supabase);
      const file = await learningCommand(user.id, "attachment", { id: key.data });
      return new Response(new Uint8Array(Buffer.from(file.content, "base64")), {
        headers: {
          "Content-Type": file.mime,
          "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(file.name.replace(/['()*]/g, "_")),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }
    const { data, error } = await supabase.auth.getUser();
    if (error && error.status !== 401 && error.status !== 403 && error.name !== "AuthSessionMissingError")
      throw new ApiError(503, "Sign-in service is temporarily unavailable.");
    const user = data.user?.email_confirmed_at ? data.user : null;
    const result = user ? await profileCommand(user.id, "get") : null;
    return json({ configured: true, registration, signedIn: !!user, profile: result?.profile ?? null, localEmailInbox });
  } catch (error) {
    return fail(error);
  }
}

async function readAction<K extends keyof typeof schemas>(payload: unknown, action: K): Promise<z.infer<(typeof schemas)[K]>> {
  const parsed = schemas[action].safeParse(payload);
  if (!parsed.success) throw new ApiError(400, action === "save-profile" ? "Check your profile fields and character limits." : "Check the highlighted form details and try again.");
  return parsed.data as z.infer<(typeof schemas)[K]>;
}

export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const actionValue = new URL(request.url).searchParams.get("action");
    if (!actionValue || !Object.hasOwn(schemas, actionValue)) throw new ApiError(404, "Action unavailable.");
    const action = actionValue as keyof typeof schemas;
    const limit = action === "attachment-set" ? 2_680_000 : action === "save-profile" ? 1_350_000
      : action === "independent" || action === "library-cover-set" ? coverCharacters + 32_768 : 32_768;
    const payload = await readJson(request, limit);
    const supabase = await authClient(request);
    if (action === "signup" || action === "resend") {
      if (process.env.ENABLE_CLASSROOM_REGISTRATION !== "true") throw new ApiError(403, "Public registration is closed.");
      if (action === "signup") {
        const credentials = await readAction(payload, action);
        const { data, error } = await supabase.auth.signUp(credentials);
        if (data.session) {
          await supabase.auth.signOut({ scope: "local" });
          throw new ApiError(503, "Email verification must be enabled for signup.");
        }
        if (error) throw new ApiError(error.status === 429 ? 429 : 400, "Could not send a code. Check your email or try again later.");
      } else {
        const body = await readAction(payload, action);
        const { error } = await supabase.auth.resend({ type: "signup", ...body });
        if (error) throw new ApiError(error.status === 429 ? 429 : 400, "Could not resend the code. Try again later.");
      }
      return json({ ok: true });
    }
    if (action === "signin") {
      const { error } = await supabase.auth.signInWithPassword(await readAction(payload, action));
      if (error) throw new ApiError(error.status === 429 ? 429 : 401, error.code === "email_not_confirmed" ?
        "Verify your email with the code sent to you." : "Sign-in failed. Check your email and password.");
      return json({ ok: true });
    }
    if (action === "verify" || action === "reset") {
      const body = await readAction(payload, action);
      const { error } = await supabase.auth.verifyOtp({ email: body.email, token: body.code, type: action === "reset" ? "recovery" : "email" });
      if (error) throw new ApiError(error.status === 429 ? 429 : 400, "The code is invalid or expired. Request a new code.");
      if (action === "reset") {
        const reset = await readAction(payload, action);
        const { error: updateError } = await supabase.auth.updateUser({ password: reset.password });
        await supabase.auth.signOut({ scope: "global" });
        if (updateError) throw new ApiError(400, "The password was not reset. Request another recovery code.");
      }
      return json({ ok: true });
    }
    if (action === "recover") {
      const body = await readAction(payload, action);
      const { error } = await supabase.auth.resetPasswordForEmail(body.email);
      if (error && error.status === 429) throw new ApiError(429, "Wait before requesting another recovery code.");
      if (error && (error.status ?? 500) >= 500) throw new ApiError(503, "Recovery email is temporarily unavailable.");
      return json({ ok: true });
    }
    if (action === "signout") {
      await readAction(payload, action);
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error && error.name !== "AuthSessionMissingError") throw new ApiError(503, "Could not sign out. Try again.");
      return json({ ok: true });
    }
    const user = await confirmedUser(supabase);
    if (action === "library") {
      const { before } = await readAction(payload, action);
      const { data, error } = await learningAdmin().rpc("learning_library", {
        actor: user.id, before_time: before?.updated_at ?? null, before_id: before?.id ?? null,
      });
      if (error) throw new ApiError(503, "Could not load your Library. Try again.");
      if (data === null) throw new ApiError(403, "An active student account is required to open Library.");
      const rows = z.array(libraryEntry).max(libraryPageSize + 1).parse(data);
      const items = rows.slice(0, libraryPageSize);
      const last = items.at(-1);
      return json({ items, next: last && rows.length > libraryPageSize ? { id: last.id, updated_at: last.updated_at } : null });
    }
    if (action === "library-item") {
      const { id } = await readAction(payload, action);
      return json(libraryEntry.parse(await libraryItem(user.id, id, "item")));
    }
    if (action === "library-cover-set") {
      const { id, cover } = await readAction(payload, action);
      return json(await libraryItem(user.id, id, "set-cover", await encodeLibraryCover(cover)));
    }
    if (action === "independent") {
      const { cover, ...args } = await readAction(payload, action);
      if (!cover) return json(await learningCommand(user.id, action, args));
      const { data, error } = await learningAdmin().rpc("learning_library_save", {
        actor: user.id, args, cover: await encodeLibraryCover(cover),
      });
      if (error || !data) throw new ApiError(503, "Could not save this worksheet. Try again.");
      if (data.error) throw new ApiError(403, "An active student account is required to save this worksheet.");
      return json(z.object({ id }).parse(data));
    }
    if (action === "save-profile") {
      const body = await readAction(payload, action);
      if (typeof body.photo === "string") body.photo = await encodeProfilePhoto(body.photo);
      return json(await profileCommand(user.id, "save", body));
    }
    if (action === "room") {
      const body = await readAction(payload, action);
      const room = await learningCommand(user.id, "room", body);
      const { members } = room.room.archived ? { members: [] } : await profileCommand(user.id, "members", { room: body.id });
      const tutoring = room.owner ? await worksheetCommand(user.id, "report", { room: body.id }) : null;
      return json({ ...room, members, tutoring });
    }
    if (action === "password" || action === "delete") {
      const body = await readAction(payload, action);
      if (!user.email) throw new ApiError(403, "An email account is required.");
      // Validate the current password without replacing the browser session.
      const check = await learningAdmin().auth.signInWithPassword({ email: user.email, password: body.password });
      if (check.error || check.data.user?.id !== user.id) throw new ApiError(403, "The current password is incorrect.");
      const token = check.data.session?.access_token;
      if (token) await learningAdmin().auth.admin.signOut(token, "local");
      if (action === "password") {
        const change = await readAction(payload, action);
        const { error } = await supabase.auth.updateUser({ password: change.nextPassword });
        if (error) throw new ApiError(400, "Could not change the password. Choose a different password and try again.");
      } else {
        // A verified account may delete itself even before choosing a role.
        const { profile } = await learningCommand(user.id, "profile");
        if (profile) await learningCommand(user.id, "begin-delete");
        const { error } = await learningAdmin().auth.admin.deleteUser(user.id);
        if (error) throw new ApiError(503, "Account cleanup did not finish. Retry deletion to complete it.");
        await supabase.auth.signOut({ scope: "local" });
      }
      return json({ ok: true });
    }

    if (action === "create-room" || action === "code") {
      const body = await readAction(payload, action);
      const rawCode = action === "create-room" || ("enabled" in body && body.enabled) ?
        randomBytes(9).toString("hex").toUpperCase() : null;
      return json({ ...(await learningCommand(user.id, action, { ...body, digest: rawCode && digest(rawCode) })), code: rawCode });
    }
    if (action === "join") {
      const body = await readAction(payload, action);
      return json(await learningCommand(user.id, action, { digest: digest(body.code) }));
    }
    if (action === "attachment-set") {
      const body = await readAction(payload, action);
      validateFile(body);
      return json(await learningCommand(user.id, action, body));
    }
    if (action === "inspect" || action === "correct" || action === "submit") {
      const body = await readAction(payload, action);
      const context = await learningCommand(user.id, "work", { id: body.id });
      if (context.readOnly) throw new ApiError(409, "This worksheet is not accepting changes.");
      if (action === "inspect") return json(await tutor.inspect(body.lines));
      if (action === "submit") {
        const diagnosis = checkWorksheetProblem({
          kind: "single", label: "", lines: body.lines.map(math => ({ math, unreadable: false })),
        });
        return json(await learningCommand(user.id, action, {
          ...body, skill: diagnosis.status === "mistake" && diagnosis.diagnosis.certainty === "supported"
            ? diagnosis.diagnosis.skill : null,
        }));
      }
      const diagnosis = await tutor.inspect(body.lines);
      const correction = await readAction(payload, "correct");
      const valid = diagnosis.index >= 0 && await tutor.verify(correction.lines.slice(0, diagnosis.index + 1), correction.fix);
      if (valid && !diagnosis.uncertain) {
        const prefix = correction.lines.slice(0, diagnosis.index + 1).map((line) => previewMath(line) ?? line);
        await learningCommand(user.id, "credit", { id: body.id, skill: diagnosis.skill, proof: digest(JSON.stringify(prefix)) });
      }
      return json({ valid });
    }
    return json(await learningCommand(user.id, action, await readAction(payload, action)));
  } catch (error) {
    return fail(error);
  }
}
