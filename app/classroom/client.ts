"use client";

export class ClassroomError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function classroomRequest<T>(action?: string, body: object = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(action ? "/api/learn?action=" + encodeURIComponent(action) : "/api/learn", {
      cache: "no-store",
      signal: AbortSignal.timeout(18000),
      ...(action ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ClassroomError("Could not reach the classroom. Try again.", 503);
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result || typeof result !== "object")
    throw new ClassroomError(result?.error || "The classroom could not be loaded.", response.status);
  return result;
}

export const value = (fields: FormData, name: string) => String(fields.get(name) ?? "");
export type Run = (work: () => Promise<void>) => Promise<void>;
