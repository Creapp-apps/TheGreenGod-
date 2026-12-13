"use client";

import { useState, useTransition } from "react";
import { approveProposalAction, rejectProposalAction } from "@/app/admin/mcp/actions";
import { fmt } from "./labels";

export type ProposalView = { id: string; resumen: string; estado: "pendiente" | "aprobada" | "rechazada" | "vencida" | "fallida"; creada: string; vence: string; detalle: string | null; nota: string | null };

const ESTADO: Record<ProposalView["estado"], string> = { pendiente: "Esperando tu respuesta", aprobada: "Aprobada y hecha", rechazada: "Rechazada", vencida: "Venció sin respuesta", fallida: "Aprobada pero no se pudo hacer" };
const ERR: Record<string, string> = {
  vencida: "La propuesta venció.",
  ya_decidida: "Ya estaba resuelta.",
  no_es_tuya: "Esta propuesta no es tuya.",
  conexion_terminada: "La conexión del asistente ya terminó: no se hizo nada.",
  sin_permiso: "Tu rol no puede hacer esto.",
  no_encontrada: "No encontramos la propuesta.",
};

export function ProposalsPanel({ rows }: { rows: ProposalView[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const act = (id: string, approve: boolean) =>
    start(async () => {
      const r = await (approve ? approveProposalAction(id) : rejectProposalAction(id));
      setMsg(r.ok ? (r.failed ? "Se aprobó pero la acción no se pudo hacer." : approve ? "Hecho." : "Rechazada.") : (ERR[r.error ?? ""] ?? "No pudimos resolverla."));
    });
  const open = rows.filter((r) => r.estado === "pendiente");
  const past = rows.filter((r) => r.estado !== "pendiente");
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">Aprobaciones{open.length ? ` (${open.length})` : ""}</h2>
      <p className="text-sm text-neutral-600">Tu asistente no cambia nada por su cuenta: te propone el cambio y recién se hace cuando lo aprobás acá. Cada propuesta vence a los 10 minutos.</p>
      {msg ? <p role="status" className="text-sm text-neutral-700">{msg}</p> : null}
      {open.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-500">No hay propuestas esperando.</p>
      ) : (
        <ul className="space-y-2">
          {open.map((r) => (
            <li key={r.id} className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <p className="text-sm font-medium">{r.resumen}</p>
              {r.nota ? (
                <div className="rounded-md border border-neutral-300 bg-white p-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">Texto que escribió el asistente (se guardaría tal cual)</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{r.nota}</p>
                </div>
              ) : null}
              <p className="text-xs text-neutral-500">Vence {fmt(r.vence)}</p>
              <div className="flex gap-2">
                <button type="button" disabled={pending} onClick={() => act(r.id, true)} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                  Aprobar
                </button>
                <button type="button" disabled={pending} onClick={() => act(r.id, false)} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-white disabled:opacity-50">
                  Rechazar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {past.length ? (
        <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-200 text-sm">
          {past.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
              <span>{r.resumen}</span>
              <span className="text-xs text-neutral-500">
                {ESTADO[r.estado]} · {fmt(r.creada)}
                {r.detalle ? ` · ${r.detalle}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
