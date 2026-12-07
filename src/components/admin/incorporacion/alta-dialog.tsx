"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { listFinanceAccounts, registerAltaPayment } from "@/app/admin/incorporacion/actions";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

/** Registra el cobro del alta: movimiento de caja (categoría «Alta de socio») y paso «Alta pagada». */
export function AltaDialog({
  cardId,
  name,
  defaultAmount,
  onClose,
  onDone,
}: {
  cardId: string;
  name: string;
  defaultAmount: number | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [accounts, setAccounts] = useState<{ id: string; name: string }[] | null>(null);
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState(defaultAmount?.toString() ?? "");
  const [paidOn, setPaidOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let alive = true;
    listFinanceAccounts()
      .then((a) => {
        if (!alive) return;
        setAccounts(a);
        if (a[0]) setAccountId(a[0].id);
      })
      .catch(() => alive && setAccounts([]));
    return () => {
      alive = false;
    };
  }, []);

  const submit = (close: (after?: unknown) => void) => (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = await registerAltaPayment(cardId, { accountId, amount, paidOn, note });
      if (!res.ok) return setError(res.error ?? "No pudimos registrar el alta. Probá de nuevo.");
      close(onDone);
    });
  };

  return (
    <AnimatedModal onClose={onClose} label="Registrar el pago del alta" busy={pending}>
      {(close) => (
        <form onSubmit={submit(close)} className="space-y-4 p-6" noValidate>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Pago del alta</h2>
            <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <p className="text-sm text-neutral-500">
            {name}. Se anota como ingreso en la caja que elijas y la tarjeta pasa a «Alta pagada».
          </p>

          {accounts === null ? (
            <div className="flex justify-center py-6">
              <Loader2 className="size-5 animate-spin text-neutral-400" />
            </div>
          ) : accounts.length === 0 ? (
            <p className="text-sm text-red-600">No hay cajas cargadas. Creá una en Finanzas antes de registrar el alta.</p>
          ) : (
            <>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Caja</span>
                <select className={input} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-neutral-600">Monto ($)</span>
                  <input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-neutral-600">Fecha</span>
                  <input className={input} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600">Nota (opcional)</span>
                <input className={input} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
              </label>
            </>
          )}

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={pending || !accounts || accounts.length === 0}
            className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Registrar alta
          </button>
        </form>
      )}
    </AnimatedModal>
  );
}
