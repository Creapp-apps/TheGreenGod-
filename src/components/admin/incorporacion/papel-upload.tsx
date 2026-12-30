"use client";

import { useRef, useState } from "react";
import { Loader2, UploadCloud } from "lucide-react";
import { subirSolicitudPapel } from "@/app/admin/incorporacion/doc-actions";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES } from "@/lib/turnos/payment-proof";
import { matchesAccept } from "@/components/ui/file-upload-card";

const ERR: Record<string, string> = {
  archivo_grande: "El archivo pesa demasiado. Probá con otra foto.",
  tipo_no_permitido: "Subí una foto (JPG, PNG, WebP) o un PDF.",
  archivo_invalido: "No pudimos leer el archivo. Probá con otro.",
  solicitud: "Esta persona no tiene una solicitud donde guardar el documento.",
  error: "No pudimos subirlo. Probá de nuevo.",
};

/**
 * Botón «Subir firmada»: la persona mandó la hoja «Solicitud de membresía / Declaración jurada» firmada en papel (foto o PDF).
 * Es una sola hoja: la misma subida cubre la solicitud de asociación y la declaración jurada.
 */
export function PapelUpload({ cardId, tiene, onChanged, onError }: { cardId: string; tiene: boolean; onChanged?: () => void; onError: (m: string | null) => void }) {
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);

  async function pick(f: File | undefined) {
    if (!f || busy) return;
    onError(null);
    if (!matchesAccept(f, PROOF_ACCEPT)) return onError(ERR.tipo_no_permitido);
    if (f.size > PROOF_PICK_MAX_BYTES) return onError("El archivo pesa demasiado (máx. 30 MB).");
    setBusy(true);
    try {
      const send = f.size > PROOF_MAX_BYTES ? (await compressForUpload(f, PROOF_MAX_BYTES)).file : f;
      const fd = new FormData();
      fd.set("file", send);
      const r = await subirSolicitudPapel(cardId, fd);
      if (r.ok) onChanged?.();
      else onError(ERR[r.error] ?? ERR.error);
    } catch (e) {
      onError(e instanceof UploadCompressError ? e.message : ERR.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50 disabled:opacity-50">
        {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <UploadCloud className="size-3.5" aria-hidden />} {busy ? "Subiendo…" : tiene ? "Reemplazar" : "Subir firmada"}
      </button>
      <input ref={input} type="file" accept={PROOF_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Subir la solicitud y declaración jurada firmadas en papel" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
    </>
  );
}
