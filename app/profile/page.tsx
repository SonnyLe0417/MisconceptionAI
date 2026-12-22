"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { profileLength, profileLimits, profilePhotoLimit, type Profile } from "../../lib/profile";
import { useAccount } from "../AccountState";
import { classroomRequest } from "../classroom/client";
import { useLanguage } from "../locale";
import { ProfileAvatar } from "../ProfileAvatar";
import "../classroom/classroom.css";

type Fields = Record<keyof typeof profileLimits, string>;

function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1]);
    reader.onerror = () => reject(new Error("Could not read your photo."));
    reader.readAsDataURL(file);
  });
}

function ProfileEditor({ profile }: { profile: Profile }) {
  const { l } = useLanguage();
  const { refreshAccount } = useAccount();
  const [fields, setFields] = useState<Fields>({ name: profile.name, username: profile.username ?? "", bio: profile.bio ?? "", pronouns: profile.pronouns ?? "" });
  const [shareBio, setShareBio] = useState(Boolean(profile.shareBio));
  const [sharePronouns, setSharePronouns] = useState(Boolean(profile.sharePronouns));
  const [photo, setPhoto] = useState<File | null>();
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const fieldId = useId();
  useEffect(() => {
    const url = photo ? URL.createObjectURL(photo) : "";
    setPreview(url);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [photo]);

  const limitsExceeded = (Object.keys(profileLimits) as (keyof Fields)[]).some(key => profileLength(fields[key]) > profileLimits[key]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setMessage("");
    if (limitsExceeded) {
      setError(l("Shorten the highlighted fields before saving.", "Acorta los campos señalados antes de guardar."));
      return;
    }
    setBusy(true);
    try {
      const image = photo ? await readPhoto(photo) : photo;
      await classroomRequest("save-profile", { ...fields, shareBio, sharePronouns, photo: image });
      const { profile: updated } = await refreshAccount();
      if (updated) setFields({ name: updated.name, username: updated.username ?? "", bio: updated.bio ?? "", pronouns: updated.pronouns ?? "" });
      setPhoto(undefined);
      setMessage(l("Profile saved.", "Perfil guardado."));
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : l("Could not save your profile.", "No se pudo guardar el perfil."));
    } finally { setBusy(false); }
  }

  function field(name: keyof Fields, label: string) {
    const count = profileLength(fields[name]);
    const max = profileLimits[name];
    const props = { id: `${fieldId}-${name}`, value: fields[name], name,
      "aria-describedby": `${fieldId}-${name}-count`, "aria-invalid": count > max || undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setFields({ ...fields, [name]: e.target.value }) };
    return <div className="profile-field">
      <label htmlFor={props.id}>{label}</label>
      {name === "bio" ? <textarea {...props} rows={3} /> : <input {...props} required={name === "name"} autoComplete={name === "username" ? "username" : name === "name" ? "nickname" : "off"} />}
      <small id={`${props.id}-count`} className={count > max ? "profile-over-limit" : undefined}>
        {count} / {max} {l("characters", "caracteres")}{count > max && l(" · over the limit", " · supera el límite")}
      </small>
    </div>;
  }

  const photoLabel = l("Profile photo", "Foto de perfil");
  return <form className="card learning-panel profile-editor" onSubmit={save}>
    <fieldset className="learning-fields" disabled={busy}>
      <div className="profile-picture">
        {preview ? <span className="profile-avatar"><img src={preview} alt="" /></span> : <ProfileAvatar profile={{ ...profile, photo: photo === null ? null : profile.photo }} />}
        <div className="profile-picture-controls">
          <label>{photoLabel}<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby={`${fieldId}-photo-help`} onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            if (file.size > profilePhotoLimit) {
              setError(l("Choose a photo under 1 MB.", "Elige una foto de menos de 1 MB."));
              return;
            }
            setError(""); setMessage(""); setPhoto(file);
          }} /></label>
          <small id={`${fieldId}-photo-help`}>{l("PNG, JPEG, or WebP. Maximum 1 MB. People in your active classrooms can see your photo.", "PNG, JPEG o WebP. Máximo 1 MB. Las personas en tus clases activas pueden ver tu foto.")}</small>
          {(photo || (photo !== null && profile.photo)) && <button type="button" onClick={() => { setPhoto(null); setMessage(""); }}>{l("Remove photo", "Quitar foto")}</button>}
        </div>
      </div>
      {field("name", l("Display name", "Nombre visible"))}
      {field("username", l("Username", "Nombre de usuario"))}
      <small>{l("Use letters, numbers, or underscores. The @ is shown automatically.", "Usa letras, números o guiones bajos. El símbolo @ se muestra automáticamente.")}</small>
      {field("bio", l("Bio (optional)", "Biografía (opcional)"))}
      <label className="profile-toggle"><input type="checkbox" checked={shareBio} onChange={e => setShareBio(e.target.checked)} />{l("Share bio with my classrooms", "Compartir biografía con mis clases")}</label>
      {field("pronouns", l("Pronouns (optional)", "Pronombres (opcional)"))}
      <label className="profile-toggle"><input type="checkbox" checked={sharePronouns} onChange={e => setSharePronouns(e.target.checked)} />{l("Share pronouns with my classrooms", "Compartir pronombres con mis clases")}</label>
      <button className="primary" type="submit">{busy ? l("Saving…", "Guardando…") : l("Save profile", "Guardar perfil")}</button>
    </fieldset>
    {error && <p className="learning-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </form>;
}

export default function ProfilePage() {
  const { l } = useLanguage();
  const { session, sessionError, refreshAccount } = useAccount();
  const profile = session?.profile;
  return <div className="profile-page">
    <h1>{l("Profile", "Perfil")}</h1>
    {profile && !profile.deleting ? <ProfileEditor key={profile.id} profile={profile} /> : <section className="card learning-panel">
      {sessionError ? <>
        <p role="alert">{l("Could not load your profile.", "No se pudo cargar tu perfil.")}</p>
        <button onClick={() => void refreshAccount().catch(() => {})}>{l("Retry", "Reintentar")}</button>
      </> : profile?.deleting ? <a href="/settings">{l("Finish managing your account in Settings", "Termina de gestionar tu cuenta en Configuración")}</a>
        : session?.signedIn ? <a href="/classroom">{l("Finish account setup in Classroom", "Termina la configuración de tu cuenta en Clase")}</a>
        : <a href="/">{l("Sign in to edit your profile", "Inicia sesión para editar tu perfil")}</a>}
    </section>}
  </div>;
}
