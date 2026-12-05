"use client";

import { useActionState, useState } from "react";
import { assignPlanAction, changeStatusAction, exportTenantAction, resyncBansAction, setLimitsAction } from "@/app/plataforma/(panel)/ong/[id]/actions";
import type { PlanRecord, TenantDetail } from "@/lib/platform/admin";
import { Button, Field, inputCls, Notice, Section } from "./ui";

const TRANSITIONS: Record<string, Array<{ to: "active" | "suspended" | "cancelled"; label: string; danger?: boolean }>> = {
  active: [
    { to: "suspended", label: "Suspender" },
    { to: "cancelled", label: "Cancelar", danger: true },
  ],
  suspended: [
    { to: "active", label: "Reactivar" },
    { to: "cancelled", label: "Cancelar", danger: true },
  ],
  // solo mientras purge_after no venció (ver StatusControls)
  cancelled: [{ to: "active", label: "Reactivar" }],
};

function StatusForm({ tenant, to, label, danger }: { tenant: TenantDetail; to: "active" | "suspended" | "cancelled"; label: string; danger?: boolean }) {
  const [state, action, pending] = useActionState(changeStatusAction, undefined);
  return (
    <form action={action} className="grid gap-2 rounded-xl border border-pub-line p-3">
      <input type="hidden" name="tenantId" value={tenant.id} />
      <input type="hidden" name="to" value={to} />
      <Field label="Motivo (obligatorio, queda en la auditoría)">
        <textarea name="reason" required minLength={10} rows={2} className={`${inputCls} py-2`} />
      </Field>
      <Field label={`Para confirmar, escribí la dirección: ${tenant.slug}`}>
        <input name="confirmSlug" required autoComplete="off" className={inputCls} />
      </Field>
      {to === "cancelled" ? (
        <Field label="Días de retención antes de borrar los datos (30 a 365)">
          <input name="retentionDays" type="number" min={30} max={365} step={1} defaultValue={90} required className={inputCls} />
        </Field>
      ) : null}
      <Notice result={state} />
      <Button type="submit" danger={danger} disabled={pending}>
        {label}
      </Button>
    </form>
  );
}

function PlanForm({ tenant, plans }: { tenant: TenantDetail; plans: PlanRecord[] }) {
  const [state, action, pending] = useActionState(assignPlanAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tenantId" value={tenant.id} />
      <div className="min-w-48 flex-1">
        <Field label="Asignar plan (copia sus topes a la ONG)">
          <select name="planId" defaultValue={tenant.plan?.id ?? ""} className={inputCls}>
            {plans
              .filter((p) => p.active)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </Field>
      </div>
      <Button type="submit" disabled={pending}>
        Asignar
      </Button>
      <div className="w-full">
        <Notice result={state} />
      </div>
    </form>
  );
}

function LimitsForm({ tenant }: { tenant: TenantDetail }) {
  const [state, action, pending] = useActionState(setLimitsAction, undefined);
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-2">
      <input type="hidden" name="tenantId" value={tenant.id} />
      <Field label="Mensajes por mes" hint="Vacío = sin tope">
        <input name="messagesMonth" inputMode="numeric" defaultValue={tenant.limits?.messagesMonth ?? ""} className={inputCls} />
      </Field>
      <Field label="Interpretaciones por mes" hint="Vacío = sin tope">
        <input name="nluMonth" inputMode="numeric" defaultValue={tenant.limits?.nluMonth ?? ""} className={inputCls} />
      </Field>
      <Field label="Usuarios (staff)" hint="Vacío = sin tope">
        <input name="staffMax" inputMode="numeric" defaultValue={tenant.limits?.staffMax ?? ""} className={inputCls} />
      </Field>
      <Field label="Socios activos" hint="Vacío = sin tope">
        <input name="membersMax" inputMode="numeric" defaultValue={tenant.limits?.membersMax ?? ""} className={inputCls} />
      </Field>
      <Field label="Almacenamiento (MB)" hint="Vacío = sin tope">
        <input name="storageMb" inputMode="numeric" defaultValue={tenant.limits?.storageMb ?? ""} className={inputCls} />
      </Field>
      <label className="flex items-center gap-2 text-sm text-pub-ink sm:col-span-2">
        <input type="checkbox" name="hardBlock" defaultChecked={tenant.limits?.hardBlock ?? false} /> Cortar el servicio al llegar al tope
      </label>
      <div className="sm:col-span-2">
        <Notice result={state} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          Guardar topes propios
        </Button>
      </div>
    </form>
  );
}

function ExportForm({ tenant }: { tenant: TenantDetail }) {
  const [state, action, pending] = useActionState(exportTenantAction, undefined);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="tenantId" value={tenant.id} />
      <p className="text-sm text-pub-muted">Genera ZIPs de hasta 100 MB con las tablas y los archivos de la ONG (sin secretos), hasta 1 GB en total. Los enlaces duran 24 horas.</p>
      <Button type="submit" disabled={pending}>
        {pending ? "Exportando..." : "Exportar datos"}
      </Button>
      <Notice result={state} />
      {state?.ok && state.urls?.length ? (
        <div className="break-all rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Se muestra una sola vez:
          <ul className="mt-1 grid gap-1">
            {state.urls.map((u, i) => (
              <li key={u}>
                <a href={u} className="font-semibold underline" rel="noreferrer">
                  {state.urls!.length === 1 ? "descargar exportación" : `descargar parte ${i + 1} de ${state.urls!.length}`}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </form>
  );
}

function ResyncForm({ tenant }: { tenant: TenantDetail }) {
  const [state, action, pending] = useActionState(resyncBansAction, undefined);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="tenantId" value={tenant.id} />
      <Button type="submit" disabled={pending}>
        Reintentar bloqueo de sesiones
      </Button>
      <Notice result={state} />
    </form>
  );
}

/** Controles de escritura de una ONG. `canWrite` (tenants:write) lo decide el servidor; sin él no se renderiza nada. */
export function TenantControls({ tenant, plans, canWrite }: { tenant: TenantDetail; plans: PlanRecord[]; canWrite: boolean }) {
  const [now] = useState(() => Date.now());
  if (!canWrite) return null;
  // una cancelada solo se puede reactivar mientras no venció su plazo de retención
  const canRestore = tenant.status !== "cancelled" || (!!tenant.purgeAfter && new Date(tenant.purgeAfter).getTime() > now);
  const transitions = canRestore ? (TRANSITIONS[tenant.status] ?? []) : [];
  return (
    <>
      {transitions.length > 0 ? (
        <Section title="Estado de la ONG">
          <div className="grid gap-3">
            {transitions.map((t) => (
              <StatusForm key={t.to} tenant={tenant} {...t} />
            ))}
          </div>
        </Section>
      ) : null}
      <Section title="Plan y topes propios">
        <PlanForm tenant={tenant} plans={plans} />
        <LimitsForm tenant={tenant} />
      </Section>
      <Section title="Exportar">
        <ExportForm tenant={tenant} />
      </Section>
      <Section title="Sesiones">
        <ResyncForm tenant={tenant} />
      </Section>
    </>
  );
}
