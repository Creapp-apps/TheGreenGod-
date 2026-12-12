"use client";

import { useState } from "react";
import { SuccessModal } from "./success-modal";

/**
 * Confirmación de un guardado exitoso como modal central animado («¡Éxito!»). Para los formularios que ya llevan un
 * estado de mensaje: muestra el modal cuando llega un mensaje de éxito nuevo; los errores se siguen mostrando en línea.
 * `ok` explícito para estados con otra forma (por ejemplo `{ type: "ok" | "error", text }`).
 */
export function SuccessFlash({ msg, ok, title }: { msg: { text: string } | null; ok?: boolean; title?: string }) {
  const [closed, setClosed] = useState<object | null>(null);
  const isOk = ok ?? (msg as { ok?: boolean } | null)?.ok === true;
  return <SuccessModal open={isOk && !!msg && closed !== msg} onClose={() => setClosed(msg)} message={msg?.text ?? ""} title={title} />;
}
