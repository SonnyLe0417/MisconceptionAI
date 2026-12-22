import { equationSignature, MathInputError } from "./expression";
import { equivalentSignatures, parameters, problem, signature } from "./math";
import { splitStep, variableNames } from "./steps";
import { skills } from "./taxonomy";
import type { WorksheetMistake } from "./worksheet";

export const initialWorksheetMastery = 0.35;

function arithmeticOperator(finding: WorksheetMistake) {
  const sides = splitStep(finding.evidence.original);
  const changed = splitStep(finding.evidence.transformed);
  const index = sides.findIndex((side, i) => changed[i] &&
    !equivalentSignatures(equationSignature(side), equationSignature(changed[i])));
  const source = sides[index];
  return source?.kind === "binary" ? source.op : "+";
}

export function worksheetExercise(finding: WorksheetMistake, mastery: number, seed: number) {
  if (finding.diagnosis.certainty !== "supported") return;
  const { skill } = finding.diagnosis;
  const originalNumbers = new Set(finding.evidence.original.match(/\d+(?:\.\d+)?/g)?.map(Number));
  let variant = seed % 20;
  let overlap = Infinity;
  for (let offset = 0; offset < 20; offset++) {
    const candidate = (seed + offset) % 20;
    const { a, b } = parameters(mastery, candidate);
    const matches = Number(originalNumbers.has(a)) + Number(originalNumbers.has(b));
    if (matches < overlap) {
      variant = candidate;
      overlap = matches;
    }
    if (matches === 0) break;
  }
  const [prompt, expected] = problem(skill, mastery, variant);
  const question = skills[skill][1];
  if (skill === 16) {
    const { a, b } = parameters(mastery, variant);
    switch (arithmeticOperator(finding)) {
      case "-": return { prompt: `${a}-${b}`, answer: String(a - b), question, input: "number" as const };
      case "*": return { prompt: `${a}\\times ${b}`, answer: String(a * b), question, input: "number" as const };
      case "/": return { prompt: `${a * b}\\div ${b}`, answer: String(a), question, input: "number" as const };
    }
  }
  return {
    prompt, question, answer: skill === 8 ? expected.toFixed(2) : String(expected),
    input: prompt.includes("\\square") ? "blank" as const : "number" as const,
  };
}

export function verifyWorksheetAnswer(answer: string, expected: string) {
  try {
    const submitted = signature(answer);
    if (submitted.kind !== "expression" || splitStep(answer).some(tree => variableNames(tree).length))
      return "review";
    return equivalentSignatures(submitted, signature(expected)) ? "correct" : "incorrect";
  } catch (error) {
    if (!(error instanceof MathInputError)) throw error;
    return "review";
  }
}
