"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { saveMyPaymentInfo } from "@/app/admin/configuracion/actions";
import { CuitInput } from "@/components/admin/ui/cuit-input";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { ACCOUNT_TYPES, type PaymentInfo } from "@/lib/clinica/payment-info";
import { clinicaError, inputCls, labelCls, primaryBtn } from "./messages";

type F = { holder: string; cuit: string; bank: string; account_type: string; account_number: string; cbu: string; alias: string; note: string };

const toCuitMask = (d: string | null) => (d && d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : (d ?? ""));

/** Datos de cobro del médico: es lo primero que ve el paciente al iniciar el trámite, para reservar su turno con una seña/pago. */
export function PaymentForm({ initial }: { initial: PaymentInfo | null }) {
  const router = useRouter();
  const [f, setF] = useState<F>({
    holder: initial?.holder ?? "",
    cuit: toCuitMask(initial?.cuit ?? null),
    bank: initial?.bank ?? "",
    account_type: initial?.account_type ?? "",
    account_number: initial?.account_number ?? "",
    cbu: initial?.cbu ?? "",
    alias: initial?.alias ?? "",
    note: initial?.note ?? "",
  });
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof F, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setSaved(false);
  };
  const text = (k: keyof F, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <input value={f[k]} onChange={(e) => set(k, e.target.value)} className={inputCls} {...props} />
    </label>
  );

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const res = await saveMyPaymentInfo(f);
          if (!res.ok) return setError(clinicaError(res.error));
          setSaved(true);
          router.refresh();
        });
      }}
    >
      <section className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="text-base font-semibold">Datos para recibir el pago</h2>
          <p className="text-sm text-neutral-500">
            Es lo primero que ve la persona al tramitar su REPROCANN: abona la consulta para reservar su turno con vos. Cargá al menos el CBU o el alias.
            Dejá todo vacío para no mostrar ningún dato de cobro.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{text("holder", "Titular de la cuenta", { maxLength: 120 })}</div>
          <div>
            <span className={labelCls}>CUIT / CUIL del titular</span>
            <CuitInput value={f.cuit} onChange={(v) => set("cuit", v)} />
          </div>
          {text("bank", "Banco o billetera", { maxLength: 80, placeholder: "Ej.: Banco Nación, Mercado Pago" })}
          <label className="block">
            <span className={labelCls}>Tipo de cuenta</span>
            <select value={f.account_type} onChange={(e) => set("account_type", e.target.value)} className={inputCls}>
              <option value="">—</option>
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {text("account_number", "Número de cuenta", { maxLength: 40 })}
          {text("cbu", "CBU / CVU (22 dígitos)", { inputMode: "numeric", maxLength: 30 })}
          {text("alias", "Alias", { maxLength: 20, placeholder: "mi.alias.mp" })}
          <div className="sm:col-span-2">{text("note", "Indicación para el paciente (opcional)", { maxLength: 300, placeholder: "Ej.: Enviá el comprobante por WhatsApp." })}</div>
        </div>
      </section>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={primaryBtn}>
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar datos de cobro
      </button>
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Tus datos de cobro han sido guardados correctamente!" />
    </form>
  );
}
