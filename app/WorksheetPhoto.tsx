"use client";

import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { ArrowDown, ArrowUp, Camera, ChevronDown, Crop, Ellipsis, Plus, RotateCw, ScanLine, Upload } from "lucide-react";
import { labelLength, lineLength, lineLimit, problemLimit, scanBudget, worksheetProblems, worksheetResult, type Problem, type ScanBudget, type WorksheetResult } from "../lib/worksheet";
import { skills } from "../lib/taxonomy";
import { prepareLibraryCover } from "../lib/image";
import { classroomRequest } from "./classroom/client";
import { useLanguage } from "./locale";

const emptyLine = () => ({ math: "", unreadable: false });
type DraftProblem = Problem & { key: number };
const emptyProblem = (key: number): DraftProblem => ({ key, label: "", kind: "single", lines: [emptyLine(), emptyLine()] });
const capability = z.object({ available: z.boolean(), budget: scanBudget.nullable() });
const scanOutput = z.object({ problems: worksheetProblems, budget: scanBudget });
const checkOutput = z.object({ results: z.array(worksheetResult).max(problemLimit) });
const failure = z.object({ error: z.string(), budget: scanBudget.optional() });
const cropEdges = ["top", "right", "bottom", "left"] as const;
const zeroCrop = { top: 0, right: 0, bottom: 0, left: 0 };
const opposite = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;

function closeStepOptions(details: HTMLDetailsElement) {
  details.open = false;
  details.querySelector("summary")?.focus();
}

