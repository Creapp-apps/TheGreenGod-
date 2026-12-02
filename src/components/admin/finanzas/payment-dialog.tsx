"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { registerPayment, type FeeRow } from "@/app/admin/finanzas/actions";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { periodLabel } from "@/lib/finanzas/rules";
import { Modal, inputCls, labelCls, primaryBtn } from "./dialog";

export function PaymentButton({ row, period, accounts }: { row: FeeRow; period: string; accounts: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-md bg-neutral-900 px-3 text-xs font-medium text-white hover:bg-neutral-800">
        Registrar pago
      </button>
      <AnimatePresence>
        {open ? <PaymentDialog key="pay" row={row} period={period} accounts={accounts} onClose={() => setOpen(false)} /> : null}
      </AnimatePresence>
    </>
  );
}

function PaymentDialog({ row, period, accounts, onClose }: { row: FeeRow; period: string; accounts: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(accounts.find((a) => a.name === "Efectivo")?.id ?? accounts[0]?.id ?? "");
  const [amount, setAmount] = useState(row.fee_amount ? String(row.fee_amount) : "");
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await registerPayment({ member_id: row.member_id, period, account_id: accountId, amount, paid_on: paidOn });
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal title="Registrar pago de cuota" onClose={onClose}>
      <p className="mb-3 text-sm text-neutral-600">
        {row.name} · <span className="font-medium">{periodLabel(period)}</span>
      </p>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelCls}>Cobrada en</label>
          <Select value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} aria-label="Caja" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="pay-amount" className={labelCls}>Monto</label>
            <input id="pay-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Fecha de pago</label>
            <DatePicker value={paidOn} onChange={setPaidOn} clearable={false} aria-label="Fecha de pago" />
          </div>
        </div>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
          <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Registrar"}</button>
        </div>
      </form>
    </Modal>
  );
}
