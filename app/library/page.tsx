"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { libraryPage, type LibraryCursor, type LibraryPage } from "../../lib/library";
import { useAccount } from "../AccountState";
import { ClassroomError, classroomRequest } from "../classroom/client";
import { useLanguage } from "../locale";
import { LibraryAccess } from "./LibraryAccess";
import { LibraryCover } from "./LibraryCover";

function SavedProblems() {
  const { es, l } = useLanguage();
  const { clearAccount } = useAccount();
  const [entries, setEntries] = useState<LibraryPage["items"]>([]);
  const [next, setNext] = useState<LibraryCursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const generation = useRef(0);
  const pending = useRef(false);

  async function load(before: LibraryCursor | null = null) {
    if (pending.current) return;
    const current = ++generation.current;
    pending.current = true;
    setLoading(true);
    setError(false);
    try {
      const page = libraryPage.parse(await classroomRequest("library", { before }));
      if (current !== generation.current) return;
      setEntries(previous => before
        ? [...previous, ...page.items.filter(item => !previous.some(entry => entry.id === item.id))]
        : page.items);
      setNext(page.next);
    } catch (cause) {
      if (current !== generation.current) return;
      if (cause instanceof ClassroomError && cause.status === 401) clearAccount();
      else setError(true);
    } finally {
      if (current === generation.current) {
        pending.current = false;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    void load();
    return () => { generation.current++; pending.current = false; };
  }, []);

  return <>
    <p>{l("Your privately saved math problems.", "Tus problemas de matemáticas guardados en privado.")}</p>
    {loading && !entries.length && <p role="status">{l("Loading your problems…", "Cargando tus problemas…")}</p>}
    {error && <p className="learning-error" role="alert">{l("Could not load your saved problems.", "No se pudieron cargar tus problemas guardados.")}</p>}
    {!loading && !error && !entries.length && <section className="card learning-panel">
      <h2>{l("No saved problems yet", "Todavía no hay problemas guardados")}</h2>
      <p>{l("Choose Save to Library on a problem you want to revisit.", "Elige Guardar en Biblioteca en un problema que quieras volver a ver.")}</p>
      <a href="/workspace">{l("Open Workspace", "Abrir espacio de trabajo")}</a>
    </section>}
    <div className="library-list">
      {entries.map(item => <Link key={item.id} href={"/library/" + encodeURIComponent(item.id)} prefetch={false} className="card library-problem">
        <LibraryCover item={item} />
        <div className="library-card-info">
          <strong>{item.title}</strong>
          <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleDateString(es ? "es" : "en", { dateStyle: "medium" })}</time>
        </div>
      </Link>)}
    </div>
    {error && <button onClick={() => void load(next)}>{l("Retry", "Reintentar")}</button>}
    {!error && next && <button disabled={loading} onClick={() => void load(next)}>{loading ? l("Loading…", "Cargando…") : l("Load older problems", "Cargar problemas anteriores")}</button>}
  </>;
}

export default function Library() {
  const { l } = useLanguage();
  return <div className="learning library">
    <h1>{l("Library", "Biblioteca")}</h1>
    <LibraryAccess>{studentId => <SavedProblems key={studentId} />}</LibraryAccess>
  </div>;
}