async function editPhoto(source: string, { top, right, bottom, left }: typeof zeroCrop, rotate: boolean) {
  const bitmap = await createImageBitmap(await (await fetch(source)).blob());
  try {
    const canvas = document.createElement("canvas");
    const width = Math.max(1, Math.round(bitmap.width * (100 - left - right) / 100));
    const height = Math.max(1, Math.round(bitmap.height * (100 - top - bottom) / 100));
    canvas.width = rotate ? height : width;
    canvas.height = rotate ? width : height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    if (rotate) {
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(bitmap, bitmap.width * left / 100, bitmap.height * top / 100, width, height, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.9);
  } finally {
    bitmap.close();
  }
}

export function WorksheetPhoto({ image, replace, retake, student }: {
  image: string;
  replace: () => void;
  retake: () => void;
  student: boolean;
}) {
  const { es, l, tr } = useLanguage();
  const [photo, setPhoto] = useState(image);
  const groupId = useId();
  const nextKey = useRef(1);
  const [problems, setProblems] = useState<DraftProblem[]>([emptyProblem(0)]);
  const [expanded, setExpanded] = useState(() => new Set([0]));
  const [results, setResults] = useState<WorksheetResult[]>();
  const [available, setAvailable] = useState<boolean>();
  const [budget, setBudget] = useState<ScanBudget>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [active, setActive] = useState<"scan" | "check" | "crop">();
  const [cropping, setCropping] = useState(false);
  const [margins, setMargins] = useState(zeroCrop);
  const [saving, setSaving] = useState<number>();
  const [savedCopies, setSavedCopies] = useState<Record<number, string>>({});
  const [refresh, setRefresh] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const revision = useRef(0);
  const savePending = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/worksheets", { cache: "no-store", signal: controller.signal }).then(async response => {
      const data = capability.parse(await response.json());
      if (!response.ok) throw Error();
      if (!controller.signal.aborted) {
        setAvailable(data.available);
        setBudget(data.budget ?? undefined);
      }
    }).catch(() => { if (!controller.signal.aborted) setAvailable(false); });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => () => { revision.current++; pending.current?.abort(); }, []);

  function invalidate() {
    revision.current++;
    if (active === "scan") setRefresh(value => value + 1);
    pending.current?.abort();
    pending.current = null;
    setResults(undefined);
    setSavedCopies({});
    setActive(undefined);
    setError("");
    setNotice("");
  }

  function setOpen(key: number, open: boolean) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function edit(next: DraftProblem[]) {
    invalidate();
    setProblems(next);
  }

  function update(index: number, problem: DraftProblem) {
    edit(problems.map((value, i) => index === i ? problem : value));
  }

  function updateLine(index: number, i: number, line: Problem["lines"][number]) {
    const problem = problems[index];
    update(index, { ...problem, lines: problem.lines.map((value, j) => i === j ? line : value) });
  }

  function pasteLines(event: React.ClipboardEvent<HTMLInputElement>, index: number, i: number) {
    const text = event.clipboardData.getData("text");
    if (!/[\r\n]/.test(text)) return;
    event.preventDefault();
    const added = text.split(/\r\n?|\n/).map(math => math.trim()).filter(Boolean);
    if (!added.length) return;
    const problem = problems[index];
    let end = i + 1;
    while (end < problem.lines.length && end < i + added.length && !problem.lines[end].math.trim() && !problem.lines[end].unreadable) end++;
    if (problem.lines.length - (end - i) + added.length > lineLimit || added.some(math => math.length > lineLength)) {
      setError(l("Paste up to 20 steps with at most 200 characters each.", "Pega hasta 20 pasos de hasta 200 caracteres cada uno."));
      return;
    }
    update(index, { ...problem, lines: [...problem.lines.slice(0, i), ...added.map(math => ({ math, unreadable: false })), ...problem.lines.slice(end)] });
  }

  function move(index: number, offset: number) {
    const next = [...problems];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    edit(next);
  }

  function split(index: number, line: number) {
    const problem = problems[index];
    edit([...problems.slice(0, index), { ...problem, lines: problem.lines.slice(0, line) },
      { ...problem, key: nextKey.current++, label: "", lines: problem.lines.slice(line) }, ...problems.slice(index + 1)]);
  }

  function merge(index: number) {
    const first = problems[index], second = problems[index + 1];
    const kind = first.kind === second.kind ? first.kind : "other";
    edit([...problems.slice(0, index), { ...first, kind, lines: [...first.lines, ...second.lines] }, ...problems.slice(index + 2)]);
  }

  async function submit(action: "scan" | "check") {
    if (pending.current || active || cropping) return;
    if (action === "scan" && problems.some(problem => problem.label || problem.lines.some(line => line.math || line.unreadable)) &&
      !window.confirm(l("Scanning again will replace the current transcription. Continue?", "Escanear de nuevo reemplazará la transcripción actual. ¿Continuar?"))) return;
    invalidate();
    const snapshot = revision.current;
    const controller = new AbortController();
    pending.current = controller;
    setActive(action);
    try {
      const response = await fetch("/api/worksheets", {
        method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "scan" ? { action, image: photo } : {
          action, problems: problems.map(({ label, kind, lines }) => ({ label, kind, lines })),
        }),
      });
      const data: unknown = await response.json();
      if (snapshot !== revision.current) return;
      if (!response.ok) {
        const details = failure.parse(data);
        if (details.budget) setBudget(details.budget);
        throw new Error(details.error);
      }
      if (action === "scan") {
        const scanned = scanOutput.parse(data);
        setBudget(scanned.budget);
        if (scanned.problems.length) {
          const drafts = scanned.problems.map(problem => ({ ...problem, key: nextKey.current++ }));
          setProblems(drafts);
          setExpanded(new Set([drafts[0].key]));
        }
        else setNotice(l("No math was readable. Crop the worksheet, retake it, or enter the steps below.", "No se pudo leer el ejercicio. Recorta la hoja, toma otra foto o escribe los pasos abajo."));
      } else {
        const checked = checkOutput.parse(data);
        if (checked.results.length !== problems.length) throw Error();
        setResults(checked.results);
      }
    } catch (cause) {
      if (snapshot === revision.current) {
        const fallback = l("The request could not be completed. Try again.", "No se pudo completar la solicitud. Inténtalo de nuevo.");
        setError(cause instanceof Error && cause.message && !(cause instanceof z.ZodError) ? cause.message : fallback);
        if (action === "scan") setRefresh(value => value + 1);
      }
    } finally {
      if (snapshot === revision.current) {
        pending.current = null;
        setActive(undefined);
      }
    }
  }

  async function adjustPhoto(rotate: boolean) {
    invalidate();
    const snapshot = revision.current;
    setActive("crop");
    try {
      const cropped = await editPhoto(photo, rotate ? zeroCrop : margins, rotate);
      if (snapshot !== revision.current) return;
      setPhoto(cropped);
      setCropping(false);
      setMargins(zeroCrop);
      if (!rotate) setNotice(l("Crop applied. Review the remaining work before checking.", "Recorte aplicado. Revisa el trabajo restante antes de comprobarlo."));
    } catch {
      if (snapshot === revision.current) setError(l("Could not adjust this image.", "No se pudo ajustar esta imagen."));
    } finally {
      if (snapshot === revision.current) setActive(undefined);
    }
  }

  async function save(index: number) {
    if (savePending.current || !results || results[index].status === "review") return;
    const snapshot = revision.current;
    const problem = problems[index];
    savePending.current = true;
    setSaving(index);
    setError("");
    try {
      const cover = await prepareLibraryCover(photo);
      if (snapshot !== revision.current) return;
      const saved = await classroomRequest<{ id: string }>("independent", {
        title: problem.label.trim() || l(`Problem ${index + 1}`, `Problema ${index + 1}`),
        lines: problem.lines.map(line => line.math.trim()),
        cover,
      });
      if (snapshot === revision.current) setSavedCopies(copies => ({ ...copies, [index]: saved.id }));
    } catch (cause) {
      if (snapshot === revision.current) setError(cause instanceof Error ? cause.message : l("Could not save this problem.", "No se pudo guardar este problema."));
    } finally {
      savePending.current = false;
      setSaving(undefined);
    }
  }

  const hasWork = problems.some(problem => problem.lines.some(line => line.math.trim() || line.unreadable));
  const labels = { top: l("Top", "Arriba"), right: l("Right", "Derecha"), bottom: l("Bottom", "Abajo"), left: l("Left", "Izquierda") };
  return (
    <>
      <a className="button" href="/workspace">{l("← Start over", "← Reiniciar")}</a>
      <h1 className="mt-5">{l("Review your worksheet", "Revisa tu hoja de trabajo")}</h1>
      <div className="split mt-6 worksheet-photo">
        <section className="card worksheet-original">
          <h2>{l("Original work", "Trabajo original")}</h2>
          <div className="worksheet-preview">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt={l("Submitted math", "Trabajo enviado")} />
            {cropping && <span aria-hidden="true" className="worksheet-crop" style={Object.fromEntries(cropEdges.map(edge => [edge, `${margins[edge]}%`]))} />}
          </div>
          <div className="worksheet-actions">
            <button onClick={() => { setMargins(zeroCrop); setCropping(!cropping); }} disabled={!!active}><Crop />{cropping ? l("Cancel crop", "Cancelar recorte") : l("Crop", "Recortar")}</button>
            <button onClick={() => void adjustPhoto(true)} disabled={!!active || cropping}><RotateCw />{l("Rotate", "Girar")}</button>
            <button onClick={replace}><Upload />{l("Replace image", "Cambiar imagen")}</button>
            <button onClick={retake}><Camera />{l("Retake photo", "Tomar otra foto")}</button>
            {photo !== image && !cropping && <button disabled={!!active} onClick={() => { invalidate(); setPhoto(image); }}>{l("Restore original photo", "Restaurar foto original")}</button>}
          </div>
          {cropping && <div className="worksheet-crop-controls">
            {cropEdges.map(edge => <label key={edge}>{labels[edge]} ({margins[edge]}%)
              <input type="range" min={0} max={90 - margins[opposite[edge]]} value={margins[edge]} onChange={event => setMargins({ ...margins, [edge]: Number(event.target.value) })} />
            </label>)}
            <button onClick={() => void adjustPhoto(false)} disabled={!!active || margins === zeroCrop}>{l("Apply crop", "Aplicar recorte")}</button>
          </div>}
          <div className="worksheet-scan">
            <p>{l("Crop out names before scanning. The photo is sent to OpenAI to transcribe the math.", "Recorta los nombres antes de escanear. La foto se envía a OpenAI para transcribir las matemáticas.")}</p>
            {student && <p>{l("Saving to Library keeps a small private cover of the current photo.", "Guardar en Biblioteca conserva una portada privada pequeña de la foto actual.")}</p>}
            {budget && <p role="status">{l(`${budget.remaining} of 10 scans left. Resets at`, `Quedan ${budget.remaining} de 10 escaneos. Se restablece a las`)} {new Date(budget.resetsAt).toLocaleString(es ? "es" : "en")}.</p>}
            {available === false && <p>{l("Automatic scanning is unavailable. You can still enter your work.", "El escaneo automático no está disponible. Aún puedes escribir tu trabajo.")}</p>}
            <div className="worksheet-actions">
              <button className="primary" onClick={() => void submit("scan")} disabled={!available || !budget?.remaining || !!active || cropping}><ScanLine />{active === "scan" ? l("Scanning…", "Escaneando…") : l("Scan worksheet", "Escanear hoja")}</button>
              {(available === false || budget?.remaining === 0) && <button onClick={() => { setAvailable(undefined); setRefresh(value => value + 1); }}>{l("Refresh scan allowance", "Actualizar escaneos disponibles")}</button>}
            </div>
          </div>
        </section>
        <section className="card">
          <h2>{l("Transcription", "Transcripción")}</h2>
          <p>{l("Compare every problem against the photo. Check minus signs, numbers, and missing steps. You can also type the work yourself.", "Compara cada problema con la foto. Revisa los signos menos, los números y los pasos que falten. También puedes escribir el trabajo.")}</p>
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          {problems.map((problem, index) => {
            const number = index + 1;
            const result = results?.[index];
            const open = expanded.has(problem.key);
            const heading = l(`Problem ${number}`, `Problema ${number}`);
            const panel = `${groupId}-${problem.key}`;
            const preview = problem.lines.find(line => line.math.trim())?.math;
            return <section key={problem.key} className="worksheet-problem" role="group" aria-label={heading}>
              <button type="button" className="worksheet-problem-toggle" aria-expanded={open} aria-controls={panel} onClick={() => setOpen(problem.key, !open)}>
                <span>
                  <strong>{heading}{problem.label.trim() && ` · ${problem.label.trim()}`}</strong>
                  {!open && preview && <span className="worksheet-problem-preview">{preview}</span>}
                </span>
                {!open && result && <small>{result.status === "mistake" ? l(`Check step ${result.index + 1}`, `Revisa el paso ${result.index + 1}`)
                  : result.status === "correct" ? l("No error found", "Sin errores detectados")
                  : result.status === "outside" ? l("Outside the checker", "Fuera del verificador")
                  : l("Needs review", "Requiere revisión")}</small>}
                <ChevronDown aria-hidden="true" />
              </button>
              <fieldset className="worksheet-problem-body" id={panel} hidden={!open} disabled={active === "crop"}>
              <label>{l("Label (optional)", "Etiqueta (opcional)")}<input value={problem.label} maxLength={labelLength} onChange={event => update(index, { ...problem, label: event.target.value })} /></label>
              <label>{l("Type of work", "Tipo de trabajo")}
                <select value={problem.kind} onChange={event => update(index, { ...problem, kind: event.target.value as Problem["kind"] })}>
                  <option value="single">{l("Arithmetic or one-variable linear work", "Aritmética o ecuación lineal de una variable")}</option>
                  <option value="system">{l("System of equations", "Sistema de ecuaciones")}</option>
                  <option value="other">{l("Other math", "Otro tipo de matemáticas")}</option>
                </select>
              </label>
              {problem.kind !== "single" && !result && <p>{l("Outside the current checker", "Fuera del alcance del verificador")}</p>}
              <div className="worksheet-lines">
                {problem.lines.map((line, i) => {
                  const step = i + 1;
                  const unreadableId = `${panel}-${step}-unreadable`;
                  return <div className="worksheet-line" key={i}>
                    <span className="worksheet-line-number" aria-hidden="true">{step}</span>
                    <div className="worksheet-line-input">
                      <input aria-label={l(`Step ${step}`, `Paso ${step}`)} aria-describedby={line.unreadable ? unreadableId : undefined}
                        value={line.math} maxLength={lineLength} onChange={event => updateLine(index, i, { ...line, math: event.target.value })}
                        onPaste={event => pasteLines(event, index, i)} autoComplete="off" spellCheck={false} />
                      {line.unreadable && <span id={unreadableId} className="worksheet-unreadable">{l("Unreadable", "Ilegible")}</span>}
                    </div>
                    <details className="worksheet-step-options" name={`${groupId}-step-options`} onBlur={event => {
                      if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
                    }} onKeyDown={event => {
                      if (event.key === "Escape" && event.currentTarget.open) {
                        event.preventDefault();
                        closeStepOptions(event.currentTarget);
                      }
                    }}>
                      <summary aria-label={l(`Options for step ${step}`, `Opciones del paso ${step}`)}><Ellipsis aria-hidden="true" /></summary>
                      <div className="worksheet-step-menu" onClick={event => {
                        const details = event.currentTarget.closest("details");
                        if (details) closeStepOptions(details);
                      }}>
                        <button type="button" onClick={() => updateLine(index, i, { ...line, unreadable: !line.unreadable })}>
                          {line.unreadable ? l("Mark readable", "Marcar como legible") : l("Mark unreadable", "Marcar como ilegible")}
                        </button>
                        {i > 0 && <button type="button" disabled={problems.length === problemLimit} onClick={() => split(index, i)}>{l("Split here", "Dividir aquí")}</button>}
                        <button type="button" disabled={problem.lines.length === 1} onClick={() => update(index, { ...problem, lines: problem.lines.filter((_, j) => j !== i) })}>{l("Remove step", "Quitar paso")}</button>
                      </div>
                    </details>
                  </div>;
                })}
              </div>
              <div className="worksheet-actions">
                <button disabled={problem.lines.length === lineLimit} onClick={() => update(index, { ...problem, lines: [...problem.lines, emptyLine()] })}><Plus />{l("Add line", "Añadir línea")}</button>
                <button aria-label={l("Move problem up", "Subir problema")} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp /></button>
                <button aria-label={l("Move problem down", "Bajar problema")} disabled={number === problems.length} onClick={() => move(index, 1)}><ArrowDown /></button>
                {number < problems.length && <button disabled={problem.lines.length + problems[index + 1].lines.length > lineLimit} onClick={() => merge(index)}>{l("Merge with next", "Combinar con el siguiente")}</button>}
                <button disabled={problems.length === 1} onClick={() => edit(problems.filter((_, i) => index !== i))}>{l("Remove problem", "Quitar problema")}</button>
              </div>
              {result && <div className="worksheet-feedback" role="status">
                {"strength" in result && result.strength !== undefined && <p>{l(`Step ${result.strength + 1} correctly preserved the value or solution.`, `El paso ${result.strength + 1} conservó correctamente el valor o la solución.`)}</p>}
                {result.status === "correct" && <p>{l("No error detected in the steps shown.", "No se detectó ningún error en los pasos mostrados.")}</p>}
                {result.status === "review" && <p>{l("Fill in or resolve the unreadable steps before checking this problem.", "Completa o corrige los pasos ilegibles antes de revisar este problema.")}</p>}
                {result.status === "outside" && <p>{l("Outside the current checker", "Fuera del alcance del verificador")}{result.index !== undefined && l(` at step ${result.index + 1}`, ` en el paso ${result.index + 1}`)}.</p>}
                {result.status === "mistake" && <>
                  <p><strong>{l(`First mistake at step ${result.index + 1}`, `Primer error en el paso ${result.index + 1}`)}</strong> · {result.uncertain ? l("Cause uncertain", "Causa incierta") : skills[result.skill] && tr(skills[result.skill][0])}</p>
                  <p>{tr(result.hint)}</p>
                  {result.index + 1 < problem.lines.length && <p>{l("Later steps have not been checked.", "Los pasos posteriores aún no se han revisado.")}</p>}
                </>}
                {student && result.status !== "review" && problem.lines.every(line => !line.unreadable && line.math.trim()) &&
                  (savedCopies[index] ? <a href={"/library/" + encodeURIComponent(savedCopies[index])}>{l("View in Library", "Ver en Biblioteca")}</a> :
                    <button disabled={saving !== undefined} onClick={() => void save(index)}>{saving === index ? l("Saving…", "Guardando…") : l("Save to Library", "Guardar en Biblioteca")}</button>)}
              </div>}
              </fieldset>
            </section>;
          })}
          <div className="worksheet-actions worksheet-review-actions">
            <button onClick={() => {
              const added = emptyProblem(nextKey.current++);
              setOpen(added.key, true);
              edit([...problems, added]);
            }} disabled={problems.length === problemLimit || active === "crop"}><Plus />{l("Add problem", "Añadir problema")}</button>
            <button className="primary" onClick={() => void submit("check")} disabled={!!active || cropping || !hasWork}>{active === "check" ? l("Checking…", "Revisando…") : l("Confirm transcription and check", "Confirmar transcripción y revisar")}</button>
          </div>
        </section>
      </div>
    </>
  );
}
