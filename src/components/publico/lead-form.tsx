"use client";

import { useBrandIdentity } from "@/components/brand/brand-identity";
import { useState } from "react";
import { Check } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { submitLead } from "@/app/(public)/actions";
import { leadFormSchema } from "@/lib/publico/schemas";
import { ConsultaBot } from "@/components/publico/consulta-bot";
import { PhoneField } from "@/components/publico/phone-field";
import { LEAD_SUCCESS, leadErrorMessage } from "@/lib/publico/lead-messages";

type FormIn = z.input<typeof leadFormSchema>;
type FormOut = z.output<typeof leadFormSchema>;

const field =
  "w-full max-md:min-h-[50px] max-md:rounded-xl max-md:px-4 max-md:text-left max-md:font-medium rounded-md border border-pub-line-dark bg-pub-night px-3 py-2.5 text-base text-pub-on-night placeholder:text-pub-on-night-dim/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime aria-[invalid=true]:border-red-500";
const labelCls = "mb-1 block max-md:px-1 max-md:text-left text-sm font-medium text-pub-on-night";
const errCls = "mt-1 max-md:px-1 max-md:text-left text-sm text-red-400";

const MOTIVOS = [
  { value: "asociarme", label: "Quiero asociarme" },
  { value: "socio", label: "Ya soy socio y tengo una consulta" },
  { value: "otra", label: "Tengo otra consulta concreta" },
] as const;

/** Despliega/pliega su contenido con transición de alto y opacidad; cerrado queda inerte (sin foco ni lectores). */
function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div
      inert={!open}
      aria-hidden={!open}
      className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(.22,1,.36,1)] motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
    >
      <div className="min-h-0 overflow-hidden"><div className="pt-4">{children}</div></div>
    </div>
  );
}

export function LeadForm() {
  const brand = useBrandIdentity();
  const [done, setDone] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(leadFormSchema),
    shouldFocusError: true,
    defaultValues: {
      motivo: undefined,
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
      else setServerError(leadErrorMessage(res.error, res.retryAfter));
    } catch {
      setServerError(leadErrorMessage("error"));
    }
  }

  const motivo = watch("motivo");

  if (done) {
    return (
      <p
        role="status"
        className="rounded-md border border-pub-lime bg-pub-night-2 p-5 text-base font-medium text-pub-on-night"
      >
        {LEAD_SUCCESS}
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="text-center max-md:text-left">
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

      <fieldset>
        <legend className={labelCls}>¿Qué necesitás?</legend>
        <div className="grid gap-2 text-left">
          {MOTIVOS.map((m) => (
            <label key={m.value} className="flex cursor-pointer items-center gap-3 rounded-md border border-pub-line-dark px-3 py-2.5 text-base text-pub-on-night has-[:checked]:border-pub-lime has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-pub-lime">
              <input type="radio" value={m.value} className="accent-pub-lime" {...register("motivo")} />
              {m.label}
            </label>
          ))}
        </div>
        {errors.motivo && <p className={errCls}>{errors.motivo.message}</p>}
      </fieldset>

      <Reveal open={motivo === "asociarme"}>
        <div className="rounded-md border border-pub-lime bg-pub-night-2 p-5 text-left">
          <p className="text-base font-medium text-pub-on-night">
            Para asociarte completá la solicitud: ahí cargás tus datos y documentos y avanzamos con tu trámite.
          </p>
          <a href="/asociarme" className="mt-4 inline-flex min-h-11 items-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
            Completar la solicitud
          </a>
        </div>
      </Reveal>

      <Reveal open={motivo === "socio"}>
        <p role="status" className="rounded-md border border-pub-lime bg-pub-night-2 p-5 text-left text-base font-medium text-pub-on-night">
          ¡Perfecto! Comunicate con uno de nuestros miembros del equipo, que te estará respondiendo a la brevedad.
        </p>
      </Reveal>

      <Reveal open={motivo === "otra"}>
      <ConsultaBot onNoAnswer={() => setShowForm(true)} />
      </Reveal>

      <Reveal open={motivo === "otra" && showForm}>
      <div className="space-y-4">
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

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="lead-telefono" className={labelCls}>
            Teléfono
          </label>
          <PhoneField
            id="lead-telefono"
            tone="night"
            invalid={!!errors.telefono}
            describedBy={errors.telefono ? "lead-telefono-err" : "lead-contacto-hint"}
            onValue={(v) => setValue("telefono", v, { shouldValidate: !!errors.telefono })}
          />
          <input type="hidden" {...register("telefono")} />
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
      <p id="lead-contacto-hint" className="-mt-2 text-sm text-pub-on-night-dim">
        Alcanza con un teléfono o un email.
      </p>

      <div>
        <label htmlFor="lead-mensaje" className={labelCls}>
          Tu consulta
        </label>
        <textarea
          id="lead-mensaje"
          rows={4}
          className={field}
          placeholder="Contanos con detalle qué querés saber."
          aria-invalid={errors.mensaje ? true : undefined}
          aria-describedby={errors.mensaje ? "lead-mensaje-err" : undefined}
          {...register("mensaje")}
        />
        {errors.mensaje && (
          <p id="lead-mensaje-err" className={errCls}>
            {errors.mensaje.message}
          </p>
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <label className="flex max-w-md cursor-pointer items-start gap-3 text-left">
          <input
            id="lead-consent"
            type="checkbox"
            className="peer sr-only"
            aria-invalid={errors.consentimiento ? true : undefined}
            aria-describedby={errors.consentimiento ? "lead-consent-err" : undefined}
            {...register("consentimiento")}
          />
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border-2 border-pub-line-dark bg-pub-night text-pub-night transition peer-checked:border-pub-lime peer-checked:bg-pub-lime peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-pub-lime peer-aria-[invalid=true]:border-red-500">
            <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
          </span>
          <span className="text-sm leading-relaxed text-pub-on-night-dim">
            Acepto que {brand.name} guarde mis datos para contactarme por esta consulta, de
            acuerdo con la Ley 25.326 de Protección de Datos Personales. Puedo pedir su acceso,
            corrección o eliminación cuando quiera. Más información en la{" "}
            <a href="/privacidad" className="font-medium text-pub-lime underline underline-offset-2">
              política de privacidad
            </a>
            .
          </span>
        </label>
        {errors.consentimiento && (
          <p id="lead-consent-err" className={errCls}>
            {errors.consentimiento.message}
          </p>
        )}
      </div>

      {serverError && (
        <p role="alert" className="rounded-md border border-red-500 bg-red-950/40 p-3 text-sm text-red-300">
          {serverError}
        </p>
      )}

      <div className="flex justify-center">
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-11 items-center rounded-md max-md:w-full max-md:min-h-[51px] max-md:justify-center max-md:rounded-full max-md:px-8 max-md:text-base bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime disabled:opacity-60"
        >
          {isSubmitting ? "Enviando…" : "Enviar consulta"}
        </button>
      </div>
      </div>
      </Reveal>
    </form>
  );
}
