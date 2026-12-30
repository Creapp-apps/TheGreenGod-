"use client";

import { useState, useTransition } from "react";
import { Check, Circle, Copy, FileSignature, Loader2 } from "lucide-react";
import { generarSolicitudOnline, type SolicitudLinkResult } from "@/app/admin/incorporacion/solicitud-link-actions";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { PapelUpload } from "@/components/admin/incorporacion/papel-upload";
import { cn } from "@/lib/utils";

const ERRORES: Record<string, string> = {
  datos_incompletos: "Faltan datos de la persona para armar la solicitud (nombre, DNI…). Cargalos en la pestaña Datos y probá de nuevo.",
  org_incompleta: "Falta cargar razón social y CUIT de la ONG en Ajustes.",
  ya_firmada: "La solicitud ya está firmada.",
  sin_enlace: "No pudimos armar el enlace de la ONG.",
  no_encontrada: "No encontramos la solicitud.",
};

/** Fila «Solicitud de asociación a la ONG» de la lista de documentos: no se sube, se firma online; acá se genera el enlace para mandárselo. */
export function SolicitudDocRow({ cardId, leadId, firmada: firmadaOnline, papel, phone, onChanged }: { cardId: string; leadId: string; firmada: boolean; /** Hay una foto/PDF de la hoja firmada en papel: la da por cumplida. */ papel: boolean; phone: string | null; onChanged?: () => void }) {
  const firmada = firmadaOnline || papel;
  const [pending, start] = useTransition();
  const [link, setLink] = useState<Extract<SolicitudLinkResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function generar() {
    setError(null);
    start(async () => {
      const r = await generarSolicitudOnline(cardId);
      if (r.ok) setLink(r);
      else {
        setLink(null);
        setError(r.error === "datos_incompletos" && r.faltan?.length ? `Faltan: ${r.faltan.join(", ")}. Cargalos en la pestaña Datos y probá de nuevo.` : (ERRORES[r.error] ?? "No pudimos generar el enlace."));
        if (r.error === "ya_firmada") onChanged?.();
      }
    });
  }
  async function copiar() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.mensaje);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("No pudimos copiar. Usá «Enviar por WhatsApp».");
    }
  }

  return (
    <li className={cn("rounded-xl border px-3 py-2.5", firmada ? "border-emerald-200 bg-emerald-50/50" : "border-dashed border-neutral-300")}>
      <div className="flex items-center gap-2">
        {pending ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> : firmada ? <Check className="size-4 shrink-0 text-emerald-700" aria-hidden /> : <Circle className="size-4 shrink-0 text-neutral-400" aria-hidden />}
        <span className={cn("min-w-0 flex-1 truncate font-medium", !firmada && "text-neutral-500")}>Solicitud de asociación a la ONG</span>
        <span className="flex shrink-0 items-center gap-1.5">
          {firmadaOnline ? (
            <a href={`/admin/leads/${leadId}/solicitud`} target="_blank" rel="noopener noreferrer" className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50">Ver</a>
          ) : (
            <>
              {papel && <a href={`/admin/leads/${leadId}/documento/solicitud_papel`} target="_blank" rel="noopener noreferrer" className="rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50">Ver</a>}
              <PapelUpload cardId={cardId} tiene={papel} onChanged={onChanged} onError={setError} />
              {!papel && (
                <button type="button" disabled={pending} onClick={generar} className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2.5 py-1 text-xs hover:bg-neutral-50 disabled:opacity-50">
                  <FileSignature className="size-3.5" aria-hidden /> {link ? "Generar otra" : "Generarla online"}
                </button>
              )}
            </>
          )}
        </span>
      </div>
      {papel && !firmadaOnline && <p className="mt-1 pl-6 text-xs text-neutral-500">Cargada la hoja firmada en papel (cubre la solicitud y la declaración jurada).</p>}
      {!firmada && !link && <p className="mt-1 pl-6 text-xs text-neutral-400">La persona la lee y la firma desde un enlace privado. Obligatoria para el legajo.</p>}
      {error && <p role="alert" className="mt-1.5 pl-6 text-xs text-red-700">{error}</p>}
      {link && !firmada && (
        <div className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-3">
          <p className="text-xs text-neutral-600">Enlace privado (vence el {new Date(link.expiresAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}). Código de ingreso:</p>
          <p className="font-mono text-2xl font-semibold tracking-[.3em]">{link.code}</p>
          <p className="text-xs text-neutral-500">El código se muestra solo ahora. Si lo perdés, generá otro enlace.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copiar} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-200 bg-white px-3 py-1.5 text-sm hover:bg-neutral-50">
              {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copiado" : "Copiar mensaje"}
            </button>
            <WhatsappButton phone={phone} text={link.mensaje} label="Enviar por WhatsApp" />
          </div>
        </div>
      )}
    </li>
  );
}
