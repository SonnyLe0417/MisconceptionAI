"use client";

import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { worksheetResult, type Problem, type WorksheetResult } from "../../lib/worksheet";
import { WorksheetTutor, worksheetRequest } from "../WorksheetTutor";
import { classroomRequest, type Run } from "./client";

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
  const [finding, setFinding] = useState<WorksheetResult>();
  const attempt = useRef<string | undefined>(undefined);
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const payload = { id: initial.work.id, lines, revision };
  const problem: Problem = { label: "", kind: "single", lines: lines.map(math => ({ math, unreadable: false })) };
  const invalid = lines.length > 20 || lines.some((line) => line.length > 200);
  const canSubmit = initial.work.assignment && ["In Progress", "Needs Revision"].includes(initial.work.status);

  useEffect(() => {
    setText(initial.work.lines.join("\n"));
    setRevision(initial.work.revision);
    setFinding(undefined);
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
            setFinding(undefined);
            const { results } = await worksheetRequest(z.object({ results: z.tuple([worksheetResult]) }), {
              action: "check", work: initial.work.id, problems: [problem],
            });
            setFinding(results[0]);
          })}>Check steps</button>
          {canSubmit && <button disabled={busy || invalid || !lines.length} onClick={() => {
            if (!window.confirm("Turn in these steps? Your teacher can see this version and the tutoring outcomes will be included in classroom totals.")) return;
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
    {finding && <section className="card learning-panel">
      <WorksheetTutor problem={problem} result={finding} work={initial.work.id} disabled={busy || initial.readOnly}
        apply={(fix, index) => {
          setText(lines.map((line, i) => i === index ? fix : line).join("\n"));
          setFinding(undefined);
        }} />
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
