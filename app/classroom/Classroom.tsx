"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, BookOpen, ChartNoAxesColumn, Plus, Settings2, Users, X } from "lucide-react";
import { skills } from "../../lib/taxonomy";
import { AccountForm, Onboard } from "./Account";
import { useAccount } from "../AccountState";
import { ProfileSummary } from "../ProfileAvatar";
import { useLanguage } from "../locale";
import type { ClassroomProfile } from "../../lib/profile";
import { classroomRequest, ClassroomError, value, type Run } from "./client";
import Worksheet, { type WorksheetData } from "./Worksheet";
import "./classroom.css";

type Room = { id: string; name: string; description: string; archived: boolean; owner?: boolean };
type Assignment = { id: string; title: string; instructions: string; due: string | null; state: string; attachment: boolean; status: string | null; counts: Record<string, number> | null };
type Member = { id: string; name: string; status: string; turnedIn: number; reviewed: number };
type TutoringReport = {
  errors: number; uncertain: number; corrected: number; firstCorrect: number; firstIncorrect: number; solved: number;
  predictions: { skill: number; total: number }[];
};
type RoomData = { room: Room; owner: boolean; hasCode: boolean; assignments: Assignment[]; roster: Member[] | null; members: ClassroomProfile[]; misconceptions: { skill: number; total: number }[] | null; tutoring?: TutoringReport | null };
type HomeData = { rooms: Room[]; independent: { id: string; title: string }[]; progress: { skill: number; verified: number }[] };
type Version = { version: number; lines: string[]; review: string | null; feedback: string | null; submitted_at: string };
type Submission = { id: string; name: string; status: string; versions: Version[] };
type View = { mode: "home" } | { mode: "room"; data: RoomData } | { mode: "work"; data: WorksheetData; returnRoom?: string };
const states = ["Not Started", "In Progress", "Submitted", "Needs Revision", "Reviewed"];

function Form({ onSubmit, children, busy, label }: { onSubmit: (data: FormData) => void; children: ReactNode; busy: boolean; label: string }) {
  return <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit(new FormData(event.currentTarget));
  }}>
    <fieldset className="learning-fields" disabled={busy}>{children}<button className="primary">{label}</button></fieldset>
  </form>;
}

function RoomFields({ room }: { room?: Room }) {
  return <>
    <label>Classroom name<input name="name" defaultValue={room?.name} required maxLength={80} /></label>
    <label>Description<textarea name="description" defaultValue={room?.description} maxLength={1000} rows={2} /></label>
  </>;
}

function AssignmentFields({ assignment }: { assignment?: Assignment }) {
  return <>
    <label>Worksheet title<input name="title" defaultValue={assignment?.title} required maxLength={120} /></label>
    <label>Instructions<textarea name="instructions" defaultValue={assignment?.instructions} maxLength={8000} rows={4} /></label>
    <label>Due date (optional)<input name="due" type="date" defaultValue={assignment?.due ?? ""} /></label>
  </>;
}

function assignmentInput(fields: FormData) {
  return { title: value(fields, "title"), instructions: value(fields, "instructions"), due: value(fields, "due") || null };
}

async function attachmentInput(file: File) {
  if (file.size > 2_000_000 || !["application/pdf", "image/png", "image/jpeg"].includes(file.type))
    throw new Error("Choose a PDF, PNG, or JPEG under 2 MB.");
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The attachment could not be read."));
    reader.readAsDataURL(file);
  });
  return { name: file.name, mime: file.type, content };
}

