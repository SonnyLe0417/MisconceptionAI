"use client";

import { createContext, useContext } from "react";
import { useLanguage } from "./locale";

export const DisplayPreferences = createContext({
  contrast: false, large: false,
  setSpanish: (_value: boolean) => {}, setContrast: (_value: boolean) => {}, setLarge: (_value: boolean) => {},
});

export function DisplaySettings() {
  const { l, es } = useLanguage();
  const { contrast, large, setSpanish, setContrast, setLarge } = useContext(DisplayPreferences);
  return <div className="profile-preferences">
    <fieldset>
      <legend>{l("Language", "Idioma")}</legend>
      <div className="profile-options">
        <button type="button" lang="en" aria-pressed={!es} onClick={() => setSpanish(false)}>English</button>
        <button type="button" lang="es" aria-pressed={es} onClick={() => setSpanish(true)}>Español</button>
      </div>
    </fieldset>
    <fieldset>
      <legend>{l("Text size", "Tamaño del texto")}</legend>
      <div className="profile-options">
        <button type="button" aria-pressed={!large} onClick={() => setLarge(false)}>{l("Normal text", "Texto normal")}</button>
        <button type="button" aria-pressed={large} onClick={() => setLarge(true)}>{l("Large text", "Texto grande")}</button>
      </div>
    </fieldset>
    <label className="profile-toggle"><input type="checkbox" checked={contrast} onChange={e => setContrast(e.target.checked)} />{l("High contrast", "Alto contraste")}</label>
  </div>;
}
