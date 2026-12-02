"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { Plus } from "lucide-react";
import { adjustStock, createSupply, type SupplyRow } from "@/app/admin/finanzas/insumos/actions";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Segmented } from "@/components/admin/ui/segmented";
import { UNITS } from "@/lib/finanzas/rules";
import { Modal, inputCls, labelCls, primaryBtn } from "./dialog";

export function NewSupplyButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("unidad");
  const [min, setMin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await createSupply({ name, unit, stock_min: min });
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      setName(""); setMin(""); setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-2 rounded-md bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800">
        <Plus className="size-4" /> Nuevo insumo
      </button>
      <AnimatePresence>
      {open ? (
        <Modal key="new-supply" title="Nuevo insumo" onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor="sup-name" className={labelCls}>Nombre</label>
              <input id="sup-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={inputCls} autoFocus />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Unidad</label>
                <Select value={unit} onChange={setUnit} options={UNITS.map((u) => ({ value: u, label: u }))} aria-label="Unidad" />
              </div>
              <div>
                <label htmlFor="sup-min" className={labelCls}>Stock mínimo (alerta)</label>
                <input id="sup-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} placeholder="0" className={inputCls} />
              </div>
            </div>
            {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
              <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Crear"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
      </AnimatePresence>
    </>
  );
}

export function StockButton({ supply }: { supply: SupplyRow }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<"consumo" | "ajuste">("consumo");
  const [direction, setDirection] = useState<"sumar" | "restar">("restar");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await adjustStock({ supply_id: supply.id, reason, direction, quantity: qty, note, occurred_on: date });
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      setOpen(false); setQty(""); setNote("");
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="h-8 rounded-md border border-neutral-300 px-3 text-xs hover:bg-neutral-100">
        Descontar / ajustar
      </button>
      <AnimatePresence>
      {open ? (
        <Modal key="stock" title={`Stock de ${supply.name}`} onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-3">
            <Segmented
              variant="toggle"
              aria-label="Tipo de movimiento de stock"
              value={reason}
              onChange={(r) => setReason(r as "consumo" | "ajuste")}
              options={[{ value: "consumo", label: "Consumo" }, { value: "ajuste", label: "Ajuste" }]}
            />
            {reason === "ajuste" ? (
              <Segmented
                variant="toggle"
                aria-label="Sumar o restar"
                value={direction}
                onChange={(d) => setDirection(d as "sumar" | "restar")}
                options={[{ value: "restar", label: "Restar" }, { value: "sumar", label: "Sumar" }]}
              />
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="stk-qty" className={labelCls}>Cantidad ({supply.unit})</label>
                <input id="stk-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={inputCls} autoFocus />
              </div>
              <div>
                <label className={labelCls}>Fecha</label>
                <DatePicker value={date} onChange={setDate} clearable={false} aria-label="Fecha" />
              </div>
            </div>
            <div>
              <label htmlFor="stk-note" className={labelCls}>{reason === "ajuste" ? "Motivo (obligatorio)" : "Detalle (opcional)"}</label>
              <input id="stk-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={inputCls} />
            </div>
            {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
              <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Guardar"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
      </AnimatePresence>
    </>
  );
}
