"use client";
import { useRef, useState, type PointerEvent } from "react";
import { useLanguage } from "./locale";
import { Pencil, Eraser, Undo2, ScanLine } from "lucide-react";
type Point = [number, number];
export function Whiteboard({ scan }: { scan: (file: File) => void }) {
  const { l } = useLanguage(),
    [eraser, erase] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    strokes = useRef<{ points: Point[]; erase: boolean }[]>([]),
    [count, set] = useState(0);
  function redraw() {
    const ctx = canvas.current!.getContext("2d")!;
    ctx.clearRect(0, 0, 1200, 720);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#142854";

    for (const { points: stroke, erase } of strokes.current) {
      ctx.lineWidth = erase ? 44 : 5;
      ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
      ctx.beginPath();
      ctx.moveTo(...stroke[0]);
      ctx.lineTo(stroke[0][0] + 0.1, stroke[0][1]);
      for (const pt of stroke) ctx.lineTo(...pt);
      ctx.stroke();
    }
    set(strokes.current.length);
  }
  function draw(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget;
    if (!e.isPrimary) return;
    if (e.type === "pointerdown") {
      c.setPointerCapture(e.pointerId);
      strokes.current.push({ points: [], erase: eraser });
    }
    if (!c.hasPointerCapture(e.pointerId)) return;
    const box = c.getBoundingClientRect();
    const stroke = strokes.current.at(-1);
    if (!stroke) return;
    const pt: Point = [
      ((e.clientX - box.left) * 1200) / box.width,
      ((e.clientY - box.top) * 720) / box.height,
    ];
    const ctx = c.getContext("2d")!;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#142854";
    ctx.lineWidth = stroke.erase ? 44 : 5;
    ctx.globalCompositeOperation = stroke.erase
      ? "destination-out"
      : "source-over";
    ctx.beginPath();
    ctx.moveTo(...(stroke.points.at(-1) ?? ([pt[0] + 0.1, pt[1]] as Point)));
    ctx.lineTo(...pt);
    ctx.stroke();
    stroke.points.push(pt);
    if (stroke.points.length === 1) set(strokes.current.length);
  }
  return (
    <div className="board">
      <div className="brushes">
        <button aria-pressed={!eraser} onClick={() => erase(false)}>
          <Pencil />
          {l("Pen", "Lápiz")}
        </button>
        <button aria-pressed={eraser} onClick={() => erase(true)}>
          <Eraser />
          {l("Eraser", "Borrador")}
        </button>
      </div>
      <canvas
        width={1200}
        height={720}
        ref={canvas}
        aria-label={l("Write math here", "Escribe aquí")}
        onPointerDown={draw}
        onPointerMove={draw}
      />
      <div className="actions">
        <button
          disabled={!count}
          onClick={() => {
            strokes.current.pop();
            redraw();
          }}
        >
          <Undo2 />
          {l("Undo", "Deshacer")}
        </button>
        <button
          disabled={!count}
          onClick={() => {
            strokes.current = [];
            redraw();
          }}
        >
          {l("Clear", "Borrar todo")}
        </button>
        <button
          disabled={!count}
          className="primary"
          onClick={() => {
            const source = canvas.current;
            source?.toBlob(blob => {
              if (blob && canvas.current === source)
                scan(new File([blob], "work.png", { type: "image/png" }));
            });
          }}
        >
          {l("Scan work", "Escanear")} <ScanLine />
        </button>
      </div>
    </div>
  );
}
