"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { crearIncorporacionManual } from "@/app/admin/incorporacion/manual-actions";

const input = "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";
const ERRORS: Record<string, string> = {
  ya_socio: "Esta persona ya es socia.",
  dni_duplicado: "Ya existe un socio con ese DNI.",
  error: "No pudimos crear la ficha. Probá de nuevo.",
};

/** Primer paso de «Nuevo socio»: lo mínimo para abrir la ficha en Incorporación, donde se arma el legajo con documentos y firmas. */
export function NuevoSocioForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "");
    setError(null);
    start(async () => {
      const r = await crearIncorporacionManual({ first_name: v("first_name"), last_name: v("last_name"), dni: v("dni"), phone: v("phone"), email: v("email") });
      if (!r.ok) return setError(r.message ?? ERRORS[r.error] ?? ERRORS.error);
      router.push(`/admin/incorporacion?abrir=${r.cardId}`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <p className="text-sm text-neutral-500">
        Cargá lo básico. Después seguís en Incorporación, igual que con cualquier solicitud: subís los documentos (la IA los lee y completa los datos), generás los enlaces para firmar, armás el legajo y registrás el canon.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1"><span className="text-xs font-medium text-neutral-600">Nombre *</span><input name="first_name" className={input} autoFocus /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-neutral-600">Apellido *</span><input name="last_name" className={input} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-neutral-600">DNI</span><input name="dni" inputMode="numeric" className={input} /></label>
        <label className="block space-y-1"><span className="text-xs font-medium text-neutral-600">Teléfono</span><input name="phone" inputMode="tel" className={input} /></label>
        <label className="block space-y-1 sm:col-span-2"><span className="text-xs font-medium text-neutral-600">Email</span><input name="email" type="email" className={input} /></label>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex justify-end border-t border-neutral-100 pt-4">
        <button type="submit" disabled={pending} className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
          {pending && <Loader2 className="size-4 animate-spin" />}
          Continuar en Incorporación
        </button>
      </div>
    </form>
  );
}
