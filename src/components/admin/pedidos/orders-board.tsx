"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ExternalLink, FileText, Loader2 } from "lucide-react";
import { cambiarEstado, comprobanteUrl, type AdminOrder } from "@/app/admin/pedidos/actions";
import { PROOF_FLAG_LABEL } from "@/lib/paciente/proof-flag";
import { channelFor, METHOD_LABEL, methodsFor, type PaymentMethod } from "@/lib/finanzas/ledger";
import type { AccountOption } from "@/lib/finanzas/ledger-db";
import { formatGrams, formatMoney, nextStatuses, STATUS_LABEL, type OrderStatus } from "@/lib/paciente/orders";

const TONE: Record<OrderStatus, string> = {
  borrador: "bg-neutral-100 text-neutral-700",
  pago_por_verificar: "bg-amber-100 text-amber-800",
  pago_verificado: "bg-sky-100 text-sky-800",
  preparado: "bg-violet-100 text-violet-800",
  en_camino: "bg-indigo-100 text-indigo-800",
  entregado: "bg-emerald-100 text-emerald-800",
  rechazado: "bg-red-100 text-red-700",
};
const ACTION: Partial<Record<OrderStatus, string>> = { pago_verificado: "Pago verificado", preparado: "Marcar preparado", en_camino: "Marcar en camino", entregado: "Marcar entregado", rechazado: "Rechazar" };
const ERRORS: Record<string, string> = { no_permitido: "Ese cambio ya no se puede hacer: actualizá la lista.", motivo: "Escribí el motivo del rechazo.", cobro: "Elegí la caja y el medio de pago: no coinciden con la forma de entrega del pedido.", error: "No se pudo guardar. Probá de nuevo." };

const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "—");

const whenDay = (iso: string) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short" }).format(new Date(iso));

/** Cajas que corresponden al medio: lo que entra por transferencia va a una caja digital; lo cobrado en la sede, a una de sede. */
const accountsFor = (accounts: AccountOption[], method: PaymentMethod) => accounts.filter((a) => a.channel === null || a.channel === channelFor(method));

