"use client";

import { useEffect, useState } from "react";
import { signSolicitudByToken, submitByToken, unlockByToken } from "@/app/(public)/asociarme/firmar/[token]/actions";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { leadErrorMessage } from "@/lib/publico/lead-messages";
import { tooManyMessage } from "@/lib/publico/wait";
import { prefersReducedMotion } from "@/lib/publico/motion";
import { AsociacionCelebration } from "./asociacion-celebration";
import { FirmaStage } from "./firma-stage";
import { DocumentosStep } from "./documentos-step";
import { SolicitudAltaCard } from "./solicitud-alta-card";
import { DOC_SLOTS, type DocKind } from "@/lib/asociacion/documentos";
import { enlaceVencido, volverADocumentos } from "@/lib/asociacion/solicitud-borrador";

// Firma de la declaración jurada desde el link que manda el asistente de WhatsApp.
export function FirmarPorLink({
  token,
  doc: initialDoc,
  solicitud: initialSolicitud = null,
  solicitudFirmada: initialSolFirmada = false,
  needsCode,
  chatUrl,
  initialDocs = {},
  initialCultivo = null,
}: {
  token: string;
  doc: DjDocument | null;
  /** Solicitud de membresía para leer y firmar en el paso de documentos (null hasta validar el código de ingreso). */
  solicitud?: DjDocument | null;
  solicitudFirmada?: boolean;
  needsCode: boolean;
  chatUrl: string | null;
  /** Documentos que ya subió en este enlace (si volvió a abrirlo). */
  initialDocs?: Partial<Record<DocKind, { name: string }>>;
  /** Dirección de cultivo de la ONG y si ya confirmó el cambio en su REPROCANN. */
  initialCultivo?: { address: string | null; confirmedAt: string | null } | null;
}) {
  const [cultivo, setCultivo] = useState(initialCultivo);
  // Con código de ingreso (link generado por el equipo): la declaración recién se muestra al validarlo.
  const [doc, setDoc] = useState<DjDocument | null>(initialDoc);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [open, setOpen] = useState(!needsCode);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [sent, setSent] = useState(false);
  // Primero los documentos, después la firma. Si ya los subió todos en una visita anterior, va directo a firmar.
  const [docs, setDocs] = useState(initialDocs);
  // La solicitud de membresía también hay que firmarla antes de pasar a la declaración jurada.
  const [solicitud, setSolicitud] = useState<DjDocument | null>(initialSolicitud);
  const [solFirmada, setSolFirmada] = useState(initialSolFirmada);
  const [tries, setTries] = useState(0);
  const [step, setStep] = useState<"docs" | "firma">(DOC_SLOTS.every((s) => initialDocs[s.kind]) && (!initialSolicitud || initialSolFirmada) ? "firma" : "docs");

  async function onSign(firma: string) {
    setSigning(true);
    setError(null);
    try {
      const res = await submitByToken(token, firma, needsCode ? code : undefined);
      if (res.ok) setSent(true);
      else if (volverADocumentos(res.error)) {
        // Se perdió la firma de la solicitud guardada en el enlace: vuelve a Documentos a firmarla otra vez (no hay otra salida desde acá).
        setSolFirmada(false);
        setOpen(false);
        setStep("docs");
        setTries((n) => n + 1);
      } else if (res.error) setError(leadErrorMessage(res.error, res.retryAfter));
      else setExpired(true);
    } catch {
      setError(leadErrorMessage("error"));
    } finally {
      setSigning(false);
    }
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setUnlocking(true);
    setCodeError(null);
    try {
      const r = await unlockByToken(token, code);
      if (r.ok) {
        // docs y cultivo vienen en la misma respuesta: un límite de ráfagas no puede dejar el paso a medias.
        const { docs: subidos, cultivo: cv } = r;
        if (cv) setCultivo(cv);
        setSolicitud(r.solicitud);
        setSolFirmada(r.solicitudFirmada);
        if (subidos) {
          setDocs(subidos);
          if (DOC_SLOTS.every((s) => subidos[s.kind]) && r.solicitudFirmada) setStep("firma");
        }
        setDoc(r.doc);
        setOpen(true);
      } else if (r.error === "demasiados_intentos") setCodeError(tooManyMessage("Hiciste muchos intentos seguidos.", r.retryAfter));
      else if (r.error === "bloqueado") setExpired(true);
      else setCodeError("El código no es correcto. Revisalo e intentá de nuevo.");
    } catch {
      setCodeError("No pudimos validar el código. Probá de nuevo en un momento.");
    } finally {
      setUnlocking(false);
    }
  }

  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setDone(true), prefersReducedMotion() ? 150 : 1250);
    return () => clearTimeout(t);
  }, [sent]);

  if (done) {
    return (
      <AsociacionCelebration
        title="¡Firmaste tu declaración!"
        message="Recibimos tu solicitud. Te escribimos por WhatsApp en cuanto la revisemos."
        cta={chatUrl ? { label: "Volver a WhatsApp", href: chatUrl } : undefined}
      />
    );
  }
  if (expired) {
    return (
      <p role="alert" className="text-center text-pub-on-night-dim">
        El link no es válido o venció. Pedile a nuestro asistente uno nuevo por WhatsApp.
      </p>
    );
  }
  if (needsCode && !doc) {
    return (
      <form onSubmit={unlock} className="mx-auto max-w-sm text-center">
        <p className="text-pub-on-night-dim">Este enlace es personal y privado. Ingresá el código de 6 dígitos que te enviamos para ver tu declaración jurada.</p>
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          aria-label="Código de ingreso"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          className="mt-6 w-full rounded-xl border border-pub-line-dark bg-pub-night px-4 py-3 text-center font-mono text-2xl tracking-[.5em] text-pub-on-night outline-none focus:border-pub-lime"
          placeholder="••••••"
        />
        {codeError && <p role="alert" className="mt-3 text-sm text-red-300">{codeError}</p>}
        <button
          type="submit"
          disabled={code.length !== 6 || unlocking}
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 disabled:opacity-50"
        >
          {unlocking ? "Validando…" : "Ingresar"}
        </button>
        <p className="mt-4 text-xs text-pub-on-night-dim">Con 5 intentos incorrectos el enlace se anula.</p>
      </form>
    );
  }

  if (step === "docs") {
    return (
      <div>
        <p className="mb-5 text-center text-xs font-semibold uppercase tracking-widest text-pub-lime">Paso 1 de 2 · Documentos</p>
        <DocumentosStep
          token={token}
          code={needsCode ? code : undefined}
          initial={docs}
          cultivo={cultivo}
          extra={solicitud ? { done: solFirmada, node: (
          <SolicitudAltaCard
            doc={solicitud}
            firmada={solFirmada}
            pendiente={tries > 0}
            nudge={tries}
            onSign={async (firma) => {
              try {
                const r = await signSolicitudByToken(token, firma, needsCode ? code : undefined);
                if (r.ok) {
                  setSolFirmada(true);
                  return { ok: true };
                }
                // Sin código de error: el enlace ya no sirve (venció o se anuló): se muestra la pantalla de enlace vencido.
                if (enlaceVencido(r)) setExpired(true);
                return { ok: false, error: r.error ? leadErrorMessage(r.error, r.retryAfter) : undefined };
              } catch {
                return { ok: false, error: leadErrorMessage("error") };
              }
            }}
          />
          ) } : undefined}
          onDone={() => (!solicitud || solFirmada ? setStep("firma") : setTries((n) => n + 1))}
        />
      </div>
    );
  }

  return (
    <div className="text-center">
      <p className="mb-5 text-xs font-semibold uppercase tracking-widest text-pub-lime">Paso 2 de 2 · Firma</p>
      <p className="mb-6 text-pub-on-night-dim">Leé la declaración jurada, firmá y enviá tu solicitud.</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
      >
        Leer y firmar
      </button>
      {open && doc && (
        <FirmaStage doc={doc} submitting={signing} leaving={sent} error={error} onBack={() => setOpen(false)} onConfirm={onSign} />
      )}
    </div>
  );
}