function AssignmentPanel({ item, room, busy, change, openWork, run }: {
  item: Assignment; room: RoomData; busy: boolean; change: (action: string, body: object, message?: string) => Promise<void>;
  openWork: (id: string, room: string) => Promise<void>; run: Run;
}) {
  const [submissions, setSubmissions] = useState<Submission[] | null>(null);
  const editable = room.owner && !room.room.archived && item.state !== "archived";
  const inspect = async () => {
    const data = await classroomRequest<{ submissions: Submission[] }>("assignment-submissions", { id: item.id });
    setSubmissions(data.submissions);
  };
  return <article className="card learning-panel">
    <div className="learning-heading"><h3>{item.title}</h3><small>{room.owner ? item.state : item.status}</small></div>
    {item.due && <p>Due {item.due}</p>}
    {(room.owner || item.state === "published") && <p className="learning-lines">{item.instructions}</p>}
    {item.attachment && (room.owner || item.state === "published") && <p><a href={"/api/learn?attachment=" + item.id}>Download worksheet attachment</a></p>}
    {room.owner ? <>
      <p className="learning-counts">{states.map((status) => <span key={status}>{status} <strong>{item.counts?.[status] ?? 0}</strong></span>)}</p>
      <div className="actions">
        {editable && <>
          {item.state !== "published" ? <button disabled={busy} onClick={() => void run(() => change("assignment-state", { id: item.id, state: "published" }, "Worksheet published."))}>Publish</button> :
            <button disabled={busy} onClick={() => void run(() => change("assignment-state", { id: item.id, state: "unpublished" }, "Worksheet unpublished."))}>Unpublish</button>}
          <button disabled={busy} onClick={() => {
            if (window.confirm("Archive this worksheet? Its submissions will be preserved.")) void run(() => change("assignment-state", { id: item.id, state: "archived" }, "Worksheet archived."));
          }}>Archive worksheet</button>
        </>}
        <button disabled={busy} onClick={() => submissions ? setSubmissions(null) : void run(inspect)}>{submissions ? "Hide submissions" : "View submissions"}</button>
      </div>
      {editable && <details className="mt-4">
        <summary>Edit worksheet</summary>
        <Form busy={busy} label="Save worksheet" onSubmit={(fields) => void run(() => change("assignment-edit", { id: item.id, ...assignmentInput(fields) }, "Worksheet updated."))}>
          <AssignmentFields assignment={item} />
        </Form>
        <Form busy={busy} label="Upload or replace attachment" onSubmit={(fields) => void run(async () => {
          const file = fields.get("attachment");
          if (!(file instanceof File) || !file.size) throw new Error("Choose a worksheet attachment.");
          await change("attachment-set", { id: item.id, ...await attachmentInput(file) }, "Attachment saved.");
        })}>
          <label>Worksheet attachment<input name="attachment" type="file" required accept="application/pdf,image/png,image/jpeg" /></label>
        </Form>
        {item.attachment && <button disabled={busy} onClick={() => void run(() => change("attachment-set", { id: item.id, content: null }, "Attachment removed."))}>Remove attachment</button>}
      </details>}
      {submissions && <section className="mt-4">
        <h4>Turned-in work</h4>
        {!submissions.length && <p>No students have turned in this worksheet.</p>}
        {submissions.map((submission) => <details key={submission.id} className="learning-submission">
          <summary>{submission.name} · {submission.status}</summary>
          {submission.versions.map((version, i) => <section key={version.version} className="mt-4">
            <h4>Version {version.version}</h4>
            <ol>{version.lines.map((line, j) => <li key={j}>{line}</li>)}</ol>
            {version.review && <p>{version.review}{version.feedback ? " · " + version.feedback : ""}</p>}
            {i === 0 && editable && submission.status !== "Needs Revision" && (
              <Form busy={busy} label="Save review" onSubmit={(fields) => void run(async () => {
                await change("assignment-review", { id: item.id, work: submission.id, version: version.version, status: value(fields, "status"), feedback: value(fields, "feedback") }, "Review saved.");
                await inspect();
              })}>
                <label>Review status<select name="status"><option>Reviewed</option><option>Needs Revision</option></select></label>
                <label>Feedback<textarea name="feedback" maxLength={2000} rows={2} /></label>
              </Form>
            )}
          </section>)}
        </details>)}
      </section>}
    </> : <div className="actions">
      {!room.room.archived || item.status !== "Not Started" ? <button className="primary" disabled={busy} onClick={() => void run(async () => {
        const result = await classroomRequest<{ id: string }>("assignment-start", { id: item.id });
        await openWork(result.id, room.room.id);
      })}>{item.status === "Not Started" ? "Start worksheet" : "Open my work"}</button> : null}
    </div>}
  </article>;
}

