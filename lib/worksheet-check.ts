import { classify } from "./classifier";
import { MathInputError } from "./expression";
import { stepReader, verifyCorrection } from "./steps";
import { skills } from "./taxonomy";
import type { Problem, WorksheetResult } from "./worksheet";

export function checkWorksheetProblem(problem: Problem): WorksheetResult {
  if (problem.kind !== "single") return { status: "outside" };
  if (problem.lines.some(line => line.unreadable || !line.math.trim())) return { status: "review" };
  const read = stepReader();
  let strength: number | undefined;
  for (const [index, line] of problem.lines.entries()) {
    try {
      const step = read(line.math);
      if (step.reason) {
        const { skill, match } = classify(step.original, step.transformed);
        // A unique matching error pattern supplies evidence. Similarity alone is
        // useful for triage but too weak to label a student or assign practice.
        const supported = !match.uncertain && match.source === "operation";
        const [, question, ...hints] = skills[supported ? skill : 16];
        return {
          status: "mistake", index, strength,
          evidence: { original: step.original, transformed: step.transformed, line: line.math, reason: step.reason },
          diagnosis: supported ? { certainty: "supported", skill } : { certainty: "uncertain" },
          question, hints,
        };
      }
      if (step.before !== step.current) strength = index;
    } catch (error) {
      if (!(error instanceof MathInputError)) throw error;
      return { status: "outside", index, strength };
    }
  }
  return { status: "correct", strength };
}

export function worksheetPrefix(problem: Problem, index: number) {
  return problem.lines.slice(0, index + 1).map(line => line.math);
}

export function checkWorksheetCorrection(problem: Problem, fix: string) {
  const finding = checkWorksheetProblem(problem);
  if (finding.status !== "mistake") return { valid: false } as const;
  return { valid: verifyCorrection(worksheetPrefix(problem, finding.index), fix), finding };
}
