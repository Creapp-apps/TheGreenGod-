"use client";

import { useEffect, useState, useTransition } from "react";
import { X } from "lucide-react";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { listAccounts } from "@/app/admin/finanzas/actions";
import { registrarCanonPagado } from "@/app/admin/incorporacion/legajo-actions";
import type { BoardCard } from "@/app/admin/incorporacion/actions";

const input = "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-900";
const today = () => new Date().toISOString().slice(0, 10);

/** «Canon pagado»: registra el ingreso en Caja y da de alta a la persona como socia. Sin legajo confirmado pide el aval. */
export function CanonDialog({
  card,
  altaMonto,
  tipo = "socio",
  onClose,
  onDone,
}: {
  card: BoardCard;
  altaMonto: number | null;
  /** A qué sección pasa la persona al darla de alta. */
  tipo?: "socio" | "paciente";
  onClose: () => void;
  onDone: () => void;
}) {
  const [accounts, setAccounts] = useState<{ id: string; name: string }[] | null>(null);
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState(altaMonto ? String(altaMonto) : "");
  const [paidOn, setPaidOn] = useState(today);
  const [sinConfirmar, setSinConfirmar] = useState(false);
  // El canon puede cobrarse después del alta: sin tildar, solo se da de alta.
  const [registrar, setRegistrar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const confirmed = !!card.legajo?.confirmedAt;

  useEffect(() => {
    let alive = true;
    listAccounts()
      .then((a) => {
        if (!alive) return;
        setAccounts(a);
        if (a.length === 1) setAccount(a[0].id);
      })
      .catch(() => alive && setAccounts([]));
    return () => {
      alive = false;
    };
  }, []);

  function submit(close: (after?: unknown) => void) {
    setError(null);
    start(async () => {
      const r = await registrarCanonPagado(card.id, { account_id: account, amount, paid_on: paidOn, sinConfirmar, registrar }, tipo);
      if (r.ok) return close(onDone);
      setError(r.error === "legajo_sin_confirmar" ? "El legajo todavía no está confirmado. Tildá «Continuar igual» si querés registrar el canon de todos modos." : (r.error ?? "No pudimos registrar el canon."));
    });
  }

  return (
    <AnimatedModal onClose={onClose} label="Dar de alta" maxWidth="max-w-md" busy={pending}>
      {(close) => (
        <div className="space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Dar de alta como {tipo === "paciente" ? "paciente" : "socio"}</h2>
            <button type="button" onClick={() => close()} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          <p className="text-sm text-neutral-600">{card.name} pasa a ser {tipo === "paciente" ? "paciente" : "socia"}. El canon se puede registrar ahora o más adelante.</p>
          {!confirmed && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <input type="checkbox" checked={sinConfirmar} onChange={(e) => setSinConfirmar(e.target.checked)} className="mt-0.5" />
              <span>El legajo todavía no está confirmado por la persona. Continuar igual.</span>
            </label>
          )}
          <label className="flex items-start gap-2 rounded-lg border border-neutral-200 p-3 text-sm text-neutral-800">
            <input type="checkbox" checked={registrar} onChange={(e) => setRegistrar(e.target.checked)} className="mt-0.5" />
            <span>Registrar ahora el pago del canon en Caja</span>
          </label>
          {registrar && (
            <>
          <label className="block space-y-1 text-sm">
            <span className="text-neutral-600">Caja</span>
            <select className={input} value={account} onChange={(e) => setAccount(e.target.value)} disabled={!accounts}>
              <option value="">{accounts ? "Elegí una caja" : "Cargando…"}</option>
              {(accounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1 text-sm">
              <span className="text-neutral-600">Monto</span>
              <input className={input} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-neutral-600">Fecha de pago</span>
              <input className={input} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            </label>
          </div>
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <button
            type="button"
            disabled={pending || (registrar && !account) || (!confirmed && !sinConfirmar)}
            onClick={() => submit(close)}
            className="w-full rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
          >
            {pending ? "Guardando…" : `${registrar ? "Registrar canon y dar" : "Dar"} de alta como ${tipo === "paciente" ? "paciente" : "socio"}`}
          </button>
        </div>
      )}
    </AnimatedModal>
  );
}