export default function Classroom() {
  const { l } = useLanguage();
  const { session, refreshAccount, clearAccount } = useAccount();
  const [home, setHome] = useState<HomeData>();
  const [view, setView] = useState<View>({ mode: "home" });
  const [joinCode, setJoinCode] = useState("");
  const [addingClass, setAddingClass] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pending = useRef(false);

  async function refresh() {
    const account = await refreshAccount();
    if (account.profile && !account.profile.deleting) setHome(await classroomRequest<HomeData>("list"));
    else { setHome(undefined); setView({ mode: "home" }); }
  }

  async function openRoom(id: string) {
    setView({ mode: "room", data: await classroomRequest<RoomData>("room", { id }) });
    setJoinCode("");
  }

  async function openWork(id: string, returnRoom?: string) {
    setView({ mode: "work", data: await classroomRequest<WorksheetData>("work", { id }), returnRoom });
  }

  const run: Run = async (work) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try { await work(); }
    catch (exception) {
      setError(exception instanceof Error ? exception.message : "Could not complete this action.");
      if (exception instanceof ClassroomError && exception.status === 401 && session?.signedIn) {
        clearAccount();
        setHome(undefined);
        setView({ mode: "home" });
        setJoinCode("");
        setError("Your session expired. Sign in again.");
      }
    } finally { pending.current = false; setBusy(false); }
  };

  useEffect(() => {
    void run(async () => {
      await refresh();
      const query = new URLSearchParams(location.search);
      const work = query.get("work");
      if (work) {
        window.history.replaceState(null, "", location.pathname);
        await openWork(work);
      }
    });
  }, []);

  async function changeRoom(action: string, body: object, notice?: string) {
    if (view.mode !== "room") return;
    await classroomRequest(action, body);
    setView({ mode: "room", data: await classroomRequest<RoomData>("room", { id: view.data.room.id }) });
    if (notice) setMessage(notice);
  }

  const profile = session?.profile;
  const room = view.mode === "room" ? view.data : null;
  const roomTeacher = room?.members?.find(member => member.role === "teacher");
  const classmates = room?.members?.filter(member => member.role === "student" && member.id !== profile?.id) ?? [];
  return <div className="learning">
    <div className="learning-heading">
      <h1>Classroom</h1>
      <div className="actions">
        <a href="/workspace">Worksheet checker</a>
      </div>
    </div>
    {busy && <p role="status">Please wait…</p>}
    {error && <p role="alert" className="learning-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!session && !busy && <button onClick={() => void run(refresh)}>Retry loading Classroom</button>}
    {session && !session.configured && <section className="card learning-panel">
      <p>Classroom accounts are unavailable in this environment.</p>
      <a href="/teacher?judge=1">Open the synthetic class report</a>
    </section>}
    {session?.configured && !session.signedIn && <AccountForm session={session} busy={busy} run={run} refresh={refresh} notice={setMessage} />}
    {session?.signedIn && !profile && <Onboard busy={busy} run={run} refresh={refresh} />}
    {profile?.deleting && <a href="/settings">Finish deleting your account in Settings</a>}
    {profile && !profile.deleting && <>
      {view.mode !== "home" && <button disabled={busy} onClick={() => void run(async () => {
        if (view.mode === "work" && view.returnRoom) await openRoom(view.returnRoom);
        else { await refresh(); setView({ mode: "home" }); setJoinCode(""); }
      })}>{view.mode === "work" && view.returnRoom ? "Back to classroom" : "My classrooms"}</button>}
      {view.mode === "home" && <div className="classroom-home">
        <section aria-labelledby="classrooms-heading">
          <div className="classroom-home-heading">
            <h2 id="classrooms-heading">My classrooms</h2>
            <button type="button" className="classroom-add" aria-expanded={addingClass} aria-controls="classroom-add-panel"
              onClick={() => setAddingClass(!addingClass)}>
              {addingClass ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}{addingClass ? "Close" : "Add class"}
            </button>
          </div>
          {addingClass && <section id="classroom-add-panel" className="card learning-panel classroom-add-panel">
          <h3>{profile.role === "teacher" ? "Create classroom" : "Join classroom"}</h3>
          {profile.role === "teacher" ? <Form busy={busy} label="Create classroom" onSubmit={(fields) => void run(async () => {
            const result = await classroomRequest<{ id: string; code: string }>("create-room", { name: value(fields, "name"), description: value(fields, "description") });
            await openRoom(result.id); setAddingClass(false); setJoinCode(result.code); setMessage("Classroom created.");
          })}><RoomFields /></Form> : <Form busy={busy} label="Join classroom" onSubmit={(fields) => void run(async () => {
            const result = await classroomRequest<{ id: string }>("join", { code: value(fields, "code") });
            await openRoom(result.id); setAddingClass(false);
          })}><label>Classroom code<input name="code" required maxLength={18} autoComplete="off" /></label></Form>}
          </section>}
          {home && !home.rooms.length && <p className="classroom-empty">No classrooms yet. Select Add class to get started.</p>}
          <ul className="classroom-card-grid">{home?.rooms.map((item, index) => <li key={item.id}>
            <button type="button" className={`classroom-tile classroom-tile--${index % 4}`} disabled={busy}
              onClick={() => void run(() => openRoom(item.id))}>
              <span className="classroom-tile-cover"><BookOpen aria-hidden="true" /><strong>{item.name}</strong></span>
              <span className="classroom-tile-body"><span>{item.description || "Classroom"}</span>
                {item.archived && <small>Archived</small>}</span>
              <span className="classroom-tile-footer">Open classroom <ArrowRight aria-hidden="true" /></span>
            </button>
          </li>)}</ul>
        </section>
        {profile.role === "student" && <details className="card learning-panel classroom-independent">
          <summary>Independent worksheets</summary>
          <p>Your work stays private.</p>
          <ul className="learning-list">{home?.independent.map((item) => <li key={item.id}><button disabled={busy} onClick={() => void run(() => openWork(item.id))}>{item.title}</button></li>)}</ul>
          <Form busy={busy} label="Start worksheet" onSubmit={(fields) => void run(async () => {
            const result = await classroomRequest<{ id: string }>("independent", { title: value(fields, "title") });
            await openWork(result.id);
          })}><label>Worksheet name<input name="title" required maxLength={80} /></label></Form>
          <WorksheetProgress progress={home?.progress ?? []} />
        </details>}
      </div>}
      {room && <div className="learning-grid">
        <section className="card learning-panel classroom-overview">
          <div className="classroom-overview-header">
            <span className="classroom-overview-icon"><BookOpen aria-hidden="true" /></span>
            <div>
              <span className="classroom-eyebrow">Classroom overview</span>
              <h2>{room.room.name}</h2>
            </div>
          </div>
          {room.room.description && <p className="learning-lines">{room.room.description}</p>}
          {room.room.archived && <p>Archived. Classwork is read-only.</p>}
          {room.owner ? <>
            <div className="classroom-controls">
              <h3><Settings2 aria-hidden="true" /> Classroom controls</h3>
              <div className="classroom-control-actions">
              <button disabled={busy} onClick={() => {
                if (!room.room.archived && !window.confirm("Archive this classroom? Its assignments and submissions will be preserved.")) return;
                void run(async () => {
                  await changeRoom("archive", { id: room.room.id, archived: !room.room.archived });
                  setJoinCode("");
                });
              }}>{room.room.archived ? "Restore classroom" : "Archive classroom"}</button>
              {!room.room.archived && <>
                <button disabled={busy} onClick={() => void run(async () => {
                  const result = await classroomRequest<{ code: string }>("code", { id: room.room.id, enabled: true });
                  setJoinCode(result.code);
                  setView({ mode: "room", data: await classroomRequest<RoomData>("room", { id: room.room.id }) });
                })}>{room.hasCode ? "Regenerate join code" : "Generate join code"}</button>
                {room.hasCode && <button disabled={busy} onClick={() => void run(async () => {
                  await changeRoom("code", { id: room.room.id, enabled: false }, "Join code deactivated.");
                  setJoinCode("");
                })}>Deactivate join code</button>}
              </>}
              </div>
            </div>
            {joinCode && <div className="classroom-join-code"><span>Share this join code</span><strong className="learning-code">{joinCode}</strong></div>}
            {!room.room.archived && <details className="mt-4"><summary>Edit classroom</summary>
              <Form busy={busy} label="Save classroom" onSubmit={(fields) => void run(() => changeRoom("edit-room", { id: room.room.id, name: value(fields, "name"), description: value(fields, "description") }, "Classroom updated."))}><RoomFields room={room.room} /></Form>
            </details>}
            <section className="classroom-overview-section">
            <h3><Users aria-hidden="true" /> Student roster <span className="classroom-count">{room.roster?.length ?? 0}</span></h3>
            {!room.roster?.length && <p>No students have joined.</p>}
            <ul className="learning-list">{room.roster?.map((member) => <li key={member.id}>
              <div><ProfileSummary profile={room.members?.find(person => person.id === member.id) ?? member} room={room.room.id} />
                <small>{member.status} · {member.turnedIn} turned in · {member.reviewed} reviewed</small></div>
              {member.status === "active" && !room.room.archived && <button disabled={busy} onClick={() => {
                if (window.confirm("Remove this student from the classroom?")) void run(() => changeRoom("remove", { id: room.room.id, student: member.id }, "Student removed."));
              }}>Remove</button>}
            </li>)}</ul>
            </section>
            <section className="classroom-overview-section">
            <h3><ChartNoAxesColumn aria-hidden="true" /> Predictions from submitted steps</h3>
            {room.misconceptions?.length ? <ul>{room.misconceptions.map(({ skill, total }) => <li key={skill}>{skills[skill]?.[0]} · {total}</li>)}</ul> :
              <p>No specific predictions in the submitted steps yet.</p>}
            </section>
            {room.tutoring && <TutoringSummary report={room.tutoring} />}
          </> : <><button disabled={busy} onClick={() => {
            if (window.confirm("Leave this classroom? Access to class worksheets will end.")) void run(async () => {
              await classroomRequest("leave", { id: room.room.id }); await refresh(); setView({ mode: "home" });
            });
          }}>Leave classroom</button>
          {roomTeacher && !room.room.archived && <section className="classmate-section">
            <h3>{l("Teacher", "Docente")}</h3>
            <ProfileSummary profile={roomTeacher} room={room.room.id} />
          </section>}
          {!room.room.archived && <section className="classmate-section" aria-labelledby="classmate-heading">
            <h3 id="classmate-heading">{l("Classmates", "Compañeros de clase")}</h3>
            {classmates.length ? <ul className="learning-list">
              {classmates.map(member => <li key={member.id}>
                <ProfileSummary profile={member} room={room.room.id} />
              </li>)}
            </ul> : <p>{l("No classmates have joined yet.", "Aún no se han unido compañeros.")}</p>}
          </section>}
          </>}
        </section>
        <section className="learning-stack">
          <h2>Worksheets</h2>
          {room.owner && !room.room.archived && <details className="card learning-panel"><summary>Create worksheet</summary>
            <Form busy={busy} label="Save draft" onSubmit={(fields) => void run(() => changeRoom("assignment-create", { id: room.room.id, ...assignmentInput(fields) }, "Draft saved."))}><AssignmentFields /></Form>
          </details>}
          {!room.assignments.length && <p>No worksheets to show.</p>}
          {room.assignments.map((assignment) => <AssignmentPanel key={assignment.id} item={assignment} room={room} busy={busy} change={changeRoom} openWork={openWork} run={run} />)}
        </section>
      </div>}
      {view.mode === "work" && <Worksheet key={view.data.work.id} initial={view.data} busy={busy} run={run} refresh={() => openWork(view.data.work.id, view.returnRoom)} notice={setMessage} />}
    </>}
  </div>;
}

