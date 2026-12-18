"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { getCultivoWeb, uploadDocumentoWeb } from "@/app/(public)/actions";
import { DocumentosStep } from "./documentos-step";
import { SolicitudAltaCard } from "./solicitud-alta-card";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import type { DocKind } from "@/lib/asociacion/documentos";

const noopSubscribe = () => () => {};
const useIsClient = () => useSyncExternalStore(noopSubscribe, () => true, () => false);

/** Documentos que se piden en el formulario web: todos se suben acá, en un solo lugar. */
export const WEB_DOC_KINDS: DocKind[] = ["consentimiento", "dni_frente", "dni_dorso", "credencial_frente", "credencial_dorso"];

/**
 * Paso entre los datos y la firma del formulario web: consentimiento informado, DNI y credencial REPROCANN (frente y dorso), con la misma pantalla del enlace de firma.
 * Los archivos se suben al instante; las referencias quedan en el navegador hasta firmar y recién ahí se enlazan a la solicitud.
 */
export function DocsStage({ initial, cultivoOk, solicitud, solicitudFirmada, onSignSolicitud, onBack, onDone, onUploaded, onCultivo }: {
  initial: Partial<Record<DocKind, { file: string; name: string }>>;
  cultivoOk: boolean;
  /** Solicitud de membresía para leer y firmar acá (obligatoria para seguir). */
  solicitud: DjDocument;
  solicitudFirmada: boolean;
  onSignSolicitud: (firma: string) => Promise<{ ok: boolean; error?: string }>;
  onBack: () => void;
  onDone: () => void;
  onUploaded: (kind: DocKind, doc: { file: string; name: string } | undefined) => void;
  onCultivo: (on: boolean) => void;
}) {
  const isClient = useIsClient();
  // Cuántas veces intentó continuar sin firmar la solicitud (para avisar y acercarle la tarjeta).
  const [tries, setTries] = useState(0);
  // undefined = todavía cargando; null = la ONG no cargó su dirección de cultivo (no se exige).
  const [address, setAddress] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    getCultivoWeb().then((r) => alive && setAddress(r.address)).catch(() => alive && setAddress(null));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onBack]);
  if (!isClient) return null;

  return createPortal(
    <motion.div role="dialog" aria-modal="true" aria-label="Documentos" className="fixed inset-0 z-[110] flex flex-col bg-pub-night/95 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
      <header className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 rounded-full border border-pub-line-dark px-4 py-2 text-sm font-medium text-pub-on-night transition hover:border-pub-lime focus-visible:outline-2">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver
        </button>
        <p className="text-xs font-semibold uppercase tracking-widest text-pub-lime">Paso 2 de 3 · Documentos</p>
      </header>
      <div className="flex-1 overflow-y-auto px-4 pb-10 sm:px-6">
        <div className="mx-auto w-full max-w-xl pt-2">
          {address === undefined ? (
            <p className="py-16 text-center text-pub-on-night-dim" role="status">Cargando…</p>
          ) : (
            <>
            <DocumentosStep
              extra={{ done: solicitudFirmada, node: <SolicitudAltaCard doc={solicitud} firmada={solicitudFirmada} pendiente={tries > 0} nudge={tries} onSign={onSignSolicitud} /> }}
              initial={initial}
              kinds={WEB_DOC_KINDS}
              cultivo={address ? { address, confirmedAt: cultivoOk ? "ok" : null } : null}
              upload={(kind, fd) => uploadDocumentoWeb(kind, fd)}
              initialBoth={initial.credencial_frente && initial.credencial_dorso && initial.credencial_frente.file === initial.credencial_dorso.file ? ["credencial_dorso"] : undefined}
              confirmCultivo={async () => {
                onCultivo(true);
                return { ok: true };
              }}
              unconfirmCultivo={async () => {
                onCultivo(false);
                return { ok: true };
              }}
              onUploaded={onUploaded}
              onDone={() => (solicitudFirmada ? onDone() : setTries((n) => n + 1))}
            />
            </>
          )}
        </div>
      </div>
    </motion.div>,
    document.body,
  );
}
