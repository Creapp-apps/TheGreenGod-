"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { ArrowLeftRight, Plus } from "lucide-react";
import { createMovement, createTransfer, type Account, type Category } from "@/app/admin/finanzas/actions";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Segmented } from "@/components/admin/ui/segmented";
import { Modal, inputCls, labelCls, primaryBtn } from "./dialog";

const today = () => new Date().toISOString().slice(0, 10);

export function CajaActions({ accounts, categories }: { accounts: Account[]; categories: Category[] }) {
  const [open, setOpen] = useState<"mov" | "transfer" | null>(null);
  return (
    <>
      <div className="flex gap-2">
        <button type="button" onClick={() => setOpen("transfer")} className="flex h-9 items-center gap-2 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100">
          <ArrowLeftRight className="size-4" /> Transferir
        </button>
        <button type="button" onClick={() => setOpen("mov")} className="flex h-9 items-center gap-2 rounded-md bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800">
          <Plus className="size-4" /> Nuevo movimiento
        </button>
      </div>
      <AnimatePresence>
        {open === "mov" ? <MovementDialog key="mov" accounts={accounts} categories={categories} onClose={() => setOpen(null)} /> : null}
        {open === "transfer" ? <TransferDialog key="transfer" accounts={accounts} onClose={() => setOpen(null)} /> : null}
      </AnimatePresence>
    </>
  );
}

function MovementDialog({ accounts, categories, onClose }: { accounts: Account[]; categories: Category[]; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<"ingreso" | "egreso">("egreso");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [categoryId, setCategoryId] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  // "Cuotas de socios" se carga desde la pestaña Cuotas, no a mano.
  const cats = categories.filter((c) => c.kind === kind && c.active && c.name !== "Cuotas de socios");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createMovement({ account_id: accountId, kind, amount, category_id: categoryId, occurred_on: date, description });
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal title="Nuevo movimiento" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Segmented
          variant="toggle"
          aria-label="Tipo de movimiento"
          value={kind}
          onChange={(k) => { setKind(k as "ingreso" | "egreso"); setCategoryId(""); }}
          options={[{ value: "egreso", label: "Egreso" }, { value: "ingreso", label: "Ingreso" }]}
        />
        <div>
          <label className={labelCls}>Caja</label>
          <Select value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} aria-label="Caja" />
        </div>
        <div>
          <label className={labelCls}>Categoría</label>
          <Select value={categoryId} onChange={setCategoryId} placeholder="Elegí una categoría" options={cats.map((c) => ({ value: c.id, label: c.name }))} aria-label="Categoría" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="mov-amount" className={labelCls}>Monto</label>
            <input id="mov-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Fecha</label>
            <DatePicker value={date} onChange={setDate} clearable={false} aria-label="Fecha" />
          </div>
        </div>
        <div>
          <label htmlFor="mov-desc" className={labelCls}>Detalle (opcional)</label>
          <input id="mov-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} className={inputCls} />
        </div>
        <p className="text-xs text-neutral-500">Los movimientos no se editan ni se borran. Si te equivocás, cargá un ajuste.</p>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
          <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Modal>
  );
}

function TransferDialog({ accounts, onClose }: { accounts: Account[]; onClose: () => void }) {
  const router = useRouter();
  const [from, setFrom] = useState(accounts[0]?.id ?? "");
  const [to, setTo] = useState(accounts[1]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const opts = accounts.map((a) => ({ value: a.id, label: a.name }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createTransfer({ from, to, amount, occurred_on: date });
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      router.refresh();
      onClose();
    });
  }

  return (
    <Modal title="Transferir entre cajas" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Desde</label>
            <Select value={from} onChange={setFrom} options={opts} aria-label="Caja de origen" />
          </div>
          <div>
            <label className={labelCls}>Hacia</label>
            <Select value={to} onChange={setTo} options={opts} aria-label="Caja de destino" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="tr-amount" className={labelCls}>Monto</label>
            <input id="tr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Fecha</label>
            <DatePicker value={date} onChange={setDate} clearable={false} aria-label="Fecha" />
          </div>
        </div>
        {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
          <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Transferir"}</button>
        </div>
      </form>
    </Modal>
  );
}