export function OrdersBoard({ orders, accounts, lastAccountId }: { orders: AdminOrder[]; accounts: AccountOption[]; lastAccountId: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(orders.find((o) => o.status === "pago_por_verificar")?.id ?? null);
  const [filter, setFilter] = useState<"activos" | "todos">("activos");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [cobros, setCobros] = useState<Record<string, { accountId?: string; method?: PaymentMethod }>>({});

  /** Medio y caja efectivos de un pedido: lo elegido, o el primero permitido y la última caja usada si corresponde. */
  const cobroOf = (o: AdminOrder): { method: PaymentMethod; accountId: string } => {
    const methods = methodsFor(o.delivery, o.hasProof);
    const method = cobros[o.id]?.method && methods.includes(cobros[o.id]!.method!) ? cobros[o.id]!.method! : methods[0];
    const options = accountsFor(accounts, method);
    const chosen = cobros[o.id]?.accountId;
    const accountId = options.find((a) => a.id === chosen)?.id ?? options.find((a) => a.id === lastAccountId)?.id ?? options[0]?.id ?? "";
    return { method, accountId };
  };

  const shown = filter === "todos" ? orders : orders.filter((o) => o.status !== "entregado" && o.status !== "rechazado");

  const change = (o: AdminOrder, to: OrderStatus) =>
    start(async () => {
      setError(null);
      const r = await cambiarEstado(o.id, to, to === "rechazado" ? reason : undefined, to === "pago_verificado" ? cobroOf(o) : undefined);
      if (r.ok) { setReason(""); router.refresh(); } else setError(ERRORS[r.error ?? "error"]);
    });

  const proof = (id: string) =>
    start(async () => {
      const r = await comprobanteUrl(id);
      if (r.ok) window.open(r.url, "_blank", "noopener");
      else setError("No se pudo abrir el comprobante.");
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Pedidos</h1>
          <p className="text-sm text-neutral-500">Pedidos de dispensa que hacen los pacientes desde su portal.</p>
        </div>
        <div className="flex rounded-md border border-neutral-200 p-0.5 text-sm">
          {(["activos", "todos"] as const).map((f) => (
            <button key={f} type="button" onClick={() => setFilter(f)} className={`rounded px-3 py-1.5 ${filter === f ? "bg-neutral-900 text-white" : "text-neutral-600"}`}>{f === "activos" ? "En curso" : "Todos"}</button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-12 text-center text-sm text-neutral-500">No hay pedidos {filter === "activos" ? "en curso" : "todavía"}.</p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
          {shown.map((o) => {
            const isOpen = open === o.id;
            return (
              <li key={o.id}>
                <button type="button" onClick={() => setOpen(isOpen ? null : o.id)} aria-expanded={isOpen} className="flex w-full flex-wrap items-center gap-3 p-4 text-left">
                  <span className="font-mono text-sm text-neutral-500">{o.number}</span>
                  <span className="min-w-0 flex-1 font-medium">{o.patient}<span className="ml-2 text-sm font-normal text-neutral-500">DNI {o.dni}</span><span className="mt-0.5 block text-xs font-normal text-neutral-500">Último pago: {o.lastPaidAt ? whenDay(o.lastPaidAt) : "primer pedido"}</span></span>
                  <span className="font-semibold">{formatMoney(o.total)}</span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE[o.status]}`}>{STATUS_LABEL[o.status]}</span>
                  <span className="text-sm text-neutral-500">{when(o.submittedAt)}</span>
                  <ChevronDown className={`size-4 text-neutral-400 transition-transform duration-300 ${isOpen ? "rotate-180" : ""}`} aria-hidden />
                </button>
                <AnimatePresence initial={false}>
                {isOpen && (
                  <motion.div
                    key="detalle"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ height: { type: "spring", stiffness: 260, damping: 32 }, opacity: { duration: 0.25 } }}
                    className="overflow-hidden"
                  >
                  <div className="space-y-4 border-t border-neutral-100 bg-neutral-50/60 p-4">
                    <table className="w-full text-sm">
                      <tbody>
                        {o.items.map((i) => (
                          <tr key={i.name} className="border-b border-neutral-200 last:border-0">
                            <td className="py-2 font-medium">{i.name}</td>
                            <td className="py-2 text-neutral-600">{o.plan ? formatGrams(i.quantity) : `${formatGrams(i.quantity)} × ${formatMoney(i.unitPrice)}`}</td>
                            <td className="py-2 text-right font-semibold">{o.plan ? "" : formatMoney(i.quantity * i.unitPrice)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {o.plan && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><b>Plan {o.plan.nombre}</b> · {formatGrams(o.plan.gramos)} al mes · cuota {formatMoney(o.total)}</p>}
                    <p className={`rounded-md px-3 py-2 text-sm ${o.delivery === "envio" ? "bg-sky-50 text-sky-900" : "bg-neutral-100 text-neutral-700"}`}>
                      {o.delivery === "envio" ? <><b>Envío a domicilio</b> (pago por adelantado){o.deliveryAddress ? `: ${o.deliveryAddress}` : ""}</> : <><b>Retiro en la sede.</b> Coordinar el retiro con el paciente.</>}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <a href={`/admin/pedidos/${o.id}/orden`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-100"><FileText className="size-4" aria-hidden />Orden (PDF)</a>
                      {o.hasProof && <button type="button" disabled={pending} onClick={() => proof(o.id)} className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm hover:bg-neutral-100"><ExternalLink className="size-4" aria-hidden />Ver comprobante{o.proofName ? ` (${o.proofName})` : ""}</button>}
                    </div>
                    {o.proofFlag && (
                      <p className={`rounded-md px-3 py-2 text-sm ${o.proofFlag.destino === "coincide" && o.proofFlag.monto !== "distinto" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
                        Revisión automática: {PROOF_FLAG_LABEL[o.proofFlag.destino]} · {o.proofFlag.monto === "coincide" ? "monto coincide" : o.proofFlag.monto === "distinto" ? `monto distinto${o.proofFlag.leido ? ` (leído ${o.proofFlag.leido})` : ""}` : "monto no leído"}. Confirmá igual que la plata esté acreditada.
                      </p>
                    )}
                    {o.rejectReason && <p className="text-sm text-red-700">Motivo del rechazo: {o.rejectReason}</p>}
                    {nextStatuses(o.status).length > 0 && (
                      <div className="space-y-2">
                        {nextStatuses(o.status).includes("pago_verificado") && (
                          <div className="grid gap-2 rounded-md border border-neutral-200 bg-white p-3 sm:grid-cols-2">
                            <label className="text-xs font-medium text-neutral-600">
                              Cómo se cobró
                              <select value={cobroOf(o).method} onChange={(e) => setCobros((c) => ({ ...c, [o.id]: { method: e.target.value as PaymentMethod } }))} className="mt-1 h-10 w-full rounded-md border border-neutral-300 px-2 text-sm font-normal">
                                {methodsFor(o.delivery, o.hasProof).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                              </select>
                            </label>
                            <label className="text-xs font-medium text-neutral-600">
                              Caja donde entró
                              <select value={cobroOf(o).accountId} onChange={(e) => setCobros((c) => ({ ...c, [o.id]: { ...c[o.id], accountId: e.target.value } }))} className="mt-1 h-10 w-full rounded-md border border-neutral-300 px-2 text-sm font-normal">
                                {accountsFor(accounts, cobroOf(o).method).length === 0 && <option value="">No hay cajas para este medio (creá una en Contable → Cuentas)</option>}
                                {accountsFor(accounts, cobroOf(o).method).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                              </select>
                            </label>
                          </div>
                        )}
                        {nextStatuses(o.status).includes("rechazado") && <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo (solo si lo rechazás)" className="w-full rounded-md border border-neutral-300 px-3 py-2 text-sm" />}
                        <div className="flex flex-wrap gap-2">
                          {nextStatuses(o.status).map((to) => (
                            <button key={to} type="button" disabled={pending} onClick={() => change(o, to)} className={`inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium ${to === "rechazado" ? "border border-red-300 text-red-700 hover:bg-red-50" : "bg-neutral-900 text-white hover:bg-neutral-800"} disabled:opacity-50`}>
                              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}{ACTION[to]}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                  </motion.div>
                )}
                </AnimatePresence>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
