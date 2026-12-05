"use client";

import { useCallback, useEffect, useRef } from "react";
import { Eraser } from "lucide-react";

// Largo mínimo de trazo (px CSS, acumulado) para considerar que hay una firma y no un toque suelto.
const MIN_INK_PX = 90;
const INK = "#1a2b6d";

type Props = {
  /** Bloquea el trazo (p. ej. hasta que se leyó el documento). */
  disabled?: boolean;
  /** PNG (data URL) cuando hay firma válida; null si está vacía o muy corta. */
  onChange: (png: string | null) => void;
  /** Avisa si se está dibujando (para congelar efectos de inclinación 3D). */
  onDrawingChange?: (drawing: boolean) => void;
};

// Pad de firma a mano alzada: canvas con pointer events (mouse, touch, lápiz),
// trazo suavizado con curvas cuadráticas y nitidez en pantallas retina.
export function SignaturePad({ disabled, onChange, onDrawingChange }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const total = useRef(0);

  const ctx = () => canvasRef.current?.getContext("2d") ?? null;

  const style = useCallback(() => {
    const c = ctx();
    if (!c) return;
    c.strokeStyle = INK;
    c.fillStyle = INK;
    c.lineWidth = 2.4;
    c.lineCap = "round";
    c.lineJoin = "round";
  }, []);

  const clear = useCallback(() => {
    const el = canvasRef.current;
    const c = ctx();
    if (!el || !c) return;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, el.width, el.height);
    c.restore();
    total.current = 0;
    last.current = null;
    onChange(null);
  }, [onChange]);

  // Ajusta la resolución del canvas al tamaño real (y al devicePixelRatio).
  useEffect(() => {
    const wrap = wrapRef.current;
    const el = canvasRef.current;
    if (!wrap || !el) return;
    let w = 0;
    let h = 0;
    const fit = () => {
      const r = wrap.getBoundingClientRect();
      const nw = Math.round(wrap.clientWidth || r.width);
      const nh = Math.round(wrap.clientHeight || r.height);
      if (nw === w && nh === h) return;
      const hadInk = total.current > 0;
      w = nw;
      h = nh;
      const dpr = window.devicePixelRatio || 1;
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
      const c = el.getContext("2d");
      c?.setTransform(dpr, 0, 0, dpr, 0, 0);
      style();
      total.current = 0;
      if (hadInk) onChange(null); // al redimensionar el canvas se pierde el trazo
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [onChange, style]);

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    onDrawingChange?.(true);
    // offsetX/Y están en coordenadas locales del elemento: siguen siendo correctas
    // aunque el papel esté inclinado en 3D.
    const p = { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY };
    last.current = p;
    const c = ctx();
    if (c) {
      c.beginPath();
      c.arc(p.x, p.y, 1.1, 0, Math.PI * 2);
      c.fill();
    }
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !last.current) return;
    const c = ctx();
    if (!c) return;
    const p = { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY };
    const mid = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 };
    c.beginPath();
    c.moveTo(last.current.x, last.current.y);
    c.quadraticCurveTo(last.current.x, last.current.y, mid.x, mid.y);
    c.lineTo(p.x, p.y);
    c.stroke();
    total.current += Math.hypot(p.x - last.current.x, p.y - last.current.y);
    last.current = p;
  }

  function end() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    onDrawingChange?.(false);
    const el = canvasRef.current;
    onChange(el && total.current >= MIN_INK_PX ? el.toDataURL("image/png") : null);
  }

  return (
    <div className="space-y-1.5">
      <div
        ref={wrapRef}
        className="relative h-36 w-full overflow-hidden rounded-md border border-dashed border-[#b9b39f] bg-[#fffef9] sm:h-40"
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Espacio para firmar a mano"
          className={`absolute inset-0 size-full touch-none ${disabled ? "cursor-not-allowed" : "cursor-crosshair"}`}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onPointerLeave={end}
        />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-7 left-5 text-lg text-[#b9b39f]">
          ✕
        </span>
        <span aria-hidden="true" className="pointer-events-none absolute right-5 bottom-7 left-12 border-b border-[#cfc9b5]" />
        {disabled && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#fffef9]/80 px-4 text-center text-sm text-[#6b6657]">
            Leé el documento hasta el final para poder firmar.
          </div>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-[#6b6657]">
        <span>Firmá con el dedo, el lápiz o el mouse.</span>
        <button
          type="button"
          onClick={clear}
          disabled={disabled}
          className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 disabled:opacity-40"
        >
          <Eraser className="size-3.5" aria-hidden="true" />
          Borrar firma
        </button>
      </div>
    </div>
  );
}
