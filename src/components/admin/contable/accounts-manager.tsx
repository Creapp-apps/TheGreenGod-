"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createAccount, createSuggestedAccounts, seedAccountingPlan, setAccountActive, setCategoryAccounting, type AccountRow, type AccountingRow, type CategoryRow } from "@/app/admin/contable/cuentas-actions";
import { inputCls, labelCls, primaryBtn } from "@/components/admin/finanzas/dialog";
import { Select } from "@/components/admin/ui/select";

const KIND_LABEL: Record<string, string> = { efectivo: "Efectivo", banco: "Banco", mercadopago: "MercadoPago" };
const CHANNEL_LABEL: Record<string, string> = { digital: "Digital (transferencia)", sede: "Sede (presencial)" };

export function AccountsManager({ accounts, categories, accounting, canEdit }: { accounts: AccountRow[]; categories: CategoryRow[]; accounting: AccountingRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"efectivo" | "banco" | "mercadopago">("banco");
  const [channel, setChannel] = useState<"digital" | "sede">("digital");
  const [institution, setInstitution] = useState("");

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) return setError(r.error ?? "No se pudo guardar.");
      router.refresh();
    });

  return (
    <div className="space-y-8">
      {error && <p role="alert" className="tgg-rise rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Cajas</h2>
          {canEdit && (
            <button type="button" disabled={pending} onClick={() => run(() => createSuggestedAccounts())} className="h-9 rounded-md border border-neutral-300 px-3 text-sm transition-[background-color,transform] hover:bg-neutral-100 active:scale-[0.97] disabled:opacity-50">
              Crear las cajas sugeridas
            </button>
          )}
        </div>
        {accounts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 p-6 text-sm text-neutral-500">Todavía no hay cajas. Podés crear las sugeridas (Efectivo, BBVA, MercadoPago digital y MercadoPago sede) o agregar la tuya.</p>
        ) : (
          <ul className={`tgg-stagger divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white transition-opacity ${pending ? "opacity-70" : ""}`}>
            {accounts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 p-3 text-sm transition-colors hover:bg-neutral-50">
                <span className="min-w-0 flex-1 font-medium">{a.name}</span>
                <span className="text-neutral-500">{KIND_LABEL[a.kind] ?? a.kind}</span>
                <span className="text-neutral-500">{a.channel ? CHANNEL_LABEL[a.channel] : "Sin canal"}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium transition-colors ${a.active ? "bg-green-50 text-green-700" : "bg-neutral-100 text-neutral-500"}`}>{a.active ? "Activa" : "Inactiva"}</span>
                {canEdit && (
                  <button type="button" disabled={pending} onClick={() => run(() => setAccountActive(a.id, !a.active))} className="rounded-md border border-neutral-300 px-2 py-1 text-xs transition-[background-color,transform] hover:bg-neutral-100 active:scale-[0.97] disabled:opacity-50">
                    {a.active ? "Desactivar" : "Reactivar"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <form
            className="grid gap-3 rounded-xl border border-neutral-200 bg-white p-4 sm:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const r = await createAccount({ name, kind, channel, institution });
                if (r.ok) { setName(""); setInstitution(""); }
                return r;
              });
            }}
          >
            <div className="sm:col-span-2"><label className={labelCls}>Nombre</label><input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: BBVA cuenta corriente" /></div>
            <div><label className={labelCls}>Tipo</label><Select value={kind} onChange={(v) => setKind(v as typeof kind)} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} aria-label="Tipo" className="h-10" /></div>
            <div><label className={labelCls}>Canal</label><Select value={channel} onChange={(v) => setChannel(v as typeof channel)} options={Object.entries(CHANNEL_LABEL).map(([value, label]) => ({ value, label }))} aria-label="Canal" className="h-10" /></div>
            <div className="flex items-end"><button type="submit" disabled={pending || !name.trim()} className={primaryBtn}>Agregar caja</button></div>
          </form>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-medium">Imputación de las categorías</h2>
          {canEdit && accounting.length === 0 && (
            <button type="button" disabled={pending} onClick={() => run(() => seedAccountingPlan())} className="h-9 rounded-md border border-neutral-300 px-3 text-sm transition-[background-color,transform] hover:bg-neutral-100 active:scale-[0.97] disabled:opacity-50">
              Cargar el plan de cuentas borrador
            </button>
          )}
        </div>
        {categories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 p-6 text-sm text-neutral-500">Las categorías aparecen a medida que se cargan movimientos.</p>
        ) : (
          <ul className={`tgg-stagger divide-y divide-neutral-200 overflow-hidden rounded-xl border border-neutral-200 bg-white transition-opacity ${pending ? "opacity-70" : ""}`}>
            {categories.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 p-3 text-sm transition-colors hover:bg-neutral-50">
                <span className="min-w-0 flex-1 font-medium">{c.name}</span>
                <span className="text-neutral-500">{c.kind === "ingreso" ? "Ingreso" : "Egreso"}</span>
                <Select
                  disabled={!canEdit || pending}
                  value={c.accountingAccountId ?? ""}
                  onChange={(v) => run(() => setCategoryAccounting(c.id, v || null))}
                  placeholder="Sin imputar"
                  options={[{ value: "", label: "Sin imputar" }, ...accounting.filter((a) => a.kind === "otro" || a.kind === c.kind).map((a) => ({ value: a.id, label: `${a.code} · ${a.name}` }))]}
                  aria-label={`Imputación de ${c.name}`}
                  size="sm"
                  className="w-64"
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
