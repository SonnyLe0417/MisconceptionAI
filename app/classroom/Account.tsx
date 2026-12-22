"use client";

import { useEffect, useState } from "react";
import { useLanguage } from "../locale";
import type { Profile } from "../../lib/profile";
import { classroomRequest, value, type Run } from "./client";

export type Session = { configured: boolean; registration: boolean; signedIn?: boolean; profile?: Profile | null; localEmailInbox?: string };

export function AccountForm({ session, busy, run, refresh, notice, initialMode = "signin" }: {
  session: Session; busy: boolean; run: Run; refresh: () => Promise<void>; notice: (message: string) => void;
  initialMode?: "signin" | "signup";
}) {
  const { l } = useLanguage();
  const [mode, setMode] = useState<"signin" | "signup" | "verify" | "recover" | "reset">(
    session.registration ? initialMode : "signin",
  );
  const [email, setEmail] = useState("");
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  function codeNotice(emailMessage: string) {
    notice(session.localEmailInbox ? l("Code requested.", "Código solicitado.") : emailMessage);
  }
  function submit(fields: FormData) {
    return run(async () => {
      if (mode === "recover") {
        await classroomRequest("recover", { email });
        setMode("reset");
        setSeconds(60);
        codeNotice(l("If the account exists, a recovery code will arrive by email.", "Si la cuenta existe, recibirás un código de recuperación por correo."));
      } else if (mode === "signup") {
        await classroomRequest("signup", { email, password: value(fields, "password") });
        setMode("verify");
        setSeconds(60);
        codeNotice(l("Check your email for a verification code.", "Busca el código de verificación en tu correo."));
      } else if (mode === "reset") {
        await classroomRequest("reset", { email, code: value(fields, "code"), password: value(fields, "password") });
        setMode("signin");
        notice(l("Password changed. Sign in with your new password.", "Contraseña cambiada. Inicia sesión con tu nueva contraseña."));
      } else {
        await classroomRequest(mode, {
          email,
          ...(mode === "verify" ? { code: value(fields, "code") } : { password: value(fields, "password") }),
        });
        await refresh();
      }
    });
  }
  const title = {
    signin: l("Sign in", "Iniciar sesión"),
    signup: l("Create an account", "Crear una cuenta"),
    verify: l("Verify your email", "Verifica tu correo"),
    recover: l("Recover your account", "Recupera tu cuenta"),
    reset: l("Set a new password", "Elige una nueva contraseña"),
  }[mode];
  return (
    <section className="card learning-panel">
      <h2>{title}</h2>
      {session.localEmailInbox && mode !== "signin" && <p className="learning-mail-note">
        {l("This preview sends codes to a local test inbox.", "Esta versión de prueba envía los códigos a un buzón local.")}{" "}
        <a href={session.localEmailInbox} target="_blank" rel="noreferrer">{l("Open the local email inbox", "Abrir el buzón local")}</a>
      </p>}
      <form key={mode} onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}>
        <fieldset disabled={busy} className="learning-fields">
          <label>{l("Email", "Correo electrónico")}<input name="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          {(mode === "verify" || mode === "reset") && (
            <label>{l("Email code", "Código de correo")}<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required /></label>
          )}
          {(mode === "signin" || mode === "signup" || mode === "reset") && (
            <label>{mode === "reset" ? l("New password", "Nueva contraseña") : l("Password", "Contraseña")}<input name="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={mode === "signin" ? 1 : 10} maxLength={72} /></label>
          )}
          <button className="primary">{busy ? l("Please wait…", "Espera un momento…") : title}</button>
        </fieldset>
      </form>
      <div className="actions mt-4">
        {mode !== "signin" && <button disabled={busy} onClick={() => setMode("signin")}>{l("Back to sign in", "Volver al inicio de sesión")}</button>}
        {mode === "signin" && <>
          {session.registration && <button onClick={() => setMode("signup")} disabled={busy}>{l("Create account", "Crear cuenta")}</button>}
          <button onClick={() => setMode("recover")} disabled={busy}>{l("Forgot password", "Olvidé mi contraseña")}</button>
          <button onClick={() => setMode("verify")} disabled={busy}>{l("Enter verification code", "Ingresar código de verificación")}</button>
        </>}
        {(mode === "verify" || mode === "reset") && (mode === "reset" || session.registration) &&
          <button disabled={busy || !email || seconds > 0} onClick={() => void run(async () => {
            await classroomRequest(mode === "verify" ? "resend" : "recover", { email });
            setSeconds(60);
            codeNotice(l("Check your email for a new code.", "Busca el nuevo código en tu correo."));
          })}>{seconds ? l(`Resend in ${seconds}s`, `Reenviar en ${seconds} s`) : l("Resend code", "Reenviar código")}</button>}
      </div>
    </section>
  );
}

