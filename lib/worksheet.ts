import { z } from "zod";
import { stepReasons } from "./steps";
import { skills } from "./taxonomy";

export const problemLimit = 12;
export const lineLimit = 20;
export const lineLength = 200;
export const labelLength = 80;

const line = z.strictObject({ math: z.string().max(lineLength), unreadable: z.boolean() });
export const worksheetProblem = z.strictObject({
  label: z.string().max(labelLength),
  kind: z.enum(["single", "system", "other"]),
  lines: z.array(line).min(1).max(lineLimit),
});
export const worksheetProblems = z.array(worksheetProblem).max(problemLimit);
export type Problem = z.infer<typeof worksheetProblems>[number];

export const scanBudget = z.object({
  remaining: z.int().min(0).max(10),
  resetsAt: z.iso.datetime({ offset: true }),
  accepted: z.boolean(),
});
export type ScanBudget = z.infer<typeof scanBudget>;

const index = z.int().min(0).max(lineLimit - 1);
export const worksheetMistake = z.object({
  status: z.literal("mistake"),
  index,
  strength: index.optional(),
  evidence: z.object({ original: z.string(), transformed: z.string(), line: z.string(), reason: z.enum(stepReasons) }),
  diagnosis: z.discriminatedUnion("certainty", [
    z.object({ certainty: z.literal("supported"), skill: z.int().min(0).max(skills.length - 1) }),
    z.object({ certainty: z.literal("uncertain") }),
  ]),
  question: z.string(),
  hints: z.array(z.string()),
});
export const worksheetResult = z.discriminatedUnion("status", [
  z.object({ status: z.literal("review") }),
  z.object({ status: z.literal("outside"), index: index.optional(), strength: index.optional() }),
  z.object({ status: z.literal("correct"), strength: index.optional() }),
  worksheetMistake,
]);
export type WorksheetResult = z.infer<typeof worksheetResult>;
export type WorksheetMistake = z.infer<typeof worksheetMistake>;

export const followUpPrompt = z.object({ prompt: z.string(), question: z.string(), input: z.enum(["number", "blank"]) });
export const correctionResult = z.object({ valid: z.boolean(), followUp: followUpPrompt.optional() });
export const followUpResult = z.object({
  status: z.enum(["correct", "incorrect", "review"]),
  mastery: z.number().min(0).max(1).optional(),
});
