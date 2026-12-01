"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";

const MAX_SIDE = 1400;

// Selector de foto: redimensiona en el navegador (lado mayor 1400 px) y la exporta como WebP,
// así lo que se sube pesa poco aunque la foto original sea enorme.
export function StrainImageInput({
  current,
  onChange,
}: {
  /** URL de la foto guardada (edición). */
  current: string | null;
  /** Blob WebP nuevo, null si se descartó, o "remove" para borrar la guardada. */
  onChange: (v: Blob | null | "remove") => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(current);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("Elegí un archivo de imagen.");
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", 0.85));
      if (!blob) return setError("No pudimos procesar la imagen.");
      setPreview(URL.createObjectURL(blob));
      onChange(blob);
    } catch {
      setError("No pudimos leer esa imagen.");
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4">
        <div className="flex h-28 w-40 items-center justify-center overflow-hidden rounded-lg border border-dashed border-neutral-300 bg-neutral-50">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:)
            <img src={preview} alt="Vista previa" className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-6 text-neutral-400" aria-hidden="true" />
          )}
        </div>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-100"
          >
            {preview ? "Cambiar foto" : "Subir foto"}
          </button>
          {preview && (
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                onChange(current ? "remove" : null);
              }}
              className="flex items-center gap-1.5 text-xs text-red-700 hover:underline"
            >
              <Trash2 className="size-3.5" aria-hidden="true" /> Quitar
            </button>
          )}
        </div>
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <p className="text-xs text-neutral-500">Recomendado: foto horizontal o cuadrada, con buena luz.</p>
    </div>
  );
}
