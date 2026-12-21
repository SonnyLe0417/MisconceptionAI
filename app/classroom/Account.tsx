"use client";

import { useEffect, useState } from "react";
import { classroomRequest, value, type Run } from "./client";

export type Profile = { id: string; name: string; role: "teacher" | "student"; deleting: boolean };
export type Session = { configured: boolean; registration: boolean; signedIn?: boolean; profile?: Profile | null };

export function AccountForm({ session, busy, run, refresh, notice }: {
  session: Session; busy: boolean; run: Run; refresh: () => Promise<void>; notice: (message: string) => void;
}) {
  const [mode, setMode] = useState<"signin" | "signup" | "verify" | "recover" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  function submit(fields: FormData) {
    return run(async () => {
      if (mode === "recover") {
        await classroomRequest("recover", { email });
        setMode("reset");
        setSeconds(60);
        notice("If the account exists, a recovery code will arrive by email.");
      } else if (mode === "signup") {
        await classroomRequest("signup", { email, password: value(fields, "password") });
        setMode("verify");
        setSeconds(60);
        notice("Check your email for a verification code.");
      } else if (mode === "reset") {
        await classroomRequest("reset", { email, code: value(fields, "code"), password: value(fields, "password") });
        setMode("signin");
        notice("Password changed. Sign in with your new password.");
      } else {
        await classroomRequest(mode, {
          email,
          ...(mode === "verify" ? { code: value(fields, "code") } : { password: value(fields, "password") }),
        });
        await refresh();
      }
    });
  }
  const title = { signin: "Sign in", signup: "Create an account", verify: "Verify your email", recover: "Recover your account", reset: "Set a new password" }[mode];
  return (
    <section className="card learning-panel">
      <h2>{title}</h2>
      <form key={mode} onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}>
        <fieldset disabled={busy} className="learning-fields">
          <label>Email<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          {(mode === "verify" || mode === "reset") && (
            <label>Email code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6,10}" required /></label>
          )}
          {(mode === "signin" || mode === "signup" || mode === "reset") && (
            <label>{mode === "reset" ? "New password" : "Password"}<input name="password" type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} required minLength={mode === "signin" ? 1 : 10} maxLength={72} /></label>
          )}
          <button className="primary">{busy ? "Please wait…" : title}</button>
        </fieldset>
      </form>
      <div className="actions mt-4">
        {mode !== "signin" && <button disabled={busy} onClick={() => setMode("signin")}>Back to sign in</button>}
        {mode === "signin" && <>
          {session.registration && <button onClick={() => setMode("signup")} disabled={busy}>Create account</button>}
          <button onClick={() => setMode("recover")} disabled={busy}>Forgot password</button>
          <button onClick={() => setMode("verify")} disabled={busy}>Enter verification code</button>
        </>}
        {(mode === "verify" || mode === "reset") && (mode === "reset" || session.registration) &&
          <button disabled={busy || !email || seconds > 0} onClick={() => void run(async () => {
            await classroomRequest(mode === "verify" ? "resend" : "recover", { email });
            setSeconds(60);
            notice("Check your email for a new code.");
          })}>{seconds ? `Resend in ${seconds}s` : "Resend code"}</button>}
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
  const [confirm, setConfirm] = useState(profile.deleting);
  const action = (name: string, fields: FormData, message: string) =>
    void run(async () => {
      await classroomRequest(name, Object.fromEntries(fields));
      notice(message);
      if (name !== "password") await refresh();
    });
  return <section className="card learning-panel">
    <h2>Account settings</h2>
    {!profile.deleting && <>
      <form onSubmit={(event) => { event.preventDefault(); action("rename", new FormData(event.currentTarget), "Display name updated."); }}>
        <fieldset disabled={busy} className="learning-fields">
          <label>Display name<input name="name" defaultValue={profile.name} required maxLength={80} /></label>
          <button>Save display name</button>
        </fieldset>
      </form>
      <form className="mt-4" onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const fields = new FormData(form);
        void run(async () => {
          await classroomRequest("password", Object.fromEntries(fields));
          form.reset();
          notice("Password changed.");
        });
      }}>
        <fieldset disabled={busy} className="learning-fields">
          <label>Current password<input type="password" name="password" required autoComplete="current-password" /></label>
          <label>New password<input type="password" name="nextPassword" required minLength={10} maxLength={72} autoComplete="new-password" /></label>
          <button>Change password</button>
        </fieldset>
      </form>
    </>}
    {!confirm ? <button className="mt-4" disabled={busy} onClick={() => setConfirm(true)}>Delete account</button> : (
      <form className="mt-4" onSubmit={(event) => { event.preventDefault(); action("delete", new FormData(event.currentTarget), "Your account has been deleted."); }}>
        <fieldset disabled={busy} className="learning-fields">
          <legend>{profile.deleting ? "Finish deleting your account" : "Permanently delete your account"}</legend>
          <p>{profile.role === "teacher" ? "This removes your classrooms, assignments, and classroom submissions. Students keep independent work." : "This removes your private worksheets, progress, and classroom submissions."}</p>
          <label>Current password for deletion<input type="password" name="password" required autoComplete="current-password" /></label>
          <label>Type DELETE to confirm<input name="confirmation" pattern="DELETE" required /></label>
          <div className="actions"><button>Confirm deletion</button>{!profile.deleting && <button type="button" onClick={() => setConfirm(false)}>Cancel</button>}</div>
        </fieldset>
      </form>
    )}
  </section>;
}
