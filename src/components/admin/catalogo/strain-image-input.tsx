"use client";

import { useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { FileUploadCard, matchesAccept } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";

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
  const up = useUploadItems();
  const [preview, setPreview] = useState<string | null>(current);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    up.clear();
    if (!matchesAccept(file, "image/*")) {
      up.add(file, { status: "error", errorMessage: "Elegí un archivo de imagen." });
      return;
    }
    const id = up.add(file, { progress: 40 });
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", 0.85));
      if (!blob) return up.patch(id, { status: "error", errorMessage: "No pudimos procesar la imagen." });
      setPreview(URL.createObjectURL(blob));
      onChange(blob);
      up.patch(id, { status: "completed", progress: 100 });
      setTimeout(() => up.remove(id), 1800);
    } catch {
      up.patch(id, { status: "error", errorMessage: "No pudimos leer esa imagen." });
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
      <FileUploadCard
        compact
        ariaLabel={preview ? "Cambiar foto" : "Subir foto"}
        dropLabel={preview ? "Elegí otra foto o arrastrala acá." : "Elegí una foto o arrastrala acá."}
        hint="Cualquier imagen: la achicamos solas."
        accept="image/*"
        labels={{ uploading: "Procesando…" }}
        files={up.items}
        onFilesChange={(fs) => pick(fs[0])}
        onFileRemove={up.remove}
      />
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <p className="text-xs text-neutral-500">Recomendado: foto horizontal o cuadrada, con buena luz.</p>
    </div>
  );
}
