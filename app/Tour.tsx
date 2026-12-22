"use client";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { X, ShieldCheck } from "lucide-react";
import { useLanguage } from "./locale";
import { MathLine } from "./MathRenderer";
import { samples, skills } from "../lib/taxonomy";
export function Tour({
  step,
  children,
  done = false,
}: {
  step: number;
  children?: ReactNode;
  done?: boolean;
}) {
  const { l } = useLanguage(),
    path = usePathname();
  const titles = [
    l("Scan sample work", "Escanea una muestra"),
    l("Inspect the first misstep", "Revisa el primer error"),
    l("Plan a class warm-up", "Prepara una actividad"),
  ];
  const notes = [
    l(
      "The sample is ready. Compare the handwriting with the editable lines.",
      "Compara la muestra con la transcripción editable.",
    ),
    l(
      "Only the first error is flagged. Explore the hints and the diagnosis below.",
      "Solo se marca el primer error. Explora el diagnóstico y las pistas.",
    ),
    done
      ? l(
          "Walkthrough complete. Try projecting the discussion questions.",
          "Recorrido completo. Proyecta las preguntas para debatir.",
        )
      : l(
          "Generate a five-minute activity from the top two patterns in this sample class.",
          "Genera una actividad de cinco minutos basada en los dos errores más frecuentes.",
        ),
  ];
  return (
    <section
      className="tour"
      aria-label={l("Judge walkthrough", "Recorrido para jueces")}
    >
      <div>
        <small>
          {l("Judge demo", "Demo para jueces")} · {step}/3
        </small>
        <div className="stepsBar" aria-hidden="true">
          {titles.map((t, i) => (
            <span key={t} className={i < step ? "filled" : ""} />
          ))}
        </div>
        <h2>{titles[step - 1]}</h2>
        <p>{notes[step - 1]}</p>
      </div>
      <div className="tourActions">{children}</div>
      <a
        className="closeTour"
        href={path}
        aria-label={l("Exit walkthrough", "Salir del recorrido")}
      >
        <X size={18} />
      </a>
    </section>
  );
}
export type Extracted = { latex: string; confidence?: number };
export function Explain({
  match,
  sample,
  work,
  scan,
  skill,
  index,
  demo,
  taxonomyId,
  passed,
  uncertain,
}: {
  match?: {
    similarity: number;
    uncertain: boolean;
    source?: "operation" | "similarity";
  };
  sample: number;
  work: string[];
  scan: (Extracted | null)[];
  skill: number;
  index: number;
  demo: boolean;
  taxonomyId: string;
  passed: boolean;
  uncertain: boolean;
}) {
  const { l, tr } = useLanguage();
  return (
    <details className="explain">
      <summary>
        {l("How AI Diagnosed This", "Cómo se hizo el diagnóstico")}
      </summary>
      <p>
        {demo
          ? l(
              "Demo · Math check + trained classifier",
              "Demo · Verificación y clasificación entrenada",
            )
          : l("Model-assisted review", "Revisión con IA")}{" "}
        ·{" "}
        {index > 0
          ? l(
              "The first change that failed the check was between steps ",
              "El primer cambio que no pasó la revisión fue entre los pasos ",
            ) +
            index +
            l(" and ", " y ") +
            (index + 1)
          : l(
              "The opening statement failed the check.",
              "La primera línea no pasó la revisión.",
            )}
      </p>

      {match && (
        <div className="modelNote">
          <b>
            {match.uncertain
              ? l("No reliable category", "Sin categoría fiable")
              : l("Closest pattern · ", "Patrón más cercano · ") +
                tr(skills[skill][0])}
          </b>
          <p>
            {l(
              "The classifier checks mathematical patterns in adjacent lines and compares less explicit changes with synthetic examples.",
              "El clasificador revisa patrones matemáticos entre líneas y compara cambios menos claros con ejemplos sintéticos.",
            )}
          </p>
          <p>
            {match.source === "operation" ? (
              l(
                "Matched a mathematical operation.",
                "Coincidió con una operación matemática.",
              )
            ) : (
              <>
                {l("Top similarity", "Similitud máxima")} · {match.similarity}
                /100.{" "}
                {l(
                  "This score describes resemblance.",
                  "Este puntaje describe el parecido.",
                )}
              </>
            )}
          </p>
          <a href="/impact#evidence" target="_blank" rel="noreferrer">
            {l("See model tests ↗", "Ver las pruebas ↗")}
          </a>
        </div>
      )}
      <b>{l("Transcription checked", "Transcripción revisada")}</b>
      {work.map((latex, i) => (
        <div key={i} className="evidence">
          <code>{latex}</code>
          <small>
            {sample >= 0 && samples[sample][i + 2] === latex
              ? l(
                  "100% reference match · prepared sample",
                  "100 % de coincidencia · muestra preparada",
                )
              : scan[i] && scan[i].latex !== latex
                ? l("Edited after handwriting scan", "Editado después del escaneo")
                : scan[i]?.confidence != null
                  ? l("Handwriting estimate ", "Estimación de escritura ") + (100 * scan[i].confidence).toFixed(1) + "%"
                  : scan[i]
                    ? l("Handwriting scan · no estimate provided", "Escaneo de escritura · sin estimación")
                    : l("Entered manually", "Introducido manualmente")}
          </small>
        </div>
      ))}
      <p>
        {l("Taxonomy ID", "Código de clasificación")}{" "}
        <code>
          {uncertain ? l("Unclassified", "Sin clasificar") : taxonomyId}
        </code>
      </p>
      {passed && (
        <b className="safety">
          <ShieldCheck />
          {l(
            "Passed: 0 final answers leaked",
            "Control superado: ninguna respuesta final revelada",
          )}
        </b>
      )}
      <small>
        {l(
          "Checked the question and three hints against approved guidance for this skill.",
          "Se verificaron la pregunta y las tres pistas con las guías aprobadas.",
        )}
      </small>
    </details>
  );
}
