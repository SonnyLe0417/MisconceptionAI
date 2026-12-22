"use client";

import type { ReactNode } from "react";
import { useAccount } from "../AccountState";
import { useLanguage } from "../locale";
import "../classroom/classroom.css";
import "./library.css";

export function LibraryAccess({ children }: { children: (studentId: string) => ReactNode }) {
  const { l } = useLanguage();
  const { session, sessionError, refreshAccount } = useAccount();
  const student = session?.signedIn && session.profile?.role === "student" && !session.profile.deleting ? session.profile : null;
  if (student) return children(student.id);
  return <section className="card learning-panel">
    {sessionError ? <>
      <p role="alert">{l("Could not load your account.", "No se pudo cargar tu cuenta.")}</p>
      <button onClick={() => void refreshAccount().catch(() => {})}>{l("Retry", "Reintentar")}</button>
    </> : !session ? <p role="status">{l("Loading your account…", "Cargando tu cuenta…")}</p>
      : session.signedIn && !session.profile ? <a href="/classroom">{l("Finish account setup to use Library", "Termina de configurar tu cuenta para usar Biblioteca")}</a>
      : session.signedIn ? <p>{l("Library is available to active student accounts.", "Biblioteca está disponible para cuentas de estudiante activas.")}</p>
      : <a href="/">{l("Sign in as a student to use Library", "Inicia sesión como estudiante para usar Biblioteca")}</a>}
  </section>;
}
