"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eraser, Loader2, PenLine } from "lucide-react";
import { saveSignature } from "@/app/admin/clinica/actions";
import { clinicaError, ghostBtn, primaryBtn } from "./messages";

const W = 640;
const H = 220;

/** Firma profesional: se dibuja con mouse o dedo y se guarda como PNG transparente en el bucket privado. */
export function SignaturePad({ currentUrl, hasDoctor }: { currentUrl: string | null; hasDoctor: boolean }) {
  const router = useRouter();
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [inked, setInked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111827";
  }, []);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    setSaved(false);
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
    setInked(true);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function clear() {
    ref.current?.getContext("2d")?.clearRect(0, 0, W, H);
    setInked(false);
  }
  function save() {
    const c = ref.current;
    if (!c || !inked) return;
    setError(null);
    start(async () => {
      const res = await saveSignature(c.toDataURL("image/png"));
      if (!res.ok) return setError(clinicaError(res.error));
      setSaved(true);
      clear();
      router.refresh();
    });
  }

  if (!hasDoctor) {
    return <p className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{clinicaError("sin_ficha")}</p>;
  }
  return (
    <div className="max-w-2xl space-y-4">
      {currentUrl && (
        <div className="space-y-2 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
          <p className="text-sm font-medium">Tu firma actual</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada temporal de un bucket privado */}
          <img src={currentUrl} alt="Firma profesional cargada" className="h-24 object-contain" />
        </div>
      )}
      <div className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm">
        <p className="flex items-center gap-2 text-sm font-medium">
          <PenLine className="size-4" aria-hidden="true" /> {currentUrl ? "Reemplazar firma" : "Dibujá tu firma"}
        </p>
        <canvas
          ref={ref}
          width={W}
          height={H}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => (drawing.current = false)}
          onPointerCancel={() => (drawing.current = false)}
          aria-label="Área para dibujar la firma"
          className="aspect-[640/220] w-full touch-none cursor-crosshair rounded-xl border border-dashed border-neutral-300 bg-neutral-50"
        />
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        {saved && (
          <p role="status" className="text-sm text-emerald-700">
            Firma guardada.
          </p>
        )}
        <div className="flex gap-2">
          <button type="button" onClick={clear} disabled={!inked || pending} className={ghostBtn}>
            <Eraser className="size-4" aria-hidden="true" /> Limpiar
          </button>
          <button type="button" onClick={save} disabled={!inked || pending} className={primaryBtn}>
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar firma
          </button>
        </div>
        <p className="text-xs text-neutral-500">Se usa para firmar tus evoluciones y los documentos que emitís. Se guarda en un espacio privado.</p>
      </div>
    </div>
  );
}
