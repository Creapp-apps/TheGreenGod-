"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { MAX_STRAIN_PHOTOS, photosBySlot } from "@/lib/catalogo/strain";

const MAX_SIDE = 1400;

/** Cambio pendiente por slot (índice 0 = slot 1): Blob WebP nuevo, "remove" para borrar la guardada, null sin cambios. */
export type PhotoChanges = (Blob | "remove" | null)[];

// Hasta 3 fotos: el slot 1 es la portada. Cada foto se redimensiona en el navegador (lado mayor 1400 px) y se exporta como WebP.
export function StrainImagesInput({ current, onChange }: { current: string[]; onChange: (c: PhotoChanges) => void }) {
  const saved = photosBySlot(current);
  const [previews, setPreviews] = useState<(string | null)[]>(saved);
  const changes = useRef<PhotoChanges>(saved.map(() => null));
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  function commit(i: number, preview: string | null, change: Blob | "remove" | null) {
    setPreviews((p) => p.map((v, k) => (k === i ? preview : v)));
    changes.current = changes.current.map((v, k) => (k === i ? change : v));
    onChange(changes.current);
  }

  async function pick(i: number, file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Elegí un archivo de imagen.");
    setBusy(i);
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", 0.85));
      if (!blob) return setError("No pudimos procesar la imagen.");
      commit(i, URL.createObjectURL(blob), blob);
    } catch {
      setError("No pudimos leer esa imagen.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: MAX_STRAIN_PHOTOS }, (_, i) => {
          const src = previews[i];
          return (
            <div key={i} className="space-y-1">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(i);
                }}
                onDragLeave={() => setDrag(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(null);
                  pick(i, e.dataTransfer.files[0]);
                }}
                className={`group relative aspect-square overflow-hidden rounded-lg border border-dashed bg-neutral-50 transition-colors ${
                  drag === i ? "border-neutral-900 bg-neutral-100" : "border-neutral-300 hover:border-neutral-500"
                }`}
              >
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) o URL pública
                  <img src={src} alt={`Foto ${i + 1}`} className="size-full object-cover" />
                ) : null}
                <button
                  type="button"
                  onClick={() => inputs.current[i]?.click()}
                  aria-label={src ? `Cambiar foto ${i + 1}` : `Subir foto ${i + 1}`}
                  className={`absolute inset-0 flex flex-col items-center justify-center gap-1 text-xs text-neutral-500 ${
                    src ? "bg-black/0 opacity-0 hover:bg-black/40 hover:text-white hover:opacity-100 focus-visible:opacity-100" : ""
                  }`}
                >
                  <ImagePlus className="size-5" aria-hidden="true" />
                  {busy === i ? "Procesando…" : src ? "Cambiar" : "Agregar"}
                </button>
                {i === 0 && (
                  <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-neutral-900/80 px-2 py-0.5 text-[10px] font-medium text-white">
                    Portada
                  </span>
                )}
                <input
                  ref={(el) => {
                    inputs.current[i] = el;
                  }}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => {
                    pick(i, e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>
              {src && (
                <button
                  type="button"
                  onClick={() => commit(i, null, saved[i] ? "remove" : null)}
                  className="flex items-center gap-1 text-xs text-red-700 hover:underline"
                >
                  <Trash2 className="size-3" aria-hidden="true" /> Quitar
                </button>
              )}
            </div>
          );
        })}
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <p className="text-xs text-neutral-500">
        Hasta {MAX_STRAIN_PHOTOS} fotos. La primera es la portada del catálogo. Cualquier imagen: la achicamos solas.
      </p>
    </div>
  );
}