function TutoringSummary({ report }: { report: TutoringReport }) {
  return <section className="classroom-overview-section classroom-tutoring" aria-label="Tutoring outcomes">
    <h3>Tutoring outcomes from turned-in worksheets</h3>
    <dl className="learning-counts">
      <div><dt>Detected mathematical errors</dt><dd>{report.errors}</dd></div>
      <div><dt>Specific predictions</dt><dd>{report.errors - report.uncertain}</dd></div>
      <div><dt>Uncertain diagnoses</dt><dd>{report.uncertain}</dd></div>
      <div><dt>Verified corrections</dt><dd>{report.corrected}</dd></div>
      <div><dt>First follow-up answer correct</dt><dd>{report.firstCorrect}</dd></div>
      <div><dt>First follow-up answer incorrect</dt><dd>{report.firstIncorrect}</dd></div>
      <div><dt>Follow-ups solved, including retries</dt><dd>{report.solved}</dd></div>
    </dl>
    {!!report.predictions.length && <ul>{report.predictions.map(({ skill, total }) =>
      <li key={skill}>{skills[skill]?.[0]} · {total}</li>)}</ul>}
  </section>;
}

function WorksheetProgress({ progress }: { progress: HomeData["progress"] }) {
  return <section className="mt-4"><h3>Skill progress</h3>
    {progress.length ? <ul>{progress.map(({ skill, verified }) => <li key={skill}>{skills[skill]?.[0]} · {verified} verified {verified === 1 ? "correction" : "corrections"}</li>)}</ul> :
      <p>Verified corrections appear here after you check a worksheet.</p>}
  </section>;
}
