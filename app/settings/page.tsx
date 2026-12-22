"use client";

import { useRef, useState } from "react";
import { useAccount } from "../AccountState";
import { AccountSettings } from "../classroom/Account";
import { DisplaySettings } from "../DisplaySettings";
import { useLanguage } from "../locale";
import "../classroom/classroom.css";

export default function SettingsPage() {
  const { l } = useLanguage();
  const { session, refreshAccount } = useAccount();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  async function run(work: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true); setMessage(""); setError("");
    try { await work(); }
    catch (exception) { setError(exception instanceof Error ? exception.message : l("Could not update settings.", "No se pudo actualizar la configuración.")); }
    finally { pending.current = false; setBusy(false); }
  }
  return <div className="profile-page">
    <h1>{l("Settings", "Configuración")}</h1>
    <section className="card learning-panel">
      <h2>{l("Language and display", "Idioma y pantalla")}</h2>
      <DisplaySettings />
    </section>
    {session?.profile && <AccountSettings key={session.profile.id} profile={session.profile} busy={busy} run={run}
      refresh={async () => { await refreshAccount(); }} notice={setMessage} />}
    {error && <p role="alert" className="learning-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    <section className="card learning-panel">
      <h2>{l("Demo", "Demo")}</h2>
      <a className="profile-text-link" href="/?judge=1">{l("Judge Demo Mode", "Demo para jueces")}</a>
    </section>
  </div>;
}
