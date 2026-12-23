"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, FileText, GraduationCap, X } from "lucide-react";
import { AccountForm } from "./classroom/Account";
import { useAccount } from "./AccountState";
import { useLanguage } from "./locale";
import "./classroom/classroom.css";
import "./landing.css";

export default function Landing() {
  const { l } = useLanguage();
  const { session, sessionError, refreshAccount } = useAccount();
  const [mode, setMode] = useState<"signin" | "signup" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);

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
        <h1 id="landing-title">{l("Find the first math misstep", "Encuentra el primer error de cálculo")}</h1>
        <p>{l(
          "Check your work line by line. Get a hint at the first mistake so you can fix it yourself.",
          "Revisa tu trabajo paso a paso. Recibe una pista en el primer error para que puedas corregirlo.",
        )}</p>
        <div className="landing-actions">
          <a className="primary" href="/workspace">
            {l("Try the worksheet checker", "Probar el verificador")} <ArrowRight aria-hidden="true" />
          </a>
          {session?.signedIn ? <a className="landing-secondary" href="/classroom">
            {l("Open Classroom", "Abrir clase")}
          </a> : session?.configured !== false &&
            <button type="button" className="landing-secondary" aria-haspopup="dialog" onClick={() => setMode("signin")}>
              {l("Sign in", "Iniciar sesión")}
            </button>
          }
        </div>
      </div>

      <figure className="landing-example">
        <figcaption><FileText aria-hidden="true" /> {l("Example worksheet", "Ejemplo de trabajo")}</figcaption>
        <div className="landing-sheet">
          <strong className="landing-sheet-title">{l("The distributive property", "La propiedad distributiva")}</strong>
          <ol className="landing-steps" role="list">
            <li>
              <span className="landing-step-number" aria-hidden="true">1</span>
              <span className="landing-equation">2(x + 3) = 14</span>
              <small>{l("Starting equation", "Ecuación inicial")}</small>
            </li>
            <li className="landing-misstep">
              <span className="landing-step-number" aria-hidden="true">2</span>
              <span className="landing-equation">2x + <mark>3</mark> = 14</span>
              <small>{l("First mistake", "Primer error")}</small>
            </li>
          </ol>
          <div className="landing-hint">
            <small>{l("Hint", "Pista")}</small>
            <div><strong>{l("Incomplete distribution", "Distribución incompleta")}</strong>
              <p>{l("The 2 was applied only to x. What is 2 times 3?", "El 2 solo se aplicó a x. ¿Cuánto es 2 por 3?")}</p>
            </div>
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
          <summary>{l("Do I need an account?", "¿Necesito una cuenta?")} <ChevronDown aria-hidden="true" /></summary>
          <p>{l("Use the worksheet checker as a guest. Sign in to join or manage classrooms or to save private work as a student.", "Usa el verificador como invitado. Inicia sesión para unirte a una clase, administrarla o guardar tu trabajo privado como estudiante.")}</p>
        </details>
        <details>
          <summary>{l("Who can see my classroom work?", "¿Quién puede ver mi trabajo de clase?")} <ChevronDown aria-hidden="true" /></summary>
          <p>{l("Teachers see the work you turn in to a classroom they own. Your drafts and independent work are private.", "Tus docentes ven el trabajo que entregas a su clase. Tus borradores y tu trabajo independiente son privados.")}</p>
        </details>
      </div>
    </section>

    <footer className="landing-footer">
      <strong>MisconceptionAI</strong>
      <div>
        {!session?.signedIn && session?.registration && <button type="button" className="landing-secondary" aria-haspopup="dialog" onClick={() => setMode("signup")}>
          {l("Create account", "Crear cuenta")}
        </button>}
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
          <h2>{l("Could not load sign-in", "No se pudo cargar el inicio de sesión")}</h2>
          <p role="alert">{l("Try again or use the worksheet checker as a guest.", "Inténtalo de nuevo o usa el verificador como invitado.")}</p>
          <div className="landing-account-actions">
            <button className="primary" type="button" onClick={() => void refreshAccount().catch(() => {})}>{l("Retry", "Reintentar")}</button>
            <a className="landing-secondary" href="/workspace">{l("Continue as a guest", "Continuar como invitado")}</a>
          </div>
        </div>}
        {session && !session.configured && <div className="landing-account-status">
          <h2 role="status">{l("Classroom sign-in is unavailable", "El inicio de sesión no está disponible")}</h2>
          <p>{l("You can still check your math as a guest.", "Puedes revisar tus cálculos como invitado.")}</p>
          <div className="landing-account-actions">
            <a className="primary" href="/workspace">{l("Continue as a guest", "Continuar como invitado")}</a>
          </div>
        </div>}
        {!session && !sessionError && <p className="landing-account-status" role="status">{l("Loading sign-in…", "Cargando el inicio de sesión…")}</p>}
        {error && <p className="landing-account-message learning-error" role="alert">{error}</p>}
        {message && <p className="landing-account-message" role="status">{message}</p>}
      </>}
    </dialog>
  </div>;
}
