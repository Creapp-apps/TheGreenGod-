"use client";

import { useTransition } from "react";
import { revokeConnectionAction } from "@/app/admin/mcp/actions";
import { END_REASON_LABEL, STATUS_LABEL, fmt, type ConnView } from "./labels";

export function ConnectionTable({ rows, canRevokeOthers }: { rows: ConnView[]; canRevokeOthers: boolean }) {
  const [pending, start] = useTransition();
  if (rows.length === 0) return <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500">Todavía no hay conexiones.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200">
      <table className="min-w-full text-sm">
        <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
          <tr>
            {["Persona", "Asistente", "Estado", "Autorizada", "Último uso", "Pedidos", "Terminó", ""].map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-100">
          {rows.map((r) => {
            const live = r.estado === "activa" || r.estado === "pendiente";
            return (
              <tr key={r.id} className={live ? "" : "text-neutral-500"}>
                <td className="px-3 py-2">{r.mia ? `${r.persona} (vos)` : r.persona}</td>
                <td className="px-3 py-2">
                  {r.etiqueta}
                  {r.inusual ? <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800">Actividad inusual</span> : null}
                  {r.cliente ? <span className="block text-xs text-neutral-400">{r.cliente.slice(0, 40)}</span> : null}
                </td>
                <td className="px-3 py-2">
                  <span className={live ? "rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700" : "rounded-full bg-neutral-100 px-2 py-0.5 text-xs"}>{STATUS_LABEL[r.estado]}</span>
                </td>
                <td className="px-3 py-2">{fmt(r.autorizada)}</td>
                <td className="px-3 py-2">
                  {fmt(r.ultimoUso)}
                  {r.ip ? <span className="block text-xs text-neutral-400">{r.ip}</span> : null}
                </td>
                <td className="px-3 py-2 tabular-nums">{r.pedidos}</td>
                <td className="px-3 py-2">{r.terminada ? `${fmt(r.terminada)} · ${r.motivo ? END_REASON_LABEL[r.motivo] : ""}` : "—"}</td>
                <td className="px-3 py-2 text-right">
                  {live && (r.mia || canRevokeOthers) ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => start(async () => void (await revokeConnectionAction(r.id)))}
                      className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                    >
                      Revocar
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
