"use client";

import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { previewMath } from "../lib/expression";
import { skills } from "../lib/taxonomy";
import { correctionResult, followUpPrompt, followUpResult, lineLength, type Problem, type WorksheetMistake, type WorksheetResult } from "../lib/worksheet";
import { checkWorksheetCorrection } from "../lib/worksheet-check";
import { initialWorksheetMastery, verifyWorksheetAnswer, worksheetExercise } from "../lib/worksheet-practice";
import { update } from "../lib/bkt";
import { MathLine } from "./MathRenderer";
import { useLanguage } from "./locale";
import "./worksheet.css";

export async function worksheetRequest<T>(schema: z.ZodType<T>, data: object, signal?: AbortSignal) {
  const response = await fetch("/api/worksheets", {
    method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(z.object({ error: z.string() }).parse(payload).error);
  return schema.parse(payload);
}

function WorkMath({ text }: { text: string }) {
  const preview = previewMath(text);
  return preview ? <MathLine s={preview} /> : <span>{text}</span>;
}

export function WorksheetEvidence({ evidence }: { evidence: WorksheetMistake["evidence"] }) {
  const { l } = useLanguage();
  const findings = {
    "false-equality": l("The two sides of this equality have different values.", "Los dos lados de esta igualdad tienen valores distintos."),
    "value-changed": l("This step changes the value of the calculation.", "Este paso cambia el valor del cálculo."),
    "expression-changed": l("These expressions are not equivalent.", "Estas expresiones no son equivalentes."),
    "solution-set-changed": l("This step changes which values are solutions of the equation.", "Este paso cambia los valores que son soluciones de la ecuación."),
    "step-type-changed": l("This step switches between an expression and an equation.", "Este paso cambia entre una expresión y una ecuación."),
  };
  return <>
    <dl className="worksheet-evidence">
      <div><dt>{l("Original", "Original")}</dt><dd><WorkMath text={evidence.original} /></dd></div>
      <div><dt>{l("Your step", "Tu paso")}</dt><dd><WorkMath text={evidence.line} /></dd></div>
    </dl>
    <p>{findings[evidence.reason]}</p>
  </>;
}

export function WorksheetPractice({ practice, status, disabled, check }: {
  practice: z.infer<typeof followUpPrompt>;
  status?: z.infer<typeof followUpResult>["status"];
  disabled: boolean;
  check: (answer: string) => void;
}) {
  const { l, tr } = useLanguage();
  const [answer, setAnswer] = useState("");
  return <div className="worksheet-follow-up">
    <h4>{l("Try one more", "Prueba uno más")}</h4>
    <MathLine s={practice.prompt} />
    {status === "correct" ? <p role="status">{l("Correct. You applied the skill to a new problem.", "Correcto. Aplicaste la habilidad a un problema nuevo.")}</p> :
      <form className="worksheet-tutor-form" onSubmit={event => { event.preventDefault(); check(answer); }}>
        <label>{practice.input === "blank" ? l("Value in the blank", "Valor en el espacio") : l("Your answer", "Tu respuesta")}
          <input value={answer} onChange={event => setAnswer(event.target.value)} disabled={disabled}
            maxLength={lineLength} required autoComplete="off" spellCheck={false} />
        </label>
        <button className="primary" disabled={disabled || !answer.trim()}>{l("Check answer", "Verificar respuesta")}</button>
        {status && <p role="status">{status === "review"
          ? l("Enter a number or an exact calculation.", "Escribe un número o un cálculo exacto.")
          : l("Try again.", "Inténtalo de nuevo.") + " " + tr(practice.question)}</p>}
      </form>}
  </div>;
}

export function WorksheetTutor({ problem, result, work, apply, disabled = false, local = false }: {
  problem: Problem;
  result: WorksheetResult;
  work?: string;
  apply: (line: string, index: number) => void;
  disabled?: boolean;
  local?: boolean;
}) {
  const { l, tr } = useLanguage();
  const feedbackId = useId();
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fix, setFix] = useState("");
  const [hints, showHints] = useState(0);
  const [correction, setCorrection] = useState<z.infer<typeof correctionResult>>();
  const [attempt, setAttempt] = useState<z.infer<typeof followUpResult>>();
  const localPractice = useRef<ReturnType<typeof worksheetExercise>>(undefined);
  const localMastery = useRef<number | undefined>(undefined);

  useEffect(() => () => pending.current?.abort(), []);

  async function submit<T>(schema: z.ZodType<T>, data: object, accept: (value: T) => void) {
    if (disabled || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const value = await worksheetRequest(schema, { ...data, problem, work }, controller.signal);
      if (!controller.signal.aborted) accept(value);
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error && !(cause instanceof z.ZodError) ? cause.message
          : l("Could not check your work. Try again.", "No se pudo comprobar tu trabajo. Inténtalo de nuevo."));
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (result.status === "review") return <p role="status">{l("Fill in or resolve the unreadable steps before checking this problem.", "Completa o corrige los pasos ilegibles antes de revisar este problema.")}</p>;
  if (result.status === "outside") return <p role="status">{l("Outside the current checker", "Fuera del alcance del verificador")}{result.index !== undefined && l(` at step ${result.index + 1}`, ` en el paso ${result.index + 1}`)}.</p>;
  if (result.status === "correct") return <div role="status">
    {result.strength !== undefined && <p>{l(`Step ${result.strength + 1} correctly preserved the value or solution.`, `El paso ${result.strength + 1} conservó correctamente el valor o la solución.`)}</p>}
    <p>{l("No error detected in the steps shown.", "No se detectó ningún error en los pasos mostrados.")}</p>
  </div>;

  const { evidence, diagnosis } = result;
  const practice = correction?.followUp;
  return <section className="worksheet-tutor" aria-labelledby={feedbackId}>
    <h3 id={feedbackId}>{l(`First mistake at step ${result.index + 1}`, `Primer error en el paso ${result.index + 1}`)}</h3>
    <WorksheetEvidence evidence={evidence} />
    <p>{diagnosis.certainty === "supported" ? <>
      {l("Likely misconception", "Posible error conceptual")} · <strong>{tr(skills[diagnosis.skill][0])}</strong>
    </> : l("Cause uncertain", "Causa incierta")}</p>
    <p><strong>{tr(result.question)}</strong></p>
    {result.hints.slice(0, hints).map(hint => <p key={hint}>{tr(hint)}</p>)}
    {hints < result.hints.length && !correction?.valid && <button type="button" onClick={() => showHints(hints + 1)}>
      {hints ? l("Next hint", "Siguiente pista") : l("Show a hint", "Mostrar una pista")}
    </button>}
    {error && <p role="alert">{error}</p>}
    {correction?.valid ? <p role="status"><strong>{l("Correction verified", "Corrección verificada")}</strong> · <WorkMath text={fix} /></p> :
      <form className="worksheet-tutor-form" onSubmit={event => {
        event.preventDefault();
        if (local) {
          const { valid } = checkWorksheetCorrection(problem, fix);
          if (valid && !localPractice.current)
            localPractice.current = worksheetExercise(result, initialWorksheetMastery, Math.floor(Math.random() * 20));
          setCorrection(correctionResult.parse({ valid, followUp: localPractice.current }));
          return;
        }
        void submit(correctionResult, { action: "correct", fix }, setCorrection);
      }}>
        <label>{l("Corrected step", "Paso corregido")}
          <input value={fix} onChange={event => { setFix(event.target.value); setCorrection(undefined); }} disabled={busy || disabled}
            maxLength={lineLength} required autoComplete="off" spellCheck={false} />
        </label>
        <button className="primary" disabled={busy || disabled || !fix.trim()}>{l("Check correction", "Verificar corrección")}</button>
        {correction?.valid === false && <p role="status">{l("This correction didn’t pass. Revisit the original step and try again.", "La corrección no pasó. Revisa el paso original e inténtalo de nuevo.")}</p>}
      </form>}
    {practice && <WorksheetPractice practice={practice} status={attempt?.status} disabled={busy || disabled} check={answer => {
      if (local && localPractice.current) {
        const status = verifyWorksheetAnswer(answer, localPractice.current.answer);
        if (status !== "review") localMastery.current ??= update(initialWorksheetMastery, status === "correct");
        setAttempt({ status, mastery: localMastery.current });
        return;
      }
      void submit(followUpResult, { action: "follow-up", answer }, setAttempt);
    }} />}
    {correction?.valid && (!practice || attempt?.status === "correct") &&
      <button type="button" disabled={disabled} onClick={() => apply(fix, result.index)}>{l("Continue with correction", "Continuar con la corrección")}</button>}
    {result.index + 1 < problem.lines.length && <p>{l("Later steps have not been checked.", "Los pasos posteriores aún no se han revisado.")}</p>}
  </section>;
}
