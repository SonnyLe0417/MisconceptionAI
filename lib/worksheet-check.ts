import { classify } from "./classifier";
import { MathInputError } from "./expression";
import { guard } from "./provider";
import { stepReader } from "./steps";
import type { Problem, WorksheetResult } from "./worksheet";

export function checkWorksheetProblem(problem: Problem): WorksheetResult {
  if (problem.kind !== "single") return { status: "outside" };
  if (problem.lines.some(line => line.unreadable || !line.math.trim())) return { status: "review" };
  const read = stepReader();
  let strength: number | undefined;
  for (const [index, line] of problem.lines.entries()) {
    try {
      const step = read(line.math);
      if (!step.valid) {
        const { skill, match } = classify(step.before, step.current);
        const { question, hints } = guard(skill);
        return { status: "mistake", index, strength, uncertain: match.uncertain, skill, hint: match.uncertain ? question : hints[0] ?? question };
      }
      if (step.before !== step.current) strength = index;
    } catch (error) {
      if (!(error instanceof MathInputError)) throw error;
      return { status: "outside", index, strength };
    }
  }
  return { status: "correct", strength };
}
