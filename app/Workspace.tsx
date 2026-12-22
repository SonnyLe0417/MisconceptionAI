"use client";
import { previewMath } from "../lib/expression";
import { useLanguage } from "./locale";
import { tourEvent } from "../lib/tourEvent";
import { Tour, Explain, type Extracted } from "./Tour";
import { useState, useRef, useEffect, useMemo } from "react";
import {
  Upload,
  Camera,
  ArrowRight,
  LockKeyhole,
  Lightbulb,
  Plus,
  Check,
  ChevronRight,
  RotateCw,
  ScanLine,
  ListChecks,
  X,
  FlaskConical,
} from "lucide-react";
import { samples, skills } from "../lib/taxonomy";
import { prepare, prepareLibraryCover } from "../lib/image";
import { MathLine, useApi } from "./shared";
import { Whiteboard } from "./Whiteboard";
import { Paper } from "./art";
import { classroomRequest } from "./classroom/client";
import { useAccount } from "./AccountState";
import { WorksheetPhoto } from "./WorksheetPhoto";
import { WorksheetEvidence, WorksheetPractice, worksheetRequest } from "./WorksheetTutor";
import { correctionResult, followUpResult, type Problem } from "../lib/worksheet";
import { checkWorksheetProblem } from "../lib/worksheet-check";
import { initialWorksheetMastery, verifyWorksheetAnswer, worksheetExercise } from "../lib/worksheet-practice";
import { update } from "../lib/bkt";
import type { z } from "zod";
import "./worksheet.css";
function StudentMath({ value }: { value: string }) {
  const preview = previewMath(value);
  return preview ? <MathLine s={preview} /> : <span>{value}</span>;
}

