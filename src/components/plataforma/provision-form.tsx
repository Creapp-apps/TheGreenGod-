"use client";

import { useActionState } from "react";
import { provisionTenantAction } from "@/app/plataforma/(panel)/ong/nueva/actions";
import type { PlanRecord } from "@/lib/platform/admin";
import { Button, Field, inputCls, Notice } from "./ui";

const STEP_LABEL: Record<string, string> = {
  validate: "Validación",
  tenant: "Alta de la ONG",
  branding: "Marca neutra",
  settings: "Ajustes iniciales",
  counters: "Contadores",
  limits: "Plan y topes",
  domain: "Dirección de la ONG",
  president: "Presidente e invitación",
  activate: "Activación",
};

export function ProvisionForm({ plans }: { plans: PlanRecord[] }) {
  const [state, action, pending] = useActionState(provisionTenantAction, undefined);
  const result = state?.ok ? state.result : null;
  return (
    <div className="grid gap-4">
      <form action={action} className="grid gap-3 rounded-xl border border-pub-line bg-white p-4">
        <Field label="Nombre de la ONG">
          <input name="name" required maxLength={80} className={inputCls} />
        </Field>
        <Field label="Dirección (slug)" hint="De 3 a 40 letras minúsculas, números o guiones. No se puede cambiar a la ligera.">
          <input name="slug" required className={inputCls} autoCapitalize="none" />
        </Field>
        <Field label="Razón social (opcional)">
          <input name="legalName" className={inputCls} />
        </Field>
        <Field label="CUIT (opcional)">
          <input name="cuit" className={inputCls} />
        </Field>
        <Field label="Nombre del Presidente">
          <input name="presidentName" required className={inputCls} />
        </Field>
        <Field label="Email del Presidente" hint="Recibe la invitación para elegir su contraseña. Si no la ve, que revise SPAM o PROMOCIONES.">
          <input name="presidentEmail" type="email" required className={inputCls} />
        </Field>
        <Field label="Plan">
          <select name="planId" className={inputCls} defaultValue="">
            <option value="">Plan inicial por defecto</option>
            {plans
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </Field>
        <Notice result={state && !state.ok ? state : undefined} />
        <Button type="submit" disabled={pending}>
          {pending ? "Creando..." : "Crear ONG"}
        </Button>
      </form>
      {result ? (
        <section aria-label="Resultado del alta" className="space-y-3 rounded-xl border border-pub-line bg-white p-4">
          <p role="status" className={`text-sm font-semibold ${result.status === "active" ? "text-emerald-800" : "text-amber-800"}`}>
            {result.status === "active" ? "La ONG quedó activa." : "El alta quedó incompleta: corregí el problema y repetí con los mismos datos para reanudar."}
          </p>
          <ul className="grid gap-1 text-sm">
            {result.steps.map((s) => (
              <li key={s.step} className={s.ok ? "text-pub-ink" : "text-red-700"}>
                {s.ok ? "Listo" : "Falló"}: {STEP_LABEL[s.step] ?? s.step}
              </li>
            ))}
          </ul>
          {result.inviteLink ? (
            <div className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">El correo no salió. Enlace de invitación (se muestra una sola vez, copialo ahora):</p>
              <input readOnly value={result.inviteLink} aria-label="Enlace de invitación" className={inputCls} onFocus={(e) => e.currentTarget.select()} />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
