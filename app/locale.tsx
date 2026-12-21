"use client";
import { createContext, useContext } from "react";
import { skills } from "../lib/taxonomy";
import { spanish } from "../lib/spanish";

export const Language = createContext(false);
const phrases = new Map(
  skills.flatMap((row, i) => row.map((s, j) => [s, spanish[i][j]] as const)),
);
export function useLanguage() {
  const es = useContext(Language);
  const tr = (s: string) =>
    es ? (phrases.get(s.replace(/^Take another look\. /, "")) ?? s) : s;
  return { es, tr, l: (en: string, other: string) => (es ? other : en) };
}

export function localMath(s: string, es: boolean) {
  return es
    ? s
        .replace("Area of a ", "Área de un ")
        .replace(" rectangle", " rectángulo")
        .replace(" of ", " de ")
        .replace("square units", "unidades cuadradas")
        .replace("{opp}", "{op}")
        .replace("{hyp}", "{hip}")
        .replace("{adj}", "{ady}")
        .replace("{or}", "{o}")
        .replace("mean", "media")
        .replace("median", "mediana")
        .replace("range", "rango")
        .replace(" remainder ", " de residuo ")
        .replace(" with ", " con ")
        .replace(" off", " de descuento")
    : s;
}
