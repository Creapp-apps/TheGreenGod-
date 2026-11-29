"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { submitAsociacion } from "@/app/(public)/actions";
import { asociacionSchema } from "@/lib/publico/schemas";
import { leadErrorMessage } from "@/lib/publico/lead-messages";

type FormIn = z.input<typeof asociacionSchema>;
type FormOut = z.output<typeof asociacionSchema>;

const field =
  "w-full rounded-md border border-pub-line-dark bg-pub-night px-3 py-2.5 text-base text-pub-on-night placeholder:text-pub-on-night-dim/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime aria-[invalid=true]:border-red-500";
const labelCls = "mb-1 block text-sm font-medium text-pub-on-night";
const errCls = "mt-1 text-sm text-red-400";

const ASOCIACION_SUCCESS =
  "¡Listo! Recibimos tu solicitud de asociación. Te contactamos a la brevedad para avanzar con el alta.";

export function AsociacionForm() {
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(asociacionSchema),
    shouldFocusError: true,
  });

  async function onSubmit(values: FormOut) {
    setServerError(null);
    try {
      const res = await submitAsociacion(values);
      if (res.ok) setDone(true);
      else setServerError(leadErrorMessage(res.error));
    } catch {
      setServerError(leadErrorMessage("error"));
    }
  }

  if (done) {
    return (
      <p
        role="status"
        className="rounded-md border border-pub-lime bg-pub-night-2 p-5 text-base font-medium text-pub-on-night"
      >
        {ASOCIACION_SUCCESS}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          No completar este campo
          <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="as-nombre" className={labelCls}>Nombre</label>
          <input id="as-nombre" autoComplete="given-name" className={field}
            aria-invalid={errors.nombre ? true : undefined}
            aria-describedby={errors.nombre ? "as-nombre-err" : undefined} {...register("nombre")} />
          {errors.nombre && <p id="as-nombre-err" className={errCls}>{errors.nombre.message}</p>}
        </div>
        <div>
          <label htmlFor="as-apellido" className={labelCls}>Apellido</label>
          <input id="as-apellido" autoComplete="family-name" className={field}
            aria-invalid={errors.apellido ? true : undefined}
            aria-describedby={errors.apellido ? "as-apellido-err" : undefined} {...register("apellido")} />
          {errors.apellido && <p id="as-apellido-err" className={errCls}>{errors.apellido.message}</p>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="as-edad" className={labelCls}>Edad</label>
          <input id="as-edad" type="number" inputMode="numeric" className={field}
            aria-invalid={errors.edad ? true : undefined}
            aria-describedby={errors.edad ? "as-edad-err" : undefined} {...register("edad")} />
          {errors.edad && <p id="as-edad-err" className={errCls}>{errors.edad.message}</p>}
        </div>
        <div>
          <label htmlFor="as-dni" className={labelCls}>DNI</label>
          <input id="as-dni" inputMode="numeric" className={field}
            aria-invalid={errors.dni ? true : undefined}
            aria-describedby={errors.dni ? "as-dni-err" : undefined} {...register("dni")} />
          {errors.dni && <p id="as-dni-err" className={errCls}>{errors.dni.message}</p>}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="as-telefono" className={labelCls}>Teléfono</label>
          <input id="as-telefono" type="tel" autoComplete="tel" className={field}
            aria-invalid={errors.telefono ? true : undefined}
            aria-describedby={errors.telefono ? "as-telefono-err" : undefined} {...register("telefono")} />
          {errors.telefono && <p id="as-telefono-err" className={errCls}>{errors.telefono.message}</p>}
        </div>
        <div>
          <label htmlFor="as-email" className={labelCls}>Email</label>
          <input id="as-email" type="email" autoComplete="email" className={field}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "as-email-err" : undefined} {...register("email")} />
          {errors.email && <p id="as-email-err" className={errCls}>{errors.email.message}</p>}
        </div>
      </div>

      <fieldset className="rounded-md border border-pub-line-dark p-4">
        <legend className="px-1 text-sm font-semibold text-pub-lime">Datos de tu REPROCANN</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="as-codigo" className={labelCls}>Código de vinculación</label>
            <input id="as-codigo" className={field}
              aria-invalid={errors.codigo_vinculacion ? true : undefined}
              aria-describedby={errors.codigo_vinculacion ? "as-codigo-err" : undefined} {...register("codigo_vinculacion")} />
            {errors.codigo_vinculacion && <p id="as-codigo-err" className={errCls}>{errors.codigo_vinculacion.message}</p>}
          </div>
          <div>
            <label htmlFor="as-tramite" className={labelCls}>Número de trámite</label>
            <input id="as-tramite" className={field}
              aria-invalid={errors.numero_tramite ? true : undefined}
              aria-describedby={errors.numero_tramite ? "as-tramite-err" : undefined} {...register("numero_tramite")} />
            {errors.numero_tramite && <p id="as-tramite-err" className={errCls}>{errors.numero_tramite.message}</p>}
          </div>
        </div>
      </fieldset>

      <div>
        <div className="flex items-start gap-3">
          <input id="as-consent" type="checkbox" className="mt-1 size-5 shrink-0 accent-pub-lime"
            aria-invalid={errors.consentimiento ? true : undefined}
            aria-describedby={errors.consentimiento ? "as-consent-err" : undefined} {...register("consentimiento")} />
          <label htmlFor="as-consent" className="text-sm leading-relaxed text-pub-on-night-dim">
            Acepto que The Green God guarde mis datos para gestionar mi asociación, de acuerdo con la
            Ley 25.326 de Protección de Datos Personales. Más información en la{" "}
            <a href="/privacidad" className="font-medium text-pub-lime underline underline-offset-2">
              política de privacidad
            </a>.
          </label>
        </div>
        {errors.consentimiento && <p id="as-consent-err" className={errCls}>{errors.consentimiento.message}</p>}
      </div>

      {serverError && (
        <p role="alert" className="rounded-md border border-red-500 bg-red-950/40 p-3 text-sm text-red-300">
          {serverError}
        </p>
      )}

      <button type="submit" disabled={isSubmitting}
        className="inline-flex min-h-11 items-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-60">
        {isSubmitting ? "Enviando…" : "Enviar solicitud de asociación"}
      </button>
    </form>
  );
}
