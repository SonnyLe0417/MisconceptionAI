"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, Check, CircleAlert, FileText, GraduationCap, Lightbulb, X } from "lucide-react";
import { AccountForm, type Session } from "./classroom/Account";
import { classroomRequest } from "./classroom/client";
import { useLanguage } from "./locale";
import "./classroom/classroom.css";
import "./landing.css";

export default function Landing() {
  const { l } = useLanguage();
  const [session, setSession] = useState<Session>();
  const [sessionError, setSessionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [mode, setMode] = useState<"signin" | "signup" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);

  useEffect(() => {
    let active = true;
    function loadSession() {
      void classroomRequest<Session>().then(
        (result) => { if (active) { setSession(result); setSessionError(false); } },
        () => { if (active) { setSession(undefined); setSessionError(true); } },
      );
    }
    function restoreSession(event: PageTransitionEvent) {
      if (event.persisted) loadSession();
    }
    loadSession();
    window.addEventListener("pageshow", restoreSession);
    return () => {
      active = false;
      window.removeEventListener("pageshow", restoreSession);
    };
  }, [attempt]);

  useEffect(() => {
    const panel = dialog.current;
    if (mode && panel && !panel.open) panel.showModal();
  }, [mode]);

  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : l("Please try again.", "Inténtalo de nuevo."));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <div className="landing">
    <section className="landing-hero" aria-labelledby="landing-title">
      <div className="landing-intro">
        <h1 id="landing-title">{l("Find where the math went wrong.", "Descubre dónde falló el cálculo.")}</h1>
        <p>{l(
          "MisconceptionAI checks math work line by line, highlights the first mistake, and gives a hint to help the student fix it.",
          "MisconceptionAI revisa el trabajo paso a paso, señala el primer error y da una pista para que el estudiante lo corrija.",
        )}</p>
        <div className="landing-actions">
          {session?.signedIn ? <a className="primary" href="/classroom">
            {l("Open Classroom", "Abrir Clase")} <ArrowRight aria-hidden="true" />
          </a> : <>
            <button type="button" className="primary" aria-haspopup="dialog" onClick={() => setMode("signin")}>
              {l("Sign in", "Iniciar sesión")} <ArrowRight aria-hidden="true" />
            </button>
            {session?.registration && <button type="button" aria-haspopup="dialog" onClick={() => setMode("signup")}>
              {l("Create account", "Crear cuenta")}
            </button>}
          </>}
        </div>
        <a className="landing-guest" href="/workspace">
          {l("Try the worksheet checker", "Probar el verificador")} <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>

      <figure className="landing-example">
        <figcaption><FileText size={19} aria-hidden="true" /> {l("Example worksheet", "Ejemplo de trabajo")}</figcaption>
        <ol className="landing-steps">
          <li>
            <span className="landing-step-icon"><Check size={17} aria-hidden="true" /></span>
            <span className="landing-equation">2(<var>x</var> + 3) = 14</span>
            <small>{l("Starting equation", "Ecuación inicial")}</small>
          </li>
          <li className="landing-misstep">
            <span className="landing-step-icon"><CircleAlert size={17} aria-hidden="true" /></span>
            <span className="landing-equation">2<var>x</var> + 3 = 14</span>
            <small>{l("First mistake", "Primer error")}</small>
          </li>
        </ol>
        <div className="landing-hint">
          <Lightbulb size={20} aria-hidden="true" />
          <div><strong>{l("Incomplete distribution", "Distribución incompleta")}</strong>
            <p>{l("The 2 was applied only to x. What is 2 times 3?", "El 2 solo se aplicó a x. ¿Cuánto es 2 por 3?")}</p>
          </div>
        </div>
      </figure>
    </section>

    <section className="landing-roles" aria-label={l("Who it’s for", "Para quién es")}>
      <div>
        <BookOpen aria-hidden="true" />
        <h2>{l("For students", "Para estudiantes")}</h2>
        <p>{l("Type or upload your work, see where your steps changed the math, and check your correction.", "Escribe o sube tu trabajo, encuentra el paso donde cambió el cálculo y comprueba tu corrección.")}</p>
      </div>
      <div>
        <GraduationCap aria-hidden="true" />
        <h2>{l("For teachers", "Para docentes")}</h2>
        <p>{l("Create classrooms, assign worksheets, and review the work students choose to turn in.", "Crea clases, asigna ejercicios y revisa el trabajo que los estudiantes decidan entregar.")}</p>
      </div>
    </section>

    <section className="landing-help" id="help" aria-labelledby="landing-help-title">
      <h2 id="landing-help-title">{l("Help", "Ayuda")}</h2>
      <div>
        <details>
          <summary>{l("Do I need an account?", "¿Necesito una cuenta?")}</summary>
          <p>{l("Use the worksheet checker as a guest. Sign in to join or manage classrooms or to save private work as a student.", "Usa el verificador como invitado. Inicia sesión para unirte a una clase, administrarla o guardar tu trabajo privado como estudiante.")}</p>
        </details>
        <details>
          <summary>{l("Who can see my classroom work?", "¿Quién puede ver mi trabajo de clase?")}</summary>
          <p>{l("Teachers see the work you turn in to a classroom they own. Your drafts and independent work are private.", "Tus docentes ven el trabajo que entregas a su clase. Tus borradores y tu trabajo independiente son privados.")}</p>
        </details>
      </div>
    </section>

    <footer className="landing-footer">
      <strong>MisconceptionAI</strong>
      <div>
        <a href="/impact#privacy">{l("Privacy", "Privacidad")}</a>
        <a href="#help">{l("Help", "Ayuda")}</a>
      </div>
    </footer>

    <dialog ref={dialog} className="landing-dialog" aria-label={l("Classroom account", "Cuenta de Clase")}
      onCancel={(event) => { if (pending.current) event.preventDefault(); }}
      onClose={() => { setMode(null); setMessage(""); setError(""); }}>
      {mode && <>
        <button type="button" className="landing-close" aria-label={l("Close account form", "Cerrar formulario de cuenta")}
          disabled={busy} onClick={() => dialog.current?.close()}><X size={19} aria-hidden="true" /></button>
        {session?.configured && <AccountForm session={session} initialMode={mode} busy={busy} run={run} notice={setMessage}
          refresh={async () => { dialog.current?.close(); window.location.assign("/classroom"); }} />}
        {sessionError && <div className="landing-account-status">
          <p role="alert">{l("Could not reach sign-in. Try again.", "No se pudo conectar con el inicio de sesión. Inténtalo de nuevo.")}</p>
          <button type="button" onClick={() => { setSessionError(false); setAttempt(attempt + 1); }}>{l("Retry", "Reintentar")}</button>
        </div>}
        {session && !session.configured && <p className="landing-account-status" role="status">
          {l("Classroom sign-in is unavailable here. You can still use the worksheet checker as a guest.", "El inicio de sesión no está disponible. Puedes usar el verificador como invitado.")}
        </p>}
        {!session && !sessionError && <p className="landing-account-status" role="status">{l("Loading sign-in…", "Cargando el inicio de sesión…")}</p>}
        {error && <p className="landing-account-message learning-error" role="alert">{error}</p>}
        {message && <p className="landing-account-message" role="status">{message}</p>}
      </>}
    </dialog>
  </div>;
}
