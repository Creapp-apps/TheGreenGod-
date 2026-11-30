"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, Trash2 } from "lucide-react";
import { clamp, cropRect } from "@/lib/medicos/crop";

const VIEW = 224;
const OUT = 512;

type Props = {
  /** URL de la foto actual (edición). */
  value: string | null;
  /** Blob WebP recortado, o null si se quitó la selección nueva. */
  onChange: (blob: Blob | null) => void;
};

/** Selector de foto estilo Instagram: círculo con arrastre y zoom; exporta 512×512 WebP. */
export function AvatarCropper({ value, onChange }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [hasNew, setHasNew] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);

  function draw(target: HTMLCanvasElement, size: number) {
    const img = imgRef.current;
    const ctx = target.getContext("2d");
    if (!img || !ctx) return;
    const r = cropRect(
      { w: img.naturalWidth, h: img.naturalHeight },
      { zoom, offsetX: off.x, offsetY: off.y },
    );
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, r.sx, r.sy, r.sSize, r.sSize, 0, 0, size, size);
  }

  useEffect(() => {
    if (!hasNew || !canvasRef.current) return;
    draw(canvasRef.current, VIEW);
    const t = setTimeout(() => {
      const out = document.createElement("canvas");
      out.width = OUT;
      out.height = OUT;
      draw(out, OUT);
      out.toBlob((b) => onChange(b), "image/webp", 0.85);
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNew, zoom, off]);

  function pickFile(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Elegí un archivo de imagen.");
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setZoom(1);
      setOff({ x: 0, y: 0 });
      setHasNew(true);
    };
    img.onerror = () => setError("No pudimos leer la imagen.");
    img.src = url;
  }

  function clear() {
    imgRef.current = null;
    setHasNew(false);
    onChange(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function onPointerMove(e: React.PointerEvent) {
    const img = imgRef.current;
    if (!drag.current || !img) return;
    const sSize = Math.min(img.naturalWidth, img.naturalHeight) / zoom;
    const k = sSize / VIEW;
    const dx = (e.clientX - drag.current.x) * k;
    const dy = (e.clientY - drag.current.y) * k;
    drag.current = { x: e.clientX, y: e.clientY };
    const maxX = (img.naturalWidth - sSize) / 2;
    const maxY = (img.naturalHeight - sSize) / 2;
    setOff((o) => ({ x: clamp(o.x - dx, -maxX, maxX), y: clamp(o.y - dy, -maxY, maxY) }));
  }

  return (
    <div className="flex items-center gap-4">
      <div
        className="relative shrink-0 overflow-hidden rounded-full border border-neutral-300 bg-neutral-100"
        style={{ width: VIEW / 2, height: VIEW / 2 }}
      >
        {hasNew ? (
          <canvas
            ref={canvasRef}
            width={VIEW}
            height={VIEW}
            onPointerDown={(e) => {
              drag.current = { x: e.clientX, y: e.clientY };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={onPointerMove}
            onPointerUp={() => (drag.current = null)}
            className="size-full cursor-grab touch-none active:cursor-grabbing"
            aria-label="Arrastrá para encuadrar la foto"
          />
        ) : value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt="Foto actual" className="size-full object-cover" />
        ) : (
          <Camera className="absolute inset-0 m-auto size-8 text-neutral-400" />
        )}
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            {hasNew || value ? "Cambiar foto" : "Subir foto"}
          </button>
          {hasNew && (
            <button
              type="button"
              onClick={clear}
              className="flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-100"
            >
              <Trash2 className="size-4" /> Descartar
            </button>
          )}
        </div>
        {hasNew && (
          <label className="flex items-center gap-2 text-xs text-neutral-600">
            Zoom
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-32"
            />
          </label>
        )}
        {error && <p className="text-xs text-red-600">{error}</p>}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => pickFile(e.target.files?.[0])}
        />
      </div>
    </div>
  );
}
