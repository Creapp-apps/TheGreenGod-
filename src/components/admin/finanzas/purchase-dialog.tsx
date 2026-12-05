"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { Paperclip, Plus, Trash2 } from "lucide-react";
import { createPurchase, createSupplier, getReceiptUrl, type SupplierRow, type SupplyRow } from "@/app/admin/finanzas/insumos/actions";
import { Select } from "@/components/admin/ui/select";
import { FileUploadCard, matchesAccept, type UploadedFile } from "@/components/ui/file-upload-card";
import { nextUploadId } from "@/components/ui/use-upload-items";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { formatMoney, parseAmount, parseQuantity } from "@/lib/finanzas/rules";
import { Modal, inputCls, labelCls, primaryBtn } from "./dialog";

const RECEIPT_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const RECEIPT_MAX = 8 * 1024 * 1024;

type Line = { supply_id: string; quantity: string; unit_price: string };

export function NewPurchaseButton({ supplies, suppliers, accounts }: { supplies: SupplyRow[]; suppliers: SupplierRow[]; accounts: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [supplierList, setSupplierList] = useState(suppliers);
  const [supplierId, setSupplierId] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [accountId, setAccountId] = useState(accounts.find((a) => a.name === "Efectivo")?.id ?? accounts[0]?.id ?? "");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ supply_id: "", quantity: "", unit_price: "" }]);
  // Comprobante: se adjunta ahora y se sube al registrar la compra (mismos tipos y tope que valida el servidor).
  const [receipt, setReceipt] = useState<UploadedFile | null>(null);
  const file = receipt?.status === "completed" ? receipt.file : null;
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const active = supplies.filter((s) => s.active);
  const total = lines.reduce((s, l) => s + (parseQuantity(l.quantity) ?? 0) * (parseAmount(l.unit_price) ?? 0), 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  async function addSupplier() {
    if (!newSupplier.trim()) return;
    const res = await createSupplier({ name: newSupplier });
    if (!res.ok || !res.id) return setError(res.error ?? "No se pudo crear el proveedor.");
    setSupplierList((l) => [...l, { id: res.id!, name: newSupplier.trim(), contact: null }]);
    setSupplierId(res.id);
    setNewSupplier("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const form = new FormData();
    form.set("supplier_id", supplierId);
    form.set("account_id", accountId);
    form.set("purchased_on", date);
    form.set("notes", notes);
    form.set("items", JSON.stringify(lines));
    if (file) form.set("receipt", file);
    start(async () => {
      const res = await createPurchase(form);
      if (!res.ok) return setError(res.error ?? "No se pudo guardar.");
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex h-9 items-center gap-2 rounded-md bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800">
        <Plus className="size-4" /> Nueva compra
      </button>
      <AnimatePresence>
      {open ? (
        <Modal key="purchase" title="Nueva compra" onClose={() => setOpen(false)}>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className={labelCls}>Proveedor (opcional)</label>
              <Select value={supplierId} onChange={setSupplierId} placeholder="Sin proveedor" options={[{ value: "", label: "Sin proveedor" }, ...supplierList.map((s) => ({ value: s.id, label: s.name }))]} aria-label="Proveedor" />
              <div className="mt-2 flex gap-2">
                <input value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} placeholder="O creá uno nuevo" maxLength={80} aria-label="Nuevo proveedor" className={`${inputCls} h-9`} />
                <button type="button" onClick={addSupplier} className="h-9 shrink-0 rounded-md border border-neutral-300 px-3 text-sm hover:bg-neutral-100">Agregar</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>Pagado desde</label>
                <Select value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name }))} aria-label="Caja" />
              </div>
              <div>
                <label className={labelCls}>Fecha</label>
                <DatePicker value={date} onChange={setDate} clearable={false} aria-label="Fecha" />
              </div>
            </div>

            <div className="space-y-2">
              <p className={labelCls}>Insumos comprados</p>
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-[1fr_5rem_6rem_auto] items-center gap-2">
                  <Select value={l.supply_id} onChange={(v) => setLine(i, { supply_id: v })} placeholder="Insumo" options={active.map((s) => ({ value: s.id, label: `${s.name} (${s.unit})` }))} aria-label="Insumo" />
                  <input inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} placeholder="Cant." aria-label="Cantidad" className={`${inputCls} px-2`} />
                  <input inputMode="decimal" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: e.target.value })} placeholder="Precio c/u" aria-label="Precio unitario" className={`${inputCls} px-2`} />
                  <button type="button" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : ls))} aria-label="Quitar insumo" className="rounded-md p-2 text-neutral-500 hover:bg-neutral-100">
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
              <button type="button" onClick={() => setLines((ls) => [...ls, { supply_id: "", quantity: "", unit_price: "" }])} className="text-sm text-neutral-700 underline-offset-2 hover:underline">
                + Agregar otro insumo
              </button>
              {active.length === 0 ? <p className="text-xs text-amber-700">Primero creá los insumos en la pestaña Insumos.</p> : null}
            </div>

            <div>
              <label htmlFor="pur-notes" className={labelCls}>Notas (opcional)</label>
              <input id="pur-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} className={inputCls} />
            </div>
            <div>
              <label htmlFor="pur-file" className={labelCls}>Comprobante (PDF o imagen, hasta 8 MB)</label>
              <FileUploadCard
                compact
                id="pur-file"
                ariaLabel="Adjuntar comprobante"
                hint="PDF, JPG, PNG o WebP, hasta 8 MB."
                accept={RECEIPT_ACCEPT}
                files={receipt ? [receipt] : []}
                labels={{ completed: "Adjunto" }}
                onFilesChange={(fs) => {
                  const f = fs[0];
                  const id = nextUploadId("receipt");
                  if (!matchesAccept(f, RECEIPT_ACCEPT)) setReceipt({ id, file: f, progress: 0, status: "error", errorMessage: "Ese formato no se acepta. Subí un PDF, JPG, PNG o WebP." });
                  else if (f.size > RECEIPT_MAX) setReceipt({ id, file: f, progress: 0, status: "error", errorMessage: "El comprobante pesa más de 8 MB." });
                  else setReceipt({ id, file: f, progress: 100, status: "completed" });
                }}
                onFileRemove={() => setReceipt(null)}
              />
            </div>

            <p className="text-right text-sm">Total: <span className="font-semibold tabular-nums">{formatMoney(total)}</span></p>
            {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-10 rounded-md border border-neutral-300 px-4 text-sm hover:bg-neutral-100">Cancelar</button>
              <button type="submit" disabled={pending} className={primaryBtn}>{pending ? "Guardando…" : "Registrar compra"}</button>
            </div>
          </form>
        </Modal>
      ) : null}
      </AnimatePresence>
    </>
  );
}

export function ReceiptLink({ purchaseId }: { purchaseId: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await getReceiptUrl(purchaseId);
            if (res.ok && res.url) window.open(res.url, "_blank", "noopener,noreferrer");
            else setError(res.error ?? "No se pudo abrir.");
          })
        }
        className="inline-flex items-center gap-1 text-xs text-neutral-700 hover:underline"
      >
        <Paperclip className="size-3.5" /> Comprobante
      </button>
      {error ? <span role="alert" className="text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
