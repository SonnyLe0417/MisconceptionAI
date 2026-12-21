"use client";
import { useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  ResponsiveContainer,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { localMath, useLanguage } from "../locale";
import { skills } from "../../lib/taxonomy";
import { Tour } from "../Tour";
import { Export, Warmup } from "./Tools";
import { useApi } from "../shared";
import type { analytics } from "../../lib/db";
export default function Teacher() {
  const { l, es, tr } = useLanguage();
  const { code, judge, run, busy, notice, ready } = useApi(),
    [data, set] = useState<Awaited<ReturnType<typeof analytics>>>(),
    [items, show] = useState<{ latex: string; question: string }[]>([]);
  useEffect(() => {
    if (ready) run("teacher/analytics", {}, set);
  }, [ready, code]);
  return (
    <>
      {judge && (
        <Tour step={3} done={items.length > 0}>
          {items.length ? (
            <a href="/impact">{l("Explore impact", "Ver impacto")}</a>
          ) : (
            <button
              disabled={busy}
              className="primary"
              onClick={() =>
                run("teacher/warmup", {}, (r) => {
                  show(r.items);
                  requestAnimationFrame(() =>
                    document.getElementById("warmup")?.scrollIntoView(),
                  );
                })
              }
            >
              {l("Create activity", "Crear actividad")}
            </button>
          )}
        </Tour>
      )}
      <div className="row">
        <h1>{l("Class insights", "Resumen de la clase")}</h1>
        {data && <Export data={data} code={code} />}
      </div>
      <a className="block mb-4" href="/review">
        {l(
          "Can you spot when the model needs a teacher? Try a blind review →",
          "¿Cuándo necesita ayuda el modelo? Prueba la revisión a ciegas →",
        )}
      </a>
      {judge && data?.sampleEvent && (
        <div className="modelNote">
          <b>
            {l(
              "Your walkthrough added one sample diagnosis",
              "El recorrido añadió un diagnóstico de muestra",
            )}{" "}
            · {tr(skills[data.sampleEvent.skill][0])}
          </b>
          <p>
            {data.sampleEvent.resolved
              ? l(
                  "The corrected step counts toward self-resolution.",
                  "La corrección cuenta como autocorrección.",
                )
              : l(
                  "The step is still marked for review.",
                  "El paso sigue pendiente de revisión.",
                )}{" "}
            {l(
              "This report combines it with synthetic class data. Nothing was saved to a real class.",
              "Se combina con datos simulados. No se guardó nada en una clase real.",
            )}
          </p>
        </div>
      )}
      {data?.temporary && !judge && (
        <small>
          {l(
            "Temporary demo data · resets when the server restarts",
            "Datos de muestra temporales",
          )}
        </small>
      )}
      {code === "DEMO" && !judge && (
        <small>
          {l(
            "Demo class · Includes synthetic submissions",
            "Clase demo · Incluye entregas simuladas",
          )}
        </small>
      )}
      <p>
        {code} ·{" "}
        {l(
          "Class submissions · Last 7 days",
          "Entregas de la clase · Últimos siete días",
        )}
      </p>
      {notice}
      {data && (
        <>
          {data.unclassified > 0 && (
            <p>
              {l("Unclassified diagnoses", "Diagnósticos sin clasificar")} ·{" "}
              {data.unclassified}
            </p>
          )}
          <div className="grid md:grid-cols-3 gap-4 my-6">
            {[
              "Weekly diagnoses",
              "Top misconception",
              "Self-resolution rate",
            ].map((k, i) => (
              <section key={k} className="card">
                <p>
                  {es
                    ? [
                        "Diagnósticos semanales",
                        "Error más frecuente",
                        "Tasa de autocorrección",
                      ][i]
                    : k}
                </p>
                <h2>
                  {
                    [
                      data.total,
                      tr(data.rank[0]?.name || "—"),
                      data.rate + "%",
                    ][i]
                  }
                </h2>
              </section>
            ))}
          </div>
          <div className="split">
            <section className="card">
              <h2>{l("Top class misconceptions", "Errores frecuentes")}</h2>
              <p>
                {l(
                  "Count and share of weekly submissions",
                  "Número y porcentaje de entregas semanales",
                )}
              </p>
              <ResponsiveContainer width="100%" height={290}>
                <BarChart
                  data={data.rank.slice(0, 5)}
                  layout="vertical"
                  margin={{ right: 75 }}
                >
                  <XAxis type="number" hide domain={[0, 100]} />
                  <YAxis
                    dataKey="name"
                    tickFormatter={tr}
                    type="category"
                    width={125}
                    tick={{ fontSize: 12 }}
                  />
                  <Bar
                    dataKey="pct"
                    fill="#4775f6"
                    radius={5}
                    barSize={21}
                    label={{
                      position: "right",
                      fontSize: 12,
                      formatter: (_: unknown, i?: number) => String(_) + "%",
                    }}
                  />
                  <Tooltip />
                </BarChart>
              </ResponsiveContainer>
              {data.rank.slice(0, 5).map((r) => (
                <small key={r.skill}>
                  {tr(r.name)} · {r.n} ({r.pct}%)
                </small>
              ))}
            </section>
            <section className="card">
              <h2>{l("Misconception trends", "Evolución de los errores")}</h2>
              <p>
                {l(
                  "Daily share of submissions · 14 days",
                  "Porcentaje diario de entregas · 14 días",
                )}
              </p>
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={data.trend}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" fontSize={11} />
                  <YAxis unit="%" width={42} fontSize={11} />
                  <Tooltip />
                  <Legend />
                  {data.rank.slice(0, 3).map((r, i) => (
                    <Line
                      key={r.skill}
                      dataKey={r.name}
                      name={tr(r.name)}
                      stroke={["#3864ef", "#0a9983", "#ef9041"][i]}
                      strokeWidth={3}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </section>
          </div>
          {data.rank[0] && (
            <section className="card actionCard mt-5">
              <small>
                {l("Suggested Classroom Action", "Intervención recomendada")}
              </small>
              <h2>
                {tr(data.rank[0].name)} · {data.rank[0].pct}%
              </h2>
              <p>
                {data.rank[0].n} {l("of", "de")} {data.total}{" "}
                {l(
                  "submissions this week. Start with a five-minute whiteboard check in pairs.",
                  "entregas esta semana. Dedica cinco minutos a trabajar en parejas en la pizarra.",
                )}
              </p>
              <b>
                {tr(skills[data.rank[0].skill][3])}{" "}
                {tr(skills[data.rank[0].skill][4])}
              </b>
            </section>
          )}
          <section id="warmup" className="card mt-5">
            <Warmup
              key={JSON.stringify(items) + es}
              items={items.map((item) => ({
                ...item,
                latex: localMath(item.latex, es),
                question: tr(item.question),
              }))}
            />
            <button
              disabled={!data.rank.length || busy}
              className="primary mt-4"
              onClick={() => run("teacher/warmup", {}, (r) => show(r.items))}
            >
              {l("Generate warm-up", "Generar actividad")}
            </button>
          </section>
        </>
      )}
    </>
  );
}
