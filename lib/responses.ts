import { z } from "zod";

const line = z.string().max(1000);
const skill = z.int().min(0).max(16);
const fraction = z.number().min(0).max(1);
const count = z.int().nonnegative();
export const classroomSession = z.object({
  member: z
    .object({
      room: z.string().regex(/^[A-Z0-9-]{1,20}$/),
      scope: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      role: z.enum(["student", "teacher"]),
    })
    .nullable(),
  connected: z.boolean(),
  accounts: z.boolean().optional(),
});
export const responses = {
  evaluate: z.object({
    trainingSize: count,
    correctSteps: count,
    labels: count,
    deferred: count,
    errors: count,
    checked: count,
    issued: count,
    rows: z
      .array(
        z.object({
          deferred: z.boolean(),
          caseId: count,
          expected: z.int(),
          predicted: z.int(),
          index: z.int(),
          found: z.int(),
          checked: z.boolean(),
        }),
      )
      .max(100),
  }),
  scan: z.object({
    lines: z
      .array(z.object({ latex: line, confidence: fraction.optional() }))
      .max(20),
  }),
  diagnose: z.object({
    match: z
      .object({
        uncertain: z.boolean(),
        similarity: z.number().min(0).max(100),
        source: z.enum(["operation", "similarity"]).optional(),
      })
      .optional(),
    taxonomyId: line,
    passed: z.boolean(),
    id: z.uuid(),
    index: z.int().min(-1).max(19),
    skill,
    uncertain: z.boolean(),
    question: line,
    hints: z.array(line).length(3),
  }),
  "verify-step": z.object({ valid: z.boolean() }),
  "teacher/analytics": z.object({
    sampleEvent: z.object({ skill, resolved: z.boolean() }).nullable(),
    temporary: z.boolean(),
    total: count,
    unclassified: count,
    rate: z.number().min(0).max(100),
    rank: z
      .array(
        z.object({
          name: line,
          skill,
          n: count,
          pct: z.number().min(0).max(100),
        }),
      )
      .max(17),
    trend: z.array(z.object({ day: line }).catchall(z.number())).max(14),
  }),
  "teacher/warmup": z.object({
    items: z.array(z.object({ latex: line, question: line })).max(2),
  }),
};
