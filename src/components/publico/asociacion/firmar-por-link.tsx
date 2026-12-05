"use client";

import { useState } from "react";
import { submitByToken } from "@/app/(public)/asociarme/firmar/[token]/actions";
import type { DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { leadErrorMessage } from "@/lib/publico/lead-messages";
import { AsociacionSuccess } from "./asociacion-success";
import { FirmaStage } from "./firma-stage";

// Firma de la declaración jurada desde el link que manda el asistente de WhatsApp.
export function FirmarPorLink({ token, doc, chatUrl }: { token: string; doc: DjDocument; chatUrl: string | null }) {
  const [open, setOpen] = useState(true);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);

  async function onSign(firma: string) {
    setSigning(true);
    setError(null);
    try {
      const res = await submitByToken(token, firma);
      if (res.ok) setDone(true);
      else if (res.error) setError(leadErrorMessage(res.error));
      else setExpired(true);
    } catch {
      setError(leadErrorMessage("error"));
    } finally {
      setSigning(false);
    }
  }

  if (done) {
    return (
      <AsociacionSuccess
        title="¡Listo, firmaste tu declaración!"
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
  return (
    <div className="text-center">
      <p className="mb-6 text-pub-on-night-dim">Leé la declaración jurada, firmá y enviá tu solicitud.</p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
      >
        Leer y firmar
      </button>
      {open && (
        <FirmaStage doc={doc} submitting={signing} error={error} onBack={() => setOpen(false)} onConfirm={onSign} />
      )}
    </div>
  );
}