export function Onboard({ busy, run, refresh }: { busy: boolean; run: Run; refresh: () => Promise<void> }) {
  return <section className="card learning-panel">
    <h2>Choose your account role</h2>
    <form onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      void run(async () => {
        await classroomRequest("onboard", { role: value(fields, "role"), name: value(fields, "name") });
        await refresh();
      });
    }}>
      <fieldset disabled={busy} className="learning-fields">
        <label>Display name<input name="name" required maxLength={80} autoComplete="nickname" /></label>
        <label>Account role<select name="role" required defaultValue=""><option value="" disabled>Choose a role</option><option value="teacher">Teacher</option><option value="student">Student</option></select></label>
        <button className="primary">Continue</button>
      </fieldset>
    </form>
  </section>;
}

export function AccountSettings({ profile, busy, run, refresh, notice }: {
  profile: Profile; busy: boolean; run: Run; refresh: () => Promise<void>; notice: (message: string) => void;
}) {
  const { l } = useLanguage();
  const [confirm, setConfirm] = useState(profile.deleting);
  const action = (name: string, fields: FormData, message: string) =>
    void run(async () => {
      await classroomRequest(name, Object.fromEntries(fields));
      notice(message);
      if (name !== "password") await refresh();
    });
  return <section className="card learning-panel">
    <h2>{l("Account settings", "Configuración de la cuenta")}</h2>
    {!profile.deleting && <>
      <form className="mt-4" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void run(async () => {
          await classroomRequest("password", Object.fromEntries(fields));
          form.reset();
          notice(l("Password changed.", "Contraseña cambiada."));
        });
      }}>
        <fieldset disabled={busy} className="learning-fields">
          <label>{l("Current password", "Contraseña actual")}<input type="password" name="password" required maxLength={72} autoComplete="current-password" /></label>
          <label>{l("New password", "Nueva contraseña")}<input type="password" name="nextPassword" required minLength={10} maxLength={72} autoComplete="new-password" /></label>
          <button>{l("Change password", "Cambiar contraseña")}</button>
        </fieldset>
      </form>
    </>}
    {!confirm ? <button className="mt-4" disabled={busy} onClick={() => setConfirm(true)}>{l("Delete account", "Eliminar cuenta")}</button> : (
      <form className="mt-4" onSubmit={(event) => { event.preventDefault(); action("delete", new FormData(event.currentTarget), l("Your account has been deleted.", "Se eliminó tu cuenta.")); }}>
        <fieldset disabled={busy} className="learning-fields">
          <legend>{profile.deleting ? l("Finish deleting your account", "Termina de eliminar tu cuenta") : l("Permanently delete your account", "Elimina tu cuenta de forma permanente")}</legend>
          <p>{profile.role === "teacher" ? l("This removes your classrooms, assignments, and classroom submissions. Students keep independent work.", "Se eliminan tus clases, tareas y entregas. Los estudiantes conservan su trabajo independiente.") : l("This removes your private worksheets, progress, and classroom submissions.", "Se eliminan tus hojas privadas, tu progreso y tus entregas de clase.")}</p>
          <label>{l("Current password for deletion", "Contraseña actual para eliminar la cuenta")}<input type="password" name="password" required maxLength={72} autoComplete="current-password" /></label>
          <label>{l("Type DELETE to confirm", "Escribe DELETE para confirmar")}<input name="confirmation" pattern="DELETE" maxLength={6} required /></label>
          <div className="actions"><button>{l("Confirm deletion", "Confirmar eliminación")}</button>{!profile.deleting && <button type="button" onClick={() => setConfirm(false)}>{l("Cancel", "Cancelar")}</button>}</div>
        </fieldset>
      </form>
    )}
  </section>;
}
