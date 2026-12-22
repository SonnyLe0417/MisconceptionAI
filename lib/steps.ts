import { equivalentSignatures, signature } from "./math";
import {
  affine,
  equationSignature,
  MathInputError,
  parseExpression,
  progressKey,
  type Expr,
} from "./expression";

export const stepReasons = ["false-equality", "value-changed", "expression-changed", "solution-set-changed", "step-type-changed"] as const;
type Signature = ReturnType<typeof signature>;

function compare(previous: Signature | undefined, current: Signature): typeof stepReasons[number] | undefined {
  if (!previous || equivalentSignatures(previous, current)) return;
  if ((previous.kind === "expression") !== (current.kind === "expression")) return "step-type-changed";
  if (previous.kind !== "expression" || current.kind !== "expression") return "solution-set-changed";
  return previous.coefficient.n || current.coefficient.n ? "expression-changed" : "value-changed";
}

export function splitStep(line: string) {
  const sides = line.split("=");
  if (sides.length > 2) throw new MathInputError();
  return sides.map(parseExpression);
}

export function variableNames(tree: Expr): string[] {
  if (tree.kind === "variable") return [tree.name];
  if (tree.kind === "binary")
    return [...variableNames(tree.left), ...variableNames(tree.right)];
  return "arg" in tree ? variableNames(tree.arg) : [];
}

// Keep original formatting and expressions for evidence and misconception features.
export function stepReader() {
  let variable = "";
  let previous = "";
  let prior: ReturnType<typeof signature> | undefined;
  let solving = false;
  return (source: string) => {
    const before = previous;
    let line = source.trim();
    if (before && !before.includes("=")) line = line.replace(/^=/, "");
    const trees = splitStep(line);
    const names = trees.flatMap(variableNames);
    for (const name of names) {
      if (variable && name !== variable)
        throw new MathInputError("Use one variable throughout.");
      variable = name;
    }
    if (trees.length === 2 && !solving && names.length === 0) {
      const [left, right] = line.split("=");
      const leftValue = equationSignature(trees[0]);
      const rightValue = equationSignature(trees[1]);
      const falseEquality = !equivalentSignatures(leftValue, rightValue);
      const reason = falseEquality ? "false-equality" : compare(prior, leftValue);
      previous = right;
      prior = rightValue;
      return {
        valid: !reason, reason, before: before || left, current: right, line,
        original: falseEquality ? left : before || left, transformed: falseEquality ? right : reason ? left : right,
      };
    }
    const sig = equationSignature(trees[0], trees[1]);
    const reason = compare(prior, sig);
    solving ||= trees.length === 2 && names.length > 0;
    previous = line;
    prior = sig;
    return { valid: !reason, reason, before: before || line, current: line, line, original: before || line, transformed: line };
  };
}

// Expansion, collecting terms and isolating the variable can all reduce the
// work left to do. Discount an already evaluated scalar or variable atom.
function equationWork(tree: Expr): number {
  if (tree.kind === "binary") {
    const grouped = (part: Expr) =>
      part.kind === "binary" && (part.op === "+" || part.op === "-");
    const distribution =
      tree.op === "*" && (grouped(tree.left) || grouped(tree.right));
    return (
      1 +
      (distribution ? 2 : 0) +
      equationWork(tree.left) +
      equationWork(tree.right)
    );
  }
  return "arg" in tree ? 1 + equationWork(tree.arg) : 0;
}

function balancedProgress(before: Expr[], after: Expr[]): boolean {
  // Allow students to write the same operation on both sides before
  // simplifying, if simplifying it eliminates some of the prior work.
  const [a, b] = after;
  if (
    a.kind !== "binary" ||
    b.kind !== "binary" ||
    a.op !== b.op ||
    !["+", "-", "*", "/"].includes(a.op) ||
    progressKey(a.left) !== progressKey(before[0]) ||
    progressKey(b.left) !== progressKey(before[1]) ||
    progressKey(a.right) !== progressKey(b.right) ||
    affine(a.right).coefficient.n !== 0n
  )
    return false;
  function terms(expr: Expr) {
    const { coefficient, constant } = affine(expr);
    return Number(coefficient.n !== 0n) + Number(constant.n !== 0n);
  }
  if (a.op === "+" || a.op === "-")
    return terms(a) + terms(b) < terms(a.left) + terms(b.left);
  const unitCoefficient = (expr: Expr) => {
    const { n, d } = affine(expr).coefficient;
    return n === d || n === -d;
  };
  return [a, b].some(
    (side) => !unitCoefficient(side.left) && unitCoefficient(side),
  );
}

export function verifyCorrection(work: string[], fix: string): boolean {
  try {
    if (!work.length) return false;
    const failed = stepReader();
    if (
      !work.slice(0, -1).every((line) => failed(line).valid) ||
      failed(work.at(-1)!).valid
    )
      return false;
    const read = stepReader();
    const prefix = work.slice(0, -1);
    prefix.forEach(read);
    const repair = read(fix);
    if (!repair.valid) return false;
    const fixedTrees = splitStep(repair.line);
    const repaired = fixedTrees.map(progressKey);
    if (
      repaired.length === 2 &&
      repaired[0] === repaired[1] &&
      equationWork(fixedTrees[0]) !== 0
    )
      return false;
    if (!prefix.length) {
      const original = splitStep(work[0]).map(progressKey);
      return (
        repaired.length === 2 &&
        original[0] === repaired[0] &&
        repaired[0] !== repaired[1] &&
        signature(repair.line).kind === "identity"
      );
    }
    const previousTrees = splitStep(repair.before);
    const previous = previousTrees.map(progressKey);
    if (previous.length === 2) {
      if (repaired.length !== 2) return false;
      const workLeft = (trees: Expr[]) =>
        trees.reduce((sum, tree) => sum + equationWork(tree), 0);
      return (
        JSON.stringify([...previous].sort()) !==
          JSON.stringify([...repaired].sort()) &&
        (workLeft(fixedTrees) < workLeft(previousTrees) ||
          balancedProgress(previousTrees, fixedTrees))
      );
    }
    return previous[0] !== progressKey(parseExpression(repair.current));
  } catch {
    return false;
  }
}
