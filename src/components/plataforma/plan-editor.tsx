"use client";

import { useActionState } from "react";
import { savePlanAction } from "@/app/plataforma/(panel)/planes/actions";
import type { PlanRecord } from "@/lib/platform/admin";
import { Button, Field, inputCls, Notice } from "./ui";

/** Alta (sin `plan`) o edición de un plan. */
export function PlanEditor({ plan }: { plan?: PlanRecord }) {
  const [state, action, pending] = useActionState(savePlanAction, undefined);
  return (
    <form action={action} className="grid gap-2 rounded-xl border border-pub-line bg-white p-4 sm:grid-cols-2">
      {plan ? <input type="hidden" name="id" value={plan.id} /> : null}
      <div className="sm:col-span-2">
        <Field label="Nombre del plan">
          <input name="name" required defaultValue={plan?.name ?? ""} className={inputCls} />
        </Field>
      </div>
      <Field label="Mensajes por mes" hint="Vacío = sin tope">
        <input name="messagesMonth" inputMode="numeric" defaultValue={plan?.messagesMonth ?? ""} className={inputCls} />
      </Field>
      <Field label="Interpretaciones por mes" hint="Vacío = sin tope">
        <input name="nluMonth" inputMode="numeric" defaultValue={plan?.nluMonth ?? ""} className={inputCls} />
      </Field>
      <Field label="Usuarios (staff)" hint="Vacío = sin tope">
        <input name="staffMax" inputMode="numeric" defaultValue={plan?.staffMax ?? ""} className={inputCls} />
      </Field>
      <Field label="Socios activos" hint="Vacío = sin tope">
        <input name="membersMax" inputMode="numeric" defaultValue={plan?.membersMax ?? ""} className={inputCls} />
      </Field>
      <Field label="Almacenamiento (MB)" hint="Vacío = sin tope">
        <input name="storageMb" inputMode="numeric" defaultValue={plan?.storageMb ?? ""} className={inputCls} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-pub-ink">
        <input type="checkbox" name="hardBlock" defaultChecked={plan?.hardBlock ?? false} /> Cortar al llegar al tope
      </label>
      <label className="flex items-center gap-2 text-sm text-pub-ink">
        <input type="checkbox" name="active" defaultChecked={plan?.active ?? true} /> Activo
      </label>
      <div className="sm:col-span-2">
        <Notice result={state} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {plan ? "Guardar plan" : "Crear plan"}
        </Button>
      </div>
    </form>
  );
}
