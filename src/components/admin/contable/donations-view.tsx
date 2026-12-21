"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { FileText, Loader2, Plus } from "lucide-react";
import { createDonation, type DonationRow } from "@/app/admin/contable/donaciones-actions";
import { channelFor, METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from "@/lib/finanzas/ledger";
import type { AccountOption } from "@/lib/finanzas/ledger-db";
import { formatMoney } from "@/lib/finanzas/rules";
import { inputCls, labelCls, Modal, primaryBtn } from "@/components/admin/finanzas/dialog";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Select } from "@/components/admin/ui/select";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" });
const fmt = (iso: string) => new Intl.DateTimeFormat("es-AR", { dateStyle: "short" }).format(new Date(iso));

export function DonationsView({ donations, accounts }: { donations: DonationRow[]; accounts: AccountOption[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ donorName: "", donorDniCuit: "", amount: "", campaign: "", occurredOn: today(), method: "transferencia" as PaymentMethod, accountId: "" });
  const options = accounts.filter((a) => a.channel === null || a.channel === channelFor(f.method));
  const accountId = options.find((a) => a.id === f.accountId)?.id ?? options[0]?.id ?? "";

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createDonation({ ...f, accountId });
      if (!r.ok) return setError(r.error);
      setOpen(false);
      setF((x) => ({ ...x, donorName: "", donorDniCuit: "", amount: "", campaign: "" }));
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-2 rounded-md bg-neutral-900 px-3 text-sm font-medium text-white transition-[background-color,transform] hover:bg-neutral-800 active:scale-[0.97]">
          <Plus className="size-4" /> Nueva donación
        </button>
      </div>
      <AnimatePresence>
        {open && (
          <Modal title="Nueva donación" onClose={() => setOpen(false)}>
            <form onSubmit={submit} className="space-y-3">
              {error && <p role="alert" className="tgg-rise rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <div><label className={labelCls}>Donante</label><input className={inputCls} value={f.donorName} onChange={(e) => setF({ ...f, donorName: e.target.value })} placeholder="Nombre y apellido" /></div>
              <div><label className={labelCls}>DNI / CUIT (si es socio, se vincula a su perfil)</label><input className={inputCls} value={f.donorDniCuit} onChange={(e) => setF({ ...f, donorDniCuit: e.target.value })} inputMode="numeric" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={labelCls}>Monto</label><input className={inputCls} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} inputMode="decimal" placeholder="50.000" /></div>
                <div><label className={labelCls}>Fecha</label><DatePicker value={f.occurredOn} onChange={(v) => setF({ ...f, occurredOn: v })} clearable={false} aria-label="Fecha" /></div>
              </div>
              <div><label className={labelCls}>Medio</label><Select value={f.method} onChange={(v) => setF({ ...f, method: v as PaymentMethod })} options={PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] }))} aria-label="Medio" className="h-10" /></div>
              <div><label className={labelCls}>Caja</label><Select value={accountId} onChange={(v) => setF({ ...f, accountId: v })} placeholder="No hay cajas para este medio" options={options.map((a) => ({ value: a.id, label: a.name }))} aria-label="Caja" className="h-10" /></div>
              <div><label className={labelCls}>Destino / campaña (opcional)</label><input className={inputCls} value={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.value })} /></div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-md border border-neutral-300 px-4 text-sm transition-colors hover:bg-neutral-100">Cancelar</button>
                <button type="submit" disabled={pending || !accountId} className={`${primaryBtn} inline-flex items-center gap-2`}>{pending && <Loader2 className="size-4 animate-spin" aria-hidden />}{pending ? "Registrando…" : "Registrar donación"}</button>
              </div>
            </form>
          </Modal>
        )}
      </AnimatePresence>
      {donations.length === 0 ? (
        <p className="rounded-xl border border-dashed border-neutral-300 p-10 text-center text-sm text-neutral-500">Todavía no hay donaciones registradas.</p>
      ) : (
        <ul className="tgg-stagger divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white">
          {donations.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3 text-sm transition-colors hover:bg-neutral-50">
              <span className="font-mono text-neutral-500">R-{String(d.receiptNumber).padStart(6, "0")}</span>
              <span className="min-w-0 flex-1 font-medium">{d.donorName}{d.campaign && <span className="ml-2 text-xs font-normal text-neutral-500">{d.campaign}</span>}</span>
              <span className="font-semibold">{formatMoney(d.amount)}</span>
              <span className="text-neutral-500">{fmt(d.createdAt)}</span>
              <a href={`/admin/contable/donaciones/${d.id}/recibo`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs transition-[background-color,transform] hover:bg-neutral-100 active:scale-[0.97]"><FileText className="size-3.5" /> Recibo</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
