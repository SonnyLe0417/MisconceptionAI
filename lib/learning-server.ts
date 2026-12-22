import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { ApiError } from "./access";

function configuration() {
  const url = process.env.SUPABASE_URL;
  const publishable = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.SUPABASE_SECRET_KEY;
  return url && publishable && secret ? { url, publishable, secret } : null;
}

export function learningConfigured() {
  return configuration() !== null;
}

export async function authClient(request: Request) {
  const config = configuration();
  if (!config) throw new ApiError(503, "Classroom accounts are unavailable.");
  const jar = await cookies();
  const url = new URL(request.url);
  const authority = request.headers.get("host") ?? url.host;
  const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(authority);
  const secure = !loopback || url.protocol === "https:" ||
    process.env.APP_ORIGIN?.startsWith("https:") === true || process.env.VERCEL === "1";
  return createServerClient(config.url, config.publishable, {
    cookieOptions: { name: "misconception_auth", httpOnly: true, sameSite: "lax", secure },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => values.forEach(({ name, value, options }) => jar.set(name, value, options)),
    },
  });
}

export function learningAdmin() {
  const config = configuration();
  if (!config) throw new ApiError(503, "Classroom accounts are unavailable.");
  return createClient(config.url, config.secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(10000) }) },
  });
}

const errors: Record<string, [number, string]> = {
  "sign-in": [401, "Sign in to continue."],
  onboard: [403, "Choose your account role first."],
  deleting: [403, "This account is pending deletion."],
  forbidden: [403, "You do not have access to this classroom or worksheet."],
  "invalid-code": [404, "This classroom code is unavailable."],
  missing: [404, "The attachment is unavailable."],
  rate: [429, "Too many attempts. Try again in 15 minutes."],
  "read-only": [409, "This worksheet is not accepting changes."],
  conflict: [409, "This work changed elsewhere. Reload it before making another change."],
  "username-taken": [409, "That username is already in use."],
  "profile-invalid": [400, "Check your profile fields and character limits."],
};

export async function learningCommand(actor: string, action: string, args: object = {}) {
  return runCommand("learning_command", actor, action, args);
}

export async function profileCommand(actor: string, action: string, args: object = {}) {
  return runCommand("learning_profile", actor, action, args);
}

export async function worksheetCommand(actor: string, action: string, args: object) {
  return runCommand("learning_worksheet_tutoring", actor, action, args);
}

async function runCommand(procedure: string, actor: string, action: string, args: object) {
  const { data, error } = await learningAdmin().rpc(procedure, { actor, action, args });
  if (error || !data || typeof data !== "object")
    throw new ApiError(503, "The classroom could not be updated. Try again.");
  if (typeof data.error === "string") {
    const [status, message] = errors[data.error] ?? [503, "The classroom is unavailable."];
    throw new ApiError(status, message);
  }
  return data;
}
