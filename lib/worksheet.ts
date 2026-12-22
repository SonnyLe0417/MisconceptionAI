import { z } from "zod";

export const problemLimit = 12;
export const lineLimit = 20;
export const lineLength = 200;
export const labelLength = 80;

const line = z.strictObject({ math: z.string().max(lineLength), unreadable: z.boolean() });
export const worksheetProblems = z.array(z.strictObject({
  label: z.string().max(labelLength),
  kind: z.enum(["single", "system", "other"]),
  lines: z.array(line).min(1).max(lineLimit),
})).max(problemLimit);
export type Problem = z.infer<typeof worksheetProblems>[number];

export const scanBudget = z.object({
  remaining: z.int().min(0).max(10),
  resetsAt: z.iso.datetime({ offset: true }),
  accepted: z.boolean(),
});
export type ScanBudget = z.infer<typeof scanBudget>;

const index = z.int().min(0).max(lineLimit - 1);
export const worksheetResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("review") }),
  z.object({ status: z.literal("outside"), index: index.optional(), strength: index.optional() }),
  z.object({ status: z.literal("correct"), strength: index.optional() }),
  z.object({ status: z.literal("mistake"), index, strength: index.optional(), uncertain: z.boolean(), hint: z.string(), skill: z.int().min(0) }),
]);
export type WorksheetResult = z.infer<typeof worksheetResult>;
