"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ImagePlus } from "lucide-react";
import { prepareLibraryCover } from "../../../lib/image";
import { libraryEntry, type LibraryEntry } from "../../../lib/library";
import { useAccount } from "../../AccountState";
import { ClassroomError, classroomRequest } from "../../classroom/client";
import { useLanguage } from "../../locale";
import { LibraryAccess } from "../LibraryAccess";
import { LibraryCover } from "../LibraryCover";

function WorksheetDetails({ id }: { id: string }) {
  const { l, es } = useLanguage();
  const { clearAccount } = useAccount();
  const [item, setItem] = useState<LibraryEntry>();
  const [failure, setFailure] = useState<"missing" | "retry">();
  const [reload, setReload] = useState(0);
  const [revision, setRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [coverError, setCoverError] = useState("");
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    setFailure(undefined);
    void classroomRequest("library-item", { id }).then(data => {
      if (active) setItem(libraryEntry.parse(data));
    }).catch(error => {
      if (!active) return;
      if (error instanceof ClassroomError && error.status === 401) clearAccount();
      else setFailure(error instanceof ClassroomError && (error.status === 404 || error.status === 400) ? "missing" : "retry");
    });
    return () => { active = false; };
  }, [id, reload, clearAccount]);

  async function upload(source: File) {
    if (saving) return;
    setSaving(true);
    setCoverError("");
    try {
      await classroomRequest("library-cover-set", { id, cover: await prepareLibraryCover(source) });
      setItem(previous => previous && { ...previous, has_cover: true });
      setRevision(previous => previous + 1);
    } catch (error) {
      if (error instanceof ClassroomError && error.status === 401) clearAccount();
      else setCoverError(l("Could not save the cover. Choose a JPEG, PNG or WebP under 10 MB.", "No se pudo guardar la portada. Elige un archivo JPEG, PNG o WebP de menos de 10 MB."));
    } finally {
      setSaving(false);
    }
  }

  if (failure) return <section className="card learning-panel">
    <p role="alert">{failure === "missing" ? l("This worksheet is unavailable.", "Esta hoja no está disponible.") : l("Could not load the worksheet.", "No se pudo cargar la hoja.")}</p>
    {failure === "retry" && <button onClick={() => setReload(value => value + 1)}>{l("Retry", "Reintentar")}</button>}
  </section>;
  if (!item) return <p role="status">{l("Loading worksheet…", "Cargando hoja…")}</p>;

  return <>
    <h1>{item.title}</h1>
    <time dateTime={item.updated_at}>{new Date(item.updated_at).toLocaleDateString(es ? "es" : "en", { dateStyle: "medium" })}</time>
    <div className="library-details">
      <section className="card learning-panel library-detail-photo" aria-label={l("Cover", "Portada")}>
        <LibraryCover key={revision} item={item} detail revision={revision} />
        <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event => {
          const source = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (source) void upload(source);
        }} />
        <button disabled={saving} onClick={() => file.current?.click()}><ImagePlus />
          {saving ? l("Saving cover…", "Guardando portada…") : item.has_cover ? l("Replace cover", "Cambiar portada") : l("Add cover", "Añadir portada")}
        </button>
        {coverError && <p role="alert">{coverError}</p>}
      </section>
      <section className="card learning-panel library-content">
        <h2>{l("Saved steps", "Pasos guardados")}</h2>
        {item.lines.length ? <ol>{item.lines.map((line, index) => <li key={index}>{line}</li>)}</ol>
          : <p>{l("No steps saved for this problem.", "Este problema aún no tiene pasos guardados.")}</p>}
        <Link href={"/classroom?work=" + encodeURIComponent(id)}>{l("Edit saved work", "Editar trabajo guardado")}</Link>
      </section>
    </div>
  </>;
}

export default function SavedWorksheet({ id }: { id: string }) {
  const { l } = useLanguage();
  return <div className="learning library">
    <Link className="library-back" href="/library"><ArrowLeft />{l("Library", "Biblioteca")}</Link>
    <LibraryAccess>{studentId => <WorksheetDetails key={`${studentId}-${id}`} id={id} />}</LibraryAccess>
  </div>;
}
