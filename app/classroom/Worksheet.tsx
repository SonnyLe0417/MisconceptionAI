"use client";

import { useEffect, useRef, useState } from "react";
import { skills } from "../../lib/taxonomy";
import { previewMath } from "../../lib/expression";
import { MathLine } from "../MathRenderer";
import { classroomRequest, type Run } from "./client";

type Diagnosis = { index: number; skill: number; uncertain: boolean; question: string; hints: string[] };
export type WorksheetData = {
  work: { id: string; title: string; lines: string[]; revision: number; status: string; assignment: string | null };
  assignment: { id: string; title: string; instructions: string; due: string | null; attachment: boolean } | null;
  readOnly: boolean;
  versions: { version: number; lines: string[]; review: string | null; feedback: string | null }[];
};

export default function Worksheet({ initial, busy, run, refresh, notice }: {
  initial: WorksheetData; busy: boolean; run: Run; refresh: () => Promise<void>; notice: (message: string) => void;
}) {
  const [text, setText] = useState(() => initial.work.lines.join("\n"));
  const [revision, setRevision] = useState(initial.work.revision);
  const [finding, setFinding] = useState<Diagnosis>();
  const [fix, setFix] = useState("");
  const [hints, setHints] = useState(0);
  const [correct, setCorrect] = useState<boolean>();
  const attempt = useRef<string | undefined>(undefined);
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const payload = { id: initial.work.id, lines, revision };
  const workPayload = { id: initial.work.id, lines };
  const invalid = lines.length > 20 || lines.some((line) => line.length > 200);
  const canSubmit = initial.work.assignment && ["In Progress", "Needs Revision"].includes(initial.work.status);
  const workLine = finding && finding.index >= 0 ? lines[finding.index] : null;

  useEffect(() => {
    setText(initial.work.lines.join("\n"));
    setRevision(initial.work.revision);
    attempt.current = undefined;
  }, [initial.work]);

  return <div className="learning-stack mt-4">
    <section className="card learning-panel">
      <div className="learning-heading">
        <h2>{initial.assignment?.title ?? initial.work.title}</h2>
        <small>{initial.work.assignment ? initial.work.status : "Private worksheet"}</small>
      </div>
      {initial.assignment && <>
        <p className="learning-lines">{initial.assignment.instructions}</p>
        {initial.assignment.due && <p>Due {initial.assignment.due}</p>}
        {initial.assignment.attachment && <a href={"/api/learn?attachment=" + initial.assignment.id}>Download worksheet attachment</a>}
      </>}
      {initial.readOnly ? <p>This worksheet is read-only.</p> : <p>Enter one math step per line. Save the draft to open it on another device.</p>}
      <label className="learning-fields">Your steps
        <textarea rows={8} value={text} maxLength={4200} readOnly={initial.readOnly} disabled={busy} onChange={(event) => {
          setText(event.target.value);
          setFinding(undefined);
          setFix("");
          setCorrect(undefined);
          setHints(0);
          attempt.current = undefined;
        }} placeholder={"3(x + 4) = 21\n3x + 4 = 21"} />
      </label>
      {invalid && <p role="alert" className="learning-error">Use at most 20 steps, each under 200 characters.</p>}
      <div className="actions mt-4">
        {!initial.readOnly && <>
          <button disabled={busy || invalid} onClick={() => void run(async () => {
            const result = await classroomRequest<{ revision: number }>("save", payload);
            setRevision(result.revision);
            attempt.current = undefined;
            notice("Private draft saved.");
          })}>Save private draft</button>
          <button className="primary" disabled={busy || invalid || !lines.length} onClick={() => void run(async () => {
            setCorrect(undefined); setFix(""); setHints(0);
            setFinding(await classroomRequest<Diagnosis>("inspect", workPayload));
          })}>Check steps</button>
          {canSubmit && <button disabled={busy || invalid || !lines.length} onClick={() => {
            if (!window.confirm("Turn in these steps? Your classroom teacher will be able to see this version.")) return;
            const retry = attempt.current ??= crypto.randomUUID();
            void run(async () => {
              await classroomRequest("submit", { ...payload, retry });
              await refresh();
              notice("Worksheet turned in.");
            });
          }}>{initial.work.status === "Needs Revision" ? "Resubmit" : "Turn in"}</button>}
        </>}
        <button disabled={busy} onClick={() => {
          if (text !== initial.work.lines.join("\n") && !window.confirm("Reload the saved worksheet? Unsaved edits will be cleared.")) return;
          void run(refresh);
        }}>Reload saved work</button>
      </div>
    </section>
    {finding && <section className="card learning-panel" aria-live="polite">
      <h3>{finding.index === -1 ? "No incorrect step found" : `Check step ${finding.index + 1}`}</h3>
      {workLine && <>
        {previewMath(workLine) ? <MathLine s={previewMath(workLine)!} /> : <p>{workLine}</p>}
        <p><strong>{finding.uncertain ? "Cause uncertain" : skills[finding.skill]?.[0]}</strong></p>
        <p>{finding.question}</p>
        {finding.hints.slice(0, hints).map((hint) => <p key={hint}>{hint}</p>)}
        {hints < finding.hints.length && <button disabled={busy} onClick={() => setHints(hints + 1)}>Show hint</button>}
        <form className="learning-fields" onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const result = await classroomRequest<{ valid: boolean }>("correct", { ...workPayload, fix });
            setCorrect(result.valid);
          });
        }}>
          <label>Corrected step<input value={fix} onChange={(event) => { setFix(event.target.value); setCorrect(undefined); }} maxLength={200} required disabled={busy} /></label>
          <button disabled={busy}>Check correction</button>
          {correct !== undefined && <p role="status">{correct ? "Correction verified. Update your worksheet to save or turn in the revised steps." : "This correction didn’t pass. Review the last correct line and try again."}</p>}
        </form>
      </>}
    </section>}
    {initial.versions.length > 0 && <section className="card learning-panel">
      <h3>Submission history</h3>
      {initial.versions.map((version) => <details key={version.version} className="learning-submission">
        <summary>Version {version.version}{version.review ? " · " + version.review : ""}</summary>
        <ol>{version.lines.map((line, i) => <li key={i}>{line}</li>)}</ol>
        {version.feedback && <p>Teacher feedback · {version.feedback}</p>}
      </details>)}
    </section>}
  </div>;
}
