"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { submitLead } from "@/app/(public)/actions";
import { leadFormSchema } from "@/lib/publico/schemas";
import { LEAD_SUCCESS, leadErrorMessage } from "@/lib/publico/lead-messages";

type FormIn = z.input<typeof leadFormSchema>;
type FormOut = z.output<typeof leadFormSchema>;

const field =
  "w-full rounded-md border border-pub-line bg-white px-3 py-2.5 text-base text-pub-ink placeholder:text-pub-muted/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-green-700 aria-[invalid=true]:border-red-700";
const labelCls = "mb-1 block text-sm font-medium text-pub-ink";
const errCls = "mt-1 text-sm text-red-800";

export function LeadForm() {
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(leadFormSchema),
    shouldFocusError: true,
    defaultValues: {
      nombre: "",
      telefono: "",
      email: "",
      mensaje: "",
      website: "",
    },
  });

  async function onSubmit(values: FormOut) {
    setServerError(null);
    try {
      const res = await submitLead(values);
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
        className="rounded-md border border-pub-green-600 bg-pub-green-100 p-5 text-base font-medium text-pub-green-800"
      >
        {LEAD_SUCCESS}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
      {/* Honeypot: fuera de pantalla pero presente, para que los bots lo completen. */}
      <div
        aria-hidden="true"
        className="absolute -left-[9999px] h-px w-px overflow-hidden"
        data-testid="lead-honeypot"
      >
        <label>
          No completar este campo
          <input type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
        </label>
      </div>

      <div>
        <label htmlFor="lead-nombre" className={labelCls}>
          Nombre y apellido
        </label>
        <input
          id="lead-nombre"
          autoComplete="name"
          className={field}
          aria-invalid={errors.nombre ? true : undefined}
          aria-describedby={errors.nombre ? "lead-nombre-err" : undefined}
          {...register("nombre")}
        />
        {errors.nombre && (
          <p id="lead-nombre-err" className={errCls}>
            {errors.nombre.message}
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="lead-telefono" className={labelCls}>
            Teléfono
          </label>
          <input
            id="lead-telefono"
            type="tel"
            autoComplete="tel"
            className={field}
            aria-invalid={errors.telefono ? true : undefined}
            aria-describedby={
              errors.telefono ? "lead-telefono-err" : "lead-contacto-hint"
            }
            {...register("telefono")}
          />
          {errors.telefono && (
            <p id="lead-telefono-err" className={errCls}>
              {errors.telefono.message}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="lead-email" className={labelCls}>
            Email
          </label>
          <input
            id="lead-email"
            type="email"
            autoComplete="email"
            className={field}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "lead-email-err" : "lead-contacto-hint"}
            {...register("email")}
          />
          {errors.email && (
            <p id="lead-email-err" className={errCls}>
              {errors.email.message}
            </p>
          )}
        </div>
      </div>
      <p id="lead-contacto-hint" className="-mt-2 text-sm text-pub-muted">
        Alcanza con un teléfono o un email.
      </p>

      <div>
        <label htmlFor="lead-mensaje" className={labelCls}>
          Mensaje <span className="font-normal text-pub-muted">(opcional)</span>
        </label>
        <textarea
          id="lead-mensaje"
          rows={4}
          className={field}
          {...register("mensaje")}
        />
      </div>

      <div>
        <div className="flex items-start gap-3">
          <input
            id="lead-consent"
            type="checkbox"
            className="mt-1 size-5 shrink-0 accent-pub-green-700"
            aria-invalid={errors.consentimiento ? true : undefined}
            aria-describedby={
              errors.consentimiento ? "lead-consent-err" : undefined
            }
            {...register("consentimiento")}
          />
          <label htmlFor="lead-consent" className="text-sm leading-relaxed text-pub-ink">
            Acepto que The Green God guarde mis datos para contactarme por esta consulta, de
            acuerdo con la Ley 25.326 de Protección de Datos Personales. Puedo pedir su acceso,
            corrección o eliminación cuando quiera. Más información en la{" "}
            <a href="/privacidad" className="font-medium text-pub-green-700 underline underline-offset-2">
              política de privacidad
            </a>
            .
          </label>
        </div>
        {errors.consentimiento && (
          <p id="lead-consent-err" className={errCls}>
            {errors.consentimiento.message}
          </p>
        )}
      </div>

      {serverError && (
        <p role="alert" className="rounded-md border border-red-700 bg-red-50 p-3 text-sm text-red-900">
          {serverError}
        </p>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex min-h-11 items-center rounded-md bg-pub-green-700 px-6 text-base font-semibold text-white hover:bg-pub-green-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700 disabled:opacity-60"
      >
        {isSubmitting ? "Enviando…" : "Enviar consulta"}
      </button>
    </form>
  );
}
