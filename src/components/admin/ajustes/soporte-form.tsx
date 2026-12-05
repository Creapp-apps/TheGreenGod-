"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { revokeSupportGrantAction, setSupportEnabledAction, type SupportActionResult } from "@/app/admin/ajustes/soporte/actions";
import { NOT_FOUND, REVOKE_NOT_FOUND, SUPPORT_NEVER, SUPPORT_SEES } from "@/app/admin/ajustes/soporte/messages";

export type GrantView = { id: string; admin: string; reason: string; grantedAt: string; expiresAt: string; state: "active" | "expired" | "revoked" };

const STATE_TEXT: Record<GrantView["state"], string> = { active: "Vigente", expired: "Vencido", revoked: "Revocado" };
const fmt = (iso: string) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso));
const btn =
  "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600";

export function SoporteForm({ enabled, grants }: { enabled: boolean; grants: GrantView[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const run = (fn: () => Promise<SupportActionResult>, okText: string) =>
    startTransition(async () => {
      setMessage(null);
      const r = await fn();
      if (r.ok) {
        setMessage({ kind: "ok", text: okText });
        router.refresh();
      } else setMessage({ kind: "error", text: r.error === NOT_FOUND ? REVOKE_NOT_FOUND : r.error });
    });

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-neutral-200 bg-white p-4">
        <p className="text-sm font-medium">
          Acceso de soporte: <span className={enabled ? "text-emerald-700" : "text-neutral-500"}>{enabled ? "habilitado" : "deshabilitado"}</span>
        </p>
        <div className="text-sm text-neutral-600">
          <p className="font-medium text-neutral-800">Qué ve soporte mientras dura un acceso:</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {SUPPORT_SEES.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="mt-2 font-medium text-neutral-800">{SUPPORT_NEVER}</p>
        </div>
        <button
          type="button"
          className={btn}
          disabled={pending}
          onClick={() => run(() => setSupportEnabledAction(!enabled), enabled ? "Soporte deshabilitado: se revocaron los accesos vigentes." : "Soporte habilitado.")}
        >
          {enabled ? "Deshabilitar soporte" : "Habilitar soporte"}
        </button>
        {message ? (
          <p role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-700" : "text-emerald-700"}`}>
            {message.text}
          </p>
        ) : null}
      </section>

      <section className="space-y-2 rounded-xl border border-neutral-200 bg-white p-4">
        <h3 className="text-sm font-semibold">Accesos de soporte</h3>
        {grants.length === 0 ? (
          <p className="text-sm text-neutral-500">Todavía no hubo accesos.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {grants.map((g) => (
              <li key={g.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="font-medium">
                    {g.admin} · {STATE_TEXT[g.state]}
                  </p>
                  <p className="text-neutral-600">Motivo: {g.reason}</p>
                  <p className="text-xs text-neutral-500">
                    Desde {fmt(g.grantedAt)} hasta {fmt(g.expiresAt)}
                  </p>
                </div>
                {g.state === "active" ? (
                  <button type="button" className={btn} disabled={pending} onClick={() => run(() => revokeSupportGrantAction(g.id), "Acceso revocado.")}>
                    Revocar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
