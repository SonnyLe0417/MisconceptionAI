"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "./classroom/Account";
import { classroomRequest } from "./classroom/client";

const Account = createContext<{
  session?: Session;
  sessionError: boolean;
  refreshAccount: () => Promise<Session>;
  clearAccount: () => void;
} | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>();
  const [sessionError, setSessionError] = useState(false);
  const request = useRef(0);
  const refreshAccount = useCallback(async () => {
    const current = ++request.current;
    setSessionError(false);
    try {
      const next = await classroomRequest<Session>();
      if (current === request.current) setSession(next);
      return next;
    } catch (error) {
      if (current === request.current) {
        setSession(undefined);
        setSessionError(true);
      }
      throw error;
    }
  }, []);
  const clearAccount = useCallback(() => {
    request.current++;
    setSessionError(false);
    setSession(previous => previous && { ...previous, signedIn: false, profile: null });
  }, []);
  useEffect(() => {
    // The public competition walkthrough never needs real account state.
    if (new URLSearchParams(location.search).get("judge") === "1") return;
    const load = () => { void refreshAccount().catch(() => {}); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) load(); };
    load();
    window.addEventListener("pageshow", restore);
    return () => {
      request.current++;
      window.removeEventListener("pageshow", restore);
    };
  }, [refreshAccount]);
  return <Account.Provider value={{ session, sessionError, refreshAccount, clearAccount }}>{children}</Account.Provider>;
}

export function useAccount() {
  const account = useContext(Account);
  if (!account) throw new Error("Missing AccountProvider");
  return account;
}
