"use client";

import { useActionState } from "react";
import { resolveAlertAction } from "@/app/plataforma/(panel)/alertas/actions";
import type { PlatformAlert } from "@/lib/platform/alerts";
import { Button, Notice } from "./ui";

const TONE: Record<PlatformAlert["severity"], string> = { info: "bg-sky-50 text-sky-800", warning: "bg-amber-50 text-amber-800", critical: "bg-red-50 text-red-700" };
const SEVERITY: Record<PlatformAlert["severity"], string> = { info: "Info", warning: "Aviso", critical: "Crítica" };

function ResolveForm({ id }: { id: number }) {
  const [state, action, pending] = useActionState(resolveAlertAction, undefined);
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="alertId" value={id} />
      <Button type="submit" disabled={pending}>
        Resolver
      </Button>
      <Notice result={state} />
    </form>
  );
}

export function AlertList({ alerts, canResolve }: { alerts: PlatformAlert[]; canResolve: boolean }) {
  if (alerts.length === 0) return <p className="rounded-xl border border-pub-line bg-white p-6 text-center text-sm text-pub-muted">No hay alertas abiertas.</p>;
  return (
    <ul className="grid gap-3">
      {alerts.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-pub-line bg-white p-4">
          <div className="space-y-1 text-sm">
            <span className={`mr-2 rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[a.severity]}`}>{SEVERITY[a.severity]}</span>
            <span className="font-semibold text-pub-ink">{a.kind}</span>
            <p className="text-xs text-pub-muted">
              {a.count} {a.count === 1 ? "vez" : "veces"} · última: {new Date(a.lastAt).toLocaleString("es-AR")}
              {a.tenantId ? " · " : ""}
              {a.tenantId ? <a className="underline" href={`/plataforma/ong/${a.tenantId}`}>ver ONG</a> : null}
            </p>
          </div>
          {canResolve ? <ResolveForm id={a.id} /> : null}
        </li>
      ))}
    </ul>
  );
}
