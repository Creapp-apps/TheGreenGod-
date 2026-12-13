"use client";

import { confirmMemberFileUpload, prepareMemberFileUpload } from "@/app/admin/socios/extras-actions";
import { MEMBER_FILE_LIMITS } from "./member-extras";
import { uploadDirect } from "@/lib/files/direct-upload";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";

/** Sube un archivo a la ficha: comprime si pasa el límite, va directo a Storage y lo registra. `kind` = documento del legajo. */
export async function uploadMemberFile(memberId: string, file: File, kind?: string, onProgress?: (pct: number, msg?: string) => void): Promise<{ ok: true; reduced: boolean } | { ok: false; error: string }> {
  let toSend = file;
  let reduced = false;
  if (file.size > MEMBER_FILE_LIMITS.maxBytes) {
    onProgress?.(20, "Comprimiendo para que entre en el límite…");
    try {
      const res = await compressForUpload(file, MEMBER_FILE_LIMITS.maxBytes, undefined, (f) => onProgress?.(20 + Math.round(f * 30)));
      toSend = res.file;
      reduced = res.reduced;
    } catch (e) {
      return { ok: false, error: e instanceof UploadCompressError ? e.message : "No se pudo comprimir el archivo." };
    }
  }
  onProgress?.(55, "Subiendo…");
  const prep = await prepareMemberFileUpload({ member_id: memberId, mime: toSend.type, size: toSend.size, ...(kind ? { kind } : {}) });
  if (!prep.ok) return { ok: false, error: prep.error };
  const sent = await uploadDirect("org-documents", prep.path, prep.token, toSend);
  if (!sent.ok) return { ok: false, error: "No se pudo subir el archivo. Probá de nuevo." };
  onProgress?.(90, "Guardando…");
  const res = await confirmMemberFileUpload({ member_id: memberId, path: prep.path, name: toSend.name, mime: toSend.type, ...(kind ? { kind } : {}) });
  return res.ok ? { ok: true, reduced } : { ok: false, error: res.error ?? "No se pudo guardar." };
}
