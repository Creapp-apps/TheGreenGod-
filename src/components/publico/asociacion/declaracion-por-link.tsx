"use client";

import { useState } from "react";
import { signDeclaracion, unlockDeclaracion } from "@/app/(public)/asociarme/declaracion/[token]/actions";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { leadErrorMessage } from "@/lib/publico/lead-messages";
import { tooManyMessage } from "@/lib/publico/wait";
import { AsociacionCelebration } from "./asociacion-celebration";
import { SolicitudAltaCard } from "./solicitud-alta-card";

/** Firma de la declaración jurada desde el enlace que manda el equipo: primero el código de ingreso, después leer y firmar. */
export function DeclaracionPorLink({ token, yaFirmada = false, chatUrl }: { token: string; yaFirmada?: boolean; chatUrl?: string | null }) {
  const [code, setCode] = useState("");
  const [doc, setDoc] = useState<DjDocument | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [firmada, setFirmada] = useState(yaFirmada);
  const [done, setDone] = useState(false);

  const cta = chatUrl ? { label: "Volver a WhatsApp", href: chatUrl } : undefined;
  if (done || firmada) {
    return <AsociacionCelebration title={done ? "¡Firmaste tu declaración jurada!" : "Tu declaración jurada ya está firmada"} message="Gracias. Ya podemos seguir armando tu legajo." cta={cta} />;
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await unlockDeclaracion(token, code);
      if (r.ok) setDoc(r.doc);
      else if (r.error === "demasiados_intentos") setError(tooManyMessage("Hiciste muchos intentos seguidos.", r.retryAfter));
      else setError(r.error === "codigo_incorrecto" ? "El código no es correcto. Revisalo e intentá de nuevo." : "El enlace no está disponible. Pedile uno nuevo al equipo.");
    } catch {
      setError("No pudimos validar el código. Probá de nuevo en un momento.");
    } finally {
      setBusy(false);
    }
  }

  if (!doc) {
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
        {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
        <button type="submit" disabled={code.length !== 6 || busy} className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 disabled:opacity-50">
          {busy ? "Validando…" : "Ingresar"}
        </button>
      </form>
    );
  }

  return (
    <div className="text-center">
      <p className="mb-6 text-pub-on-night-dim">Leé tu declaración jurada, firmala y listo.</p>
      <ul className="space-y-3">
        <SolicitudAltaCard
          doc={doc}
          title="Declaración jurada"
          submitLabel="Firmar declaración"
          firmada={false}
          onSign={async (firma) => {
            try {
              const r = await signDeclaracion(token, code, firma);
              if (r.ok) {
                setDone(true);
                return { ok: true };
              }
              return { ok: false, error: r.error ? leadErrorMessage(r.error, r.retryAfter) : undefined };
            } catch {
              return { ok: false, error: leadErrorMessage("error") };
            }
          }}
        />
      </ul>
    </div>
  );
}
