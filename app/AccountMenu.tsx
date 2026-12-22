"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Settings as Gear, UserRound } from "lucide-react";
import { useAccount } from "./AccountState";
import { DisplaySettings } from "./DisplaySettings";
import { ProfileAvatar } from "./ProfileAvatar";
import { classroomRequest } from "./classroom/client";
import { useLanguage } from "./locale";

export function AccountMenu({ judge }: { judge: boolean }) {
  const { l } = useLanguage();
  const { session, clearAccount } = useAccount();
  const panel = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const menu = panel.current;
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await classroomRequest("signout");
      clearAccount();
      window.location.assign("/");
    } catch {
      setError(l("Could not sign out. Try again.", "No se pudo cerrar sesión. Inténtalo de nuevo."));
      setBusy(false);
    }
  }

  const profile = judge ? null : session?.profile;
  const accountMenu = !judge && session?.signedIn;
  return <details className="profile-menu" ref={panel} onKeyDown={event => {
    if (event.key === "Escape" && panel.current?.open) {
      panel.current.open = false;
      panel.current.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label={accountMenu ? l("Account menu", "Menú de cuenta") : l("Settings", "Configuración")}>
      {profile ? <ProfileAvatar profile={profile} /> : accountMenu ? <UserRound size={20} aria-hidden="true" /> : <Gear size={20} aria-hidden="true" />}
      <ChevronDown size={16} aria-hidden="true" />
    </summary>
    <div className="profile-menu-panel card">
      {!accountMenu ? <>
        <DisplaySettings />
        {!judge && <a href="/settings">{l("All settings", "Toda la configuración")}</a>}
      </> : <>
        {profile && <div className="profile-menu-name"><strong>{profile.name}</strong>{profile.username && <div>@{profile.username}</div>}</div>}
        <a href="/profile">{l("Profile", "Perfil")}</a>
        <a href="/settings">{l("Settings", "Configuración")}</a>
        <details className="profile-menu-preferences">
          <summary>{l("Display settings", "Ajustes de pantalla")}</summary>
          <DisplaySettings />
        </details>
        <button type="button" onClick={() => void signOut()} disabled={busy}>{l("Sign out", "Cerrar sesión")}</button>
        {error && <p role="alert">{error}</p>}
      </>}
    </div>
  </details>;
}