export default function Workspace() {
  const { es, l, tr } = useLanguage();
  const { session } = useAccount();
  const { demo, judge, run, cancel, busy: checking, notice, warn, accounts } = useApi(),
    file = useRef<HTMLInputElement>(null),
    camera = useRef<HTMLInputElement>(null),
    video = useRef<HTMLVideoElement>(null),
    media = useRef<MediaStream | null>(null),
    captureGeneration = useRef(0),
    revision = useRef(0);
  const [drawing, draw] = useState(false),
    [image, pic] = useState(""),
    [sample, pick] = useState(-1),
    [work, setWork] = useState<string[]>([]),
    [drag, hover] = useState(false),
    [result, show] = useState<{
      match?: {
        similarity: number;
        uncertain: boolean;
        source?: "operation" | "similarity";
      };
      uncertain: boolean;
      taxonomyId: string;
      passed: boolean;
      id: string;
      index: number;
      skill: number;
      question: string;
      hints: string[];
    }>(),
    [level, hint] = useState(0),
    [fixed, success] = useState<boolean>(),
    [fix, type] = useState(""),
    [live, stream] = useState(false);
  const [scan, extracted] = useState<(Extracted | null)[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [worksheetPhoto, setWorksheetPhoto] = useState<number>();
  const [savingCopy, setSavingCopy] = useState(false);
  const [practice, setPractice] = useState<z.infer<typeof correctionResult>["followUp"]>();
  const [attempt, setAttempt] = useState<z.infer<typeof followUpResult>>();
  const [practiceBusy, setPracticeBusy] = useState(false);
  const practiceRequest = useRef<AbortController | null>(null);
  const guestExercises = useRef(new Map<string, { exercise: NonNullable<ReturnType<typeof worksheetExercise>>; recorded: boolean }>());
  const guestMastery = useRef(new Map<number, number>());
  const copyPending = useRef(false);
  const busy = preparing || checking;
  const worksheet = useMemo<Problem>(() => ({
    label: "", kind: "single", lines: work.map(math => ({ math, unreadable: false })),
  }), [work]);
  const finding = useMemo(() => result && result.index >= 0 && !judge ? checkWorksheetProblem(worksheet) : undefined, [result, judge, worksheet]);
  const mistake = finding?.status === "mistake" ? finding : undefined;
  const inferredSkill = mistake?.diagnosis.certainty === "supported" && !result?.uncertain && result?.skill === mistake.diagnosis.skill
    ? mistake.diagnosis.skill : undefined;
  const persistentPractice = session?.profile?.role === "student" && !session.profile.deleting;
  const practiceKey = mistake && JSON.stringify(work.slice(0, mistake.index + 1).map(line => previewMath(line) ?? line.trim()));

  useEffect(() => () => practiceRequest.current?.abort(), []);

  function invalidateReview() {
    const version = ++revision.current;
    cancel();
    setPreparing(false);
    setConfirmed(false);
    show(undefined);
    hint(0);
    type("");
    success(undefined);
    practiceRequest.current?.abort();
    practiceRequest.current = null;
    setPracticeBusy(false);
    setAttempt(undefined);
    setPractice(undefined);
    return version;
  }

  async function runPractice<T>(schema: z.ZodType<T>, data: object, accept: (value: T) => void) {
    if (practiceRequest.current) return;
    const controller = new AbortController();
    practiceRequest.current = controller;
    setPracticeBusy(true);
    warn("");
    try {
      const response = await worksheetRequest(schema, { ...data, problem: worksheet }, controller.signal);
      if (!controller.signal.aborted) accept(response);
    } catch (error) {
      if (!controller.signal.aborted) warn(error instanceof Error ? error.message : l("Try again.", "Inténtalo de nuevo."));
    } finally {
      if (!controller.signal.aborted) {
        practiceRequest.current = null;
        setPracticeBusy(false);
      }
    }
  }

  function startPractice() {
    if (!mistake || inferredSkill === undefined || !practiceKey) return;
    if (persistentPractice) {
      void runPractice(correctionResult, { action: "correct", fix }, response => setPractice(response.followUp));
      return;
    }
    let guest = guestExercises.current.get(practiceKey);
    if (!guest) {
      const exercise = worksheetExercise(mistake, guestMastery.current.get(inferredSkill) ?? initialWorksheetMastery, Math.floor(Math.random() * 20));
      if (!exercise) return;
      guest = { exercise, recorded: false };
      guestExercises.current.set(practiceKey, guest);
    }
    setPractice(guest.exercise);
  }

  function checkPractice(answer: string) {
    if (inferredSkill === undefined || !practiceKey) return;
    if (persistentPractice) {
      void runPractice(followUpResult, { action: "follow-up", answer }, setAttempt);
      return;
    }
    const guest = guestExercises.current.get(practiceKey);
    if (!guest) return;
    const status = verifyWorksheetAnswer(answer.trim(), guest.exercise.answer);
    if (status !== "review" && !guest.recorded) {
      guestMastery.current.set(inferredSkill, update(guestMastery.current.get(inferredSkill) ?? initialWorksheetMastery, status === "correct"));
      guest.recorded = true;
    }
    setAttempt({ status });
  }

  function editSteps(lines: string[]) {
    invalidateReview();
    setWork(lines);
  }

  function checkSteps() {
    if (busy || !work.length || work.some(line => !line.trim())) return;
    if (image) setConfirmed(true);
    run("diagnose", { work: [...work] }, r => {
      if (judge) tourEvent(r.index < 0 || r.uncertain ? -1 : r.skill);
      show(r);
    });
  }

  async function savePrivateCopy() {
    if (copyPending.current || judge || busy || (image && !confirmed)) return;
    const version = revision.current;
    const lines = work.map((line, i) => fixed && i === result?.index ? fix : line).map((line) => line.trim()).filter(Boolean);
    copyPending.current = true;
    setSavingCopy(true);
    warn("");
    try {
      const account = await classroomRequest<{ profile?: { role: string } }>();
      if (revision.current !== version) return;
      if (account.profile?.role !== "student") {
        warn(l("Use Classroom to sign in as a student, then save a private copy here.", "Inicia sesión como estudiante en Clase y luego guarda una copia privada aquí."));
        return;
      }
      const cover = image ? await prepareLibraryCover(image) : undefined;
      if (revision.current !== version) return;
      await classroomRequest("independent", { title: l("Independent worksheet", "Hoja independiente"), lines, cover });
      if (revision.current === version) location.assign("/library");
    } catch (error) {
      if (revision.current === version) warn(error instanceof Error ? error.message : "Could not save your private worksheet.");
    } finally {
      copyPending.current = false;
      setSavingCopy(false);
    }
  }
  useEffect(() => {
    if (judge) {
      tourEvent(-1);
      pick(0);
      setWork(samples[0].slice(2));
    }
  }, [judge]);
  useEffect(() => {
    function release() {
      captureGeneration.current++;
      media.current?.getTracks().forEach((track) => track.stop());
      media.current = null;
    }
    window.addEventListener("pagehide", release);
    return () => {
      window.removeEventListener("pagehide", release);
      release();
    };
  }, []);
  async function load(source?: File | string, rotate = false, whiteboard = false) {
    if (!source) return;
    stop();
    const version = invalidateReview();
    setPreparing(true);
    try {
      const f = typeof source === "string"
        ? new File([await (await fetch(source)).blob()], "worksheet.jpg", { type: "image/jpeg" })
        : source;
      const grouped = !whiteboard && !judge && !!session?.signedIn && !!session.profile && !session.profile.deleting;
      const url = await prepare(f, rotate, grouped ? 2400 : 1500);
      if (version !== revision.current) return;
      pic(url);
      setWorksheetPhoto(grouped ? version : undefined);
      pick(-1);
      extracted([]);
      setWork(["", ""]);
      if (!demo && !grouped)
        run("scan", { image: url }, (r) => {
          extracted(r.lines);
          setWork(
            r.lines.length
              ? r.lines.map((l: { latex: string }) => l.latex)
              : ["", ""],
          );
        });
    } catch {
      if (version === revision.current) warn("Choose a JPG, PNG or WebP up to 10 MB.");
    } finally {
      if (version === revision.current) setPreparing(false);
    }
  }
  async function capture() {
    if (matchMedia("(pointer:coarse)").matches || !navigator.mediaDevices)
      return camera.current?.click();
    stop();
    const generation = captureGeneration.current;
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: true });
      if (generation !== captureGeneration.current || !video.current) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }
      media.current = next;
      video.current.srcObject = next;
      stream(true);
    } catch {
      if (generation === captureGeneration.current)
        warn("Camera unavailable. Allow camera access or upload a photo.");
    }
  }
  function stop() {
    captureGeneration.current++;
    media.current?.getTracks().forEach((track) => track.stop());
    media.current = null;
    if (video.current) video.current.srcObject = null;
    stream(false);
  }
  const idx = result?.index ?? -2;
  function resume() {
    editSteps(fixed ? work.map((line, i) => (i === idx ? fix : line)) : work);
    requestAnimationFrame(() => {
      const inputs = document.querySelectorAll<HTMLInputElement>(".line input");
      inputs[
        Math.min(inputs.length - 1, Math.max(0, idx + (fixed ? 1 : 0)))
      ]?.focus();
    });
  }
  function pasteSteps(
    event: React.ClipboardEvent<HTMLInputElement>,
    i: number,
  ) {
    const text = event.clipboardData.getData("text");
    if (!/[\r\n]/.test(text)) return;
    event.preventDefault();
    const lines = text
      .split(/\r\n?|\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) return;
    let end = i + 1;
    while (end < work.length && end < i + lines.length && !work[end].trim())
      end++;
    const updated = [...work.slice(0, i), ...lines, ...work.slice(end)];
    if (updated.length > 20 || lines.some((s) => s.length > 200)) {
      warn(
        l(
          "Paste up to 20 lines, with at most 200 characters per line.",
          "Pega hasta 20 líneas de 200 caracteres como máximo.",
        ),
      );
      return;
    }
    editSteps(updated);
    if (scan.length) extracted([...scan.slice(0, i), ...lines.map(() => null), ...scan.slice(end)]);
  }
  return (
    <>
      {judge && (
        <Tour step={result ? 2 : 1}>
          {result ? (
            <a className="primary" href="/teacher?judge=1">
              {l("Open class report", "Abrir informe de clase")} <ArrowRight />
            </a>
          ) : (
            <button
              className="primary"
              disabled={busy || !work.length || work.some((v) => !v.trim())}
              onClick={checkSteps}
            >
              {l("Check sample", "Revisar muestra")} <ArrowRight />
            </button>
          )}
        </Tour>
      )}
      <input
        hidden
        type="file"
        accept="image/jpeg,image/webp,image/png"
        ref={file}
        onChange={(e) => {
          const image = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void load(image);
        }}
      />
      <input
        hidden
        type="file"
        accept="image/*"
        capture="environment"
        ref={camera}
        onChange={(e) => {
          const image = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void load(image);
        }}
      />
      <div hidden={!live}>
        <video muted autoPlay playsInline ref={video} />
        <button
          onClick={() => {
            const v = video.current!,
              c = document.createElement("canvas");
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            c.getContext("2d")!.drawImage(v, 0, 0);
            stop();
            const generation = captureGeneration.current;
            c.toBlob((blob) => {
              if (blob && generation === captureGeneration.current)
                void load(new File([blob], "photo.jpg", { type: blob.type }));
            }, "image/jpeg");
          }}
        >
          {l("Take photo", "Tomar foto")}
        </button>
        <button onClick={stop}>{l("Cancel", "Cancelar")}</button>
      </div>
      {worksheetPhoto !== undefined && image ? (
        <WorksheetPhoto key={worksheetPhoto} image={image} replace={() => file.current?.click()}
          retake={() => void capture()} student={session?.profile?.role === "student"} />
      ) : !work.length ? (
        <>
          <div className="welcome">
            <div>
              <small className="eyebrow">
                {l("Math workspace", "Espacio de matemáticas")}
              </small>
              <h1>
                {l("Find the first misstep.", "Encuentra el primer error.")}
              </h1>
              <p>
                {l(
                  "Bring your math work. Get a question that helps you fix it yourself.",
                  "Trae tus cálculos. Recibe una pregunta que te ayude a corregirlos.",
                )}
              </p>
            </div>
            <div className="quickstart">
              <a className="primary" href="/?judge=1">
                {l("Take the 60-second tour", "Recorrido de 60 segundos")}{" "}
                <ArrowRight />
              </a>
              <a href="/compare">
                {l(
                  "Same answer, different mistakes →",
                  "Misma respuesta, errores distintos →",
                )}
              </a>
              <a href="/impact#evidence">{l("Test the AI", "Evaluar la IA")}</a>
            </div>
          </div>
          <div className="start">
            <section
              className={"drop " + (drag ? "drag" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                hover(true);
              }}
              onDragLeave={() => hover(false)}
              onDrop={(e) => {
                e.preventDefault();
                hover(false);
                load(e.dataTransfer.files[0]);
              }}
            >
              <div className="tabs">
                <button
                  aria-pressed={!drawing}
                  onClick={() => {
                    stop();
                    draw(false);
                  }}
                >
                  {l("Image upload", "Subir imagen")}
                </button>
                <button
                  aria-pressed={drawing}
                  onClick={() => {
                    stop();
                    draw(true);
                  }}
                >
                  {l("Draw / Whiteboard", "Pizarra")}
                </button>
                <button
                  onClick={() => {
                    stop();
                    editSteps(["", ""]);
                    pick(-1);
                  }}
                >
                  {l("Type steps", "Escribir")}
                </button>
              </div>
              {drawing ? (
                <Whiteboard scan={source => load(source, false, true)} />
              ) : (
                <>
                  <Paper />
                  <h2>
                    {l("Drop your work here", "Arrastra tu trabajo aquí")}
                  </h2>
                  <p>
                    {l(
                      "JPG, PNG or WebP \u00b7 Up to 10 MB",
                      "JPG, PNG o WebP · Hasta 10 MB",
                    )}
                  </p>
                  <div className="actions">
                    <button
                      className="primary"
                      onClick={() => file.current?.click()}
                    >
                      <Upload />
                      {l("Upload image", "Subir imagen")}
                    </button>
                    <button onClick={capture}>
                      <Camera />
                      {l("Use camera", "Usar cámara")}
                    </button>
                  </div>
                  <small>
                    <LockKeyhole />
                    {l(
                      "Images saved to Library become private covers",
                      "Las imágenes guardadas en Biblioteca son portadas privadas",
                    )}
                  </small>
                </>
              )}
            </section>
            <section className="card examples">
              <h2>{l("Try a sample", "Prueba un ejemplo")}</h2>
              <p>
                {l(
                  "Instant feedback. No upload needed.",
                  "Respuesta inmediata sin subir imágenes.",
                )}
              </p>
              {samples.map(([name, topic, first, ...rest], i) => (
                <button
                  className={"example tint" + i}
                  key={
                    es
                      ? [
                          "Distribución",
                          "Suma de fracciones",
                          "Signos negativos",
                        ][i]
                      : name
                  }
                  onClick={() => {
                    stop();
                    pick(i);
                    editSteps([first, ...rest]);
                  }}
                >
                  <span className="paper">{first}</span>
                  <span>
                    {es
                      ? [
                          "Distribución",
                          "Suma de fracciones",
                          "Signos negativos",
                        ][i]
                      : name}
                    <small>
                      {es ? ["Álgebra", "Fracciones", "Enteros"][i] : topic}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </section>
          </div>
          <section className="steps">
            <h2>{l("How it works", "Cómo funciona")}</h2>
            <div>
              {[ScanLine, ListChecks].map((I, i) => (
                <article className={"tint" + i} key={i}>
                  <i>
                    <I />
                  </i>
                  <div>
                    <b>
                      {
                        [
                          l("Scan your work", "Escanea tu trabajo"),
                          l(
                            "Find the first misstep",
                            "Encuentra el primer error",
                          ),
                        ][i]
                      }
                    </b>
                    <p>
                      {
                        [
                          l(
                            "Review each line before checking.",
                            "Revisa cada línea antes de continuar.",
                          ),
                          l(
                            "Use guided hints to fix it yourself.",
                            "Usa pistas para corregirlo.",
                          ),
                        ][i]
                      }
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </section>
          {!demo && (
            <small>
              {l(
                "Crop out names before uploading. Images are sent to the configured AI provider for transcription.",
                "Recorta los nombres antes de subir la imagen. El proveedor de IA recibe la imagen para transcribirla.",
              )}
            </small>
          )}{" "}
          {demo && !session?.profile && (
            <small className="mt-8">
              <FlaskConical />{" "}
              {l(
                "Demo mode · Samples are transcribed. For your own work, enter the lines manually.",
                "Modo demo · Transcribe las imágenes que subas.",
              )}
            </small>
          )}
        </>
      ) : (
        <>
          {!judge && (
            <button onClick={() => location.assign("/workspace")}>
              {l("\u2190 Start over", "← Reiniciar")}
            </button>
          )}
          {judge && !result && (
            <div
              className="switchSample"
              aria-label={l("Sample problem", "Ejemplo")}
            >
              {samples.map(([name, , ...lines], i) => (
                <button
                  disabled={busy}
                  key={name}
                  aria-pressed={sample === i}
                  onClick={() => {
                    stop();
                    pick(i);
                    editSteps(lines);
                  }}
                >
                  {es ? ["Distribución", "Fracciones", "Signos"][i] : name}
                </button>
              ))}
            </div>
          )}
          <h1 className="mt-5">
            {result
              ? l("Your step check", "Revisión de pasos")
              : l("Review your work", "Revisa tu trabajo")}
          </h1>
          <div className="split mt-6">
            <section className="card">
              <h2>
                {sample < 0 && !image
                  ? l("Notebook", "Cuaderno")
                  : l("Original work", "Trabajo original")}
              </h2>
              {image ? (
                <>
                  <img
                    className="my-5 max-h-96 mx-auto"
                    src={image}
                    alt={l("Submitted math", "Trabajo enviado")}
                  />
                  <div className="actions">
                    {!result && <button disabled={preparing} onClick={() => void load(image, true)}>
                      <RotateCw />{l("Rotate", "Girar")}
                    </button>}
                    <button onClick={() => file.current?.click()}>{l("Replace image", "Cambiar imagen")}</button>
                  </div>
                </>
              ) : (
                <div className={"tint" + sample}>
                  <div className="paper large">
                    {(samples[sample]?.slice(2) ?? work).map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                  </div>
                </div>
              )}
            </section>
            <section className="card">
              <h2>
                {result
                  ? l("Step analysis", "Análisis de pasos")
                  : l("Transcription", "Transcripción")}
              </h2>
              {!result && (
                <p>
                  {image ? l(
                    "Compare each line with your image. Check minus signs, numbers, and any missing steps.",
                    "Compara cada línea con tu imagen. Revisa los signos menos, los números y los pasos que falten.",
                  ) : l("Review your steps before checking.", "Revisa tus pasos antes de continuar.")}
                  {image && demo && l(" Type the lines from your image below.", " Escribe abajo las líneas de tu imagen.")}
                </p>
              )}
              {!result && !judge && (
                <small className="my-3">
                  {l(
                    "Paste several lines at once or press Enter for a new step.",
                    "Pega varias líneas o pulsa Intro para añadir un paso.",
                  )}{" "}
                  {demo &&
                    l(
                      "Use one variable throughout. Arithmetic steps can start with =.",
                      "Usa una sola variable. Los pasos aritméticos pueden empezar con =.",
                    )}
                </small>
              )}
              {work.map((s, i) => (
                <div
                  key={i}
                  className={
                    "line " +
                    (!result
                      ? ""
                      : idx === i
                        ? fixed
                          ? "good"
                          : "bad"
                        : idx < 0 || idx > i
                          ? "good"
                          : "dim")
                  }
                >
                  <b>{i + 1}</b>
                  <div className="min-w-0 flex-1">
                    {!result && (
                      <input
                        aria-label={l("Step ", "Paso ") + (i + 1)}
                        value={s}
                        disabled={busy}
                        onPaste={(event) => pasteSteps(event, i)}
                        onKeyDown={(event) => {
                          if (
                            event.key !== "Enter" ||
                            event.nativeEvent.isComposing
                          )
                            return;
                          event.preventDefault();
                          if (!work[i].trim()) return;
                          if (i === work.length - 1 && work.length < 20)
                            editSteps([...work, ""]);
                          requestAnimationFrame(() =>
                            document
                              .querySelectorAll<HTMLInputElement>(".line input")
                              [i + 1]?.focus(),
                          );
                        }}
                        maxLength={200}
                        placeholder={l("Step ", "Paso ") + (i + 1)}
                        onChange={(e) =>
                          editSteps(
                            work.map((l, j) => (i === j ? e.target.value : l)),
                          )
                        }
                      />
                    )}
                    <StudentMath value={fixed && idx === i ? fix : s} />
                  </div>
                  {!result && work.length > 1 ? (
                    <button
                      disabled={busy}
                      aria-label={l("Remove step ", "Eliminar paso ") + (i + 1)}
                      onClick={() => {
                        editSteps(work.filter((_, j) => j !== i));
                        extracted(scan.filter((_, j) => j !== i));
                      }}
                    >
                      <X />
                    </button>
                  ) : fixed && idx === i ? (
                    <strong>{l("Corrected", "Corregido")}</strong>
                  ) : result && (idx < 0 || idx > i) ? (
                    <Check />
                  ) : idx === i ? (
                    l("Check here", "Revisa aquí")
                  ) : (
                    ""
                  )}
                </div>
              ))}
              {!result && (
                <div className="actions">
                  <button
                    disabled={busy || work.length >= 20}
                    onClick={() => editSteps([...work, ""])}
                  >
                    <Plus />
                    {l("Add line", "Añadir línea")}
                  </button>
                  <button
                    className="primary transcription-check"
                    disabled={busy || work.some((l) => !l.trim())}
                    onClick={checkSteps}
                  >
                    {image ? l("Confirm transcription and check", "Confirmar transcripción y revisar") : l("Check steps", "Revisar pasos")} <ArrowRight />
                  </button>
                </div>
              )}
              {result && !judge && (
                <button disabled={busy} onClick={resume}>
                  {fixed
                    ? l(
                        "Continue with my correction",
                        "Continuar con mi corrección",
                      )
                    : l("Edit transcription", "Editar transcripción")}
                </button>
              )}
              {accounts && (!image || confirmed) && work.some((line) => line.trim()) && (
                <button disabled={busy || savingCopy} onClick={() => void savePrivateCopy()}>
                  {savingCopy ? l("Saving…", "Guardando…") : l("Save to Library", "Guardar en Biblioteca")}
                </button>
              )}
              {idx === -1 && (
                <p>
                  {l(
                    "No error detected. Can you explain each change?",
                    "No se detectaron errores. ¿Puedes explicar cada cambio?",
                  )}
                </p>
              )}
            </section>
          </div>
          {result && idx >= 0 && (
            <section className="card mt-5">
              {fixed ? (<>
                <div role="status" className="good rounded-xl p-4 mb-4">
                  <strong>
                    {l("You corrected step ", "Corregiste el paso ")}
                    {idx + 1}
                  </strong>
                  <div className="actions my-2 flex-wrap">
                    <StudentMath value={work[idx]} />
                    <ArrowRight />
                    <StudentMath value={fix} />
                  </div>
                  <p>
                    {l(
                      "What changed in your reasoning?",
                      "¿Qué cambió en tu razonamiento?",
                    )}{" "}
                    {idx + 1 < work.length &&
                      l(
                        "Later steps still need checking.",
                        "Aún quedan pasos por revisar.",
                      )}
                  </p>
                </div>
                {practice && <WorksheetPractice practice={practice} status={attempt?.status} disabled={busy || practiceBusy} check={checkPractice} />}
                {!practice && inferredSkill !== undefined && <button disabled={practiceBusy} onClick={startPractice}>
                  {l("Try a related problem", "Prueba un problema relacionado")}
                </button>}
              </>
              ) : (
                <>
                  <b className="text-amber-700">
                    {l("Step", "Paso")} {idx + 1}
                    {judge && ` · ${result.uncertain ? l("Cause uncertain", "Causa incierta") : tr(skills[result.skill][0])}`}
                  </b>
                  {mistake && <WorksheetEvidence evidence={mistake.evidence} />}
                  {!judge && <p>{inferredSkill === undefined ? l("Cause uncertain", "Causa incierta") :
                    `${l("Likely misconception", "Posible error conceptual")} · ${tr(skills[inferredSkill][0])}`}</p>}
                  {(judge ? result.uncertain : inferredSkill === undefined) && (
                    <p>
                      {l(
                        "I found a change in the math, but I’m unsure why it happened. Let’s check it together.",
                        "Detecté un cambio, pero no sé por qué ocurrió. Revisémoslo.",
                      )}
                    </p>
                  )}
                  <h2 className="my-4">{tr(!judge && inferredSkill === undefined ? skills[16][1] : result.question)}</h2>
                  {result.uncertain && (
                    <details className="mb-4">
                      <summary>
                        {l(
                          "Help narrow down the cause",
                          "Ayuda a identificar la causa",
                        )}
                      </summary>
                      <p>
                        {l(
                          "Which operation did you intend to perform? Write it on its own, then check what it changes in the previous line.",
                          "¿Qué operación querías hacer? Escríbela por separado y comprueba qué cambia en la línea anterior.",
                        )}
                      </p>
                      <p>
                        {l(
                          "Does the same rule work with simpler numbers? Try that before revising this step.",
                          "¿Funciona la misma regla con números más sencillos? Pruébala antes de corregir este paso.",
                        )}
                      </p>
                    </details>
                  )}
                  {(!judge && inferredSkill === undefined ? skills[16].slice(2) : result.hints).slice(0, level).map((h: string, i: number) => (
                    <p key={i}>
                      {
                        [
                          l("Concept", "Concepto"),
                          l("Structure", "Estructura"),
                          l("Focus", "Enfoque"),
                        ][i]
                      }{" "}
                      · {tr(h)}
                    </p>
                  ))}
                  {level < 3 && (
                    <button className="mb-4" onClick={() => hint(level + 1)}>
                      <Lightbulb />
                      {l("Hint", "Pista")} {level + 1} {l("of", "de")} 3
                    </button>
                  )}
                </>
              )}
              {!fixed && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    run(
                      "verify-step",
                      { work: work.slice(0, idx + 1), id: result.id, fix },
                      (r) => {
                        success(r.valid);
                        if (judge && r.valid && !result.uncertain)
                          tourEvent(result.skill, true);
                        if (!judge && r.valid) startPractice();
                      },
                    );
                  }}
                >
                  <input
                    required
                    maxLength={200}
                    aria-label={l("Fix Step ", "Corregir paso ") + (idx + 1)}
                    placeholder={l("Fix Step ", "Corregir paso ") + (idx + 1)}
                    value={fix}
                    disabled={busy}
                    onChange={(e) => {
                      cancel();
                      type(e.target.value);
                      success(undefined);
                    }}
                  />
                  <button disabled={busy} className="primary">
                    {l("Check fix", "Verificar")}
                  </button>
                </form>
              )}
              <Explain
                match={result.match && !judge && inferredSkill === undefined ? { ...result.match, uncertain: true } : result.match}
                index={idx}
                demo={demo}
                sample={sample}
                work={work}
                scan={scan}
                skill={result.skill}
                taxonomyId={result.taxonomyId}
                uncertain={judge ? result.uncertain : inferredSkill === undefined}
                passed={result.passed}
              />
              {fixed === false && (
                <p>
                  {l("Try again.", "Inténtalo de nuevo.")} {tr(judge ? result.hints[2] : inferredSkill === undefined ? skills[16][1] : result.question)}
                </p>
              )}
            </section>
          )}
        </>
      )}
      {preparing && <p role="status">{l("Preparing image…", "Preparando imagen…")}</p>}
      {notice}
    </>
  );
}
