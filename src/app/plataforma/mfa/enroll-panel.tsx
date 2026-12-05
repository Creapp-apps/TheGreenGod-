"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/mobile";
import { FormError } from "../platform-card";
import { startEnroll, type EnrollResult } from "./actions";
import { MfaForm } from "./mfa-form";

/** Enrolar el TOTP: el factor se crea recién al tocar el botón (el GET de la página no toca los factores). */
export function EnrollPanel() {
  const [result, setResult] = useState<EnrollResult | null>(null);
  const [pending, startTransition] = useTransition();
  const enrolled = result && "factorId" in result ? result : null;

  if (!enrolled) {
    return (
      <div className="grid gap-4">
        <FormError message={result && "error" in result ? result.error : undefined} />
        <Button
          type="button"
          disabled={pending}
          onClick={() => startTransition(async () => setResult(await startEnroll()))}
          className="flex items-center justify-center gap-2"
        >
          {pending ? (
            <>
              <Loader2 size={16} className="animate-spin" aria-hidden />
              Generando…
            </>
          ) : (
            "Generar código QR"
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element -- el QR es un SVG en data: URL que genera Supabase */}
      <img src={enrolled.qrCode} alt="Código QR para tu app de autenticación" width={180} height={180} className="mx-auto rounded-xl border border-pub-line bg-white p-2" />
      <p className="text-center text-xs text-pub-muted">
        Clave para cargar a mano: <code className="break-all font-mono text-pub-ink">{enrolled.secret}</code>
      </p>
      <MfaForm factorId={enrolled.factorId} submitLabel="Activar y entrar" />
    </div>
  );
}
