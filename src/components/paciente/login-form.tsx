"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2 } from "lucide-react";
import { ingresar, ingresarSoloDni, solicitarCodigo } from "@/app/paciente/actions";

const ERRORS: Record<string, string> = {
  dni_invalido: "Revisá el DNI: tiene 7 u 8 números.",
  limite: "Hiciste muchos intentos. Esperá un rato y probá de nuevo.",
  invalido: "Ese código no es correcto o venció. Pedí uno nuevo.",
  bloqueado: "Demasiados intentos con ese código. Pedí uno nuevo.",
  error: "No pudimos hacerlo ahora. Probá de nuevo en un momento.",
};

const field = "min-h-14 w-full rounded-2xl border border-pub-line-dark bg-pub-night-2/60 px-5 text-center text-2xl tracking-widest text-pub-on-night outline-none placeholder:text-pub-on-night-dim/50 focus:border-pub-lime";
const primary = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-pub-lime px-8 text-lg font-semibold text-pub-night transition hover:brightness-95 active:scale-[.98] disabled:opacity-50";

/** Ingreso del paciente: DNI → código que le llega por WhatsApp (o email) → sesión. */
export function LoginForm({ sinCodigo = false }: { sinCodigo?: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState<"dni" | "codigo">("dni");
  const [dni, setDni] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const send = () =>
    start(async () => {
      setError(null);
      if (sinCodigo) {
        const r = await ingresarSoloDni(dni);
        if (r.ok) router.refresh();
        else setError(r.error === "invalido" ? "No encontramos ese DNI entre los socios activos." : ERRORS[r.error]);
        return;
      }
      const r = await solicitarCodigo(dni);
      if (r.ok) setStep("codigo");
      else setError(ERRORS[r.error]);
    });
  const enter = () =>
    start(async () => {
      setError(null);
      const r = await ingresar(dni, code);
      if (r.ok) router.refresh();
      else setError(ERRORS[r.error]);
    });

  return (
    <div className="m-auto w-full space-y-8 text-center">
      <span className="mx-auto grid size-16 place-items-center rounded-full bg-pub-lime text-pub-night"><KeyRound className="size-8" aria-hidden /></span>
      <div className="space-y-2">
        <h1 className="font-pub-serif text-3xl font-semibold">Mi espacio</h1>
        <p className="text-pub-on-night-dim">{step === "dni" ? "Ingresá con tu DNI." : "Te mandamos un código de 6 números. Ingresalo para entrar."}</p>
      </div>
      {step === "dni" ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="space-y-4">
          <input className={field} inputMode="numeric" autoComplete="off" autoFocus placeholder="DNI" aria-label="DNI" value={dni} onChange={(e) => setDni(e.target.value.replace(/\D/g, "").slice(0, 8))} />
          <button type="submit" disabled={pending || dni.length < 7} className={primary}>{pending && <Loader2 className="size-5 animate-spin" aria-hidden />}{sinCodigo ? "Entrar" : "Recibir código"}</button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); enter(); }} className="space-y-4">
          <input className={field} inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="000000" aria-label="Código de 6 números" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          <button type="submit" disabled={pending || code.length !== 6} className={primary}>{pending && <Loader2 className="size-5 animate-spin" aria-hidden />}Entrar</button>
          <button type="button" onClick={() => { setStep("dni"); setCode(""); setError(null); }} className="text-sm text-pub-on-night-dim underline underline-offset-4">Cambiar el DNI o pedir otro código</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {step === "dni" && <p className="text-xs text-pub-on-night-dim">Solo para socios y pacientes dados de alta.</p>}
    </div>
  );
}
