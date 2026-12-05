"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import { saveMyProfile, type MyProfile } from "@/app/admin/configuracion/actions";
import { CuitInput } from "@/components/admin/ui/cuit-input";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { clinicaError, inputCls, labelCls, primaryBtn } from "./messages";

type F = Record<string, string>;
const KEYS = ["full_name", "dni", "cuit", "birth_date", "email", "phone", "address", "city", "province", "especialidad", "degree_title", "university", "graduation_year", "matricula", "matricula_jurisdiction", "refeps", "reprocann_prescriber", "bio"] as const;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm sm:p-5">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="text-sm text-neutral-500">{hint}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

/** Ficha profesional del médico. Todo nace vacío; se guarda de una vez. */
export function ProfileForm({ initial }: { initial: MyProfile["profile"] }) {
  const router = useRouter();
  const [f, setF] = useState<F>(() => Object.fromEntries(KEYS.map((k) => [k, initial[k] == null ? "" : String(initial[k])])));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: string, v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setSaved(false);
  };
  const text = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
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
          const res = await saveMyProfile({ ...f, full_name: f.full_name });
          if (!res.ok) return setError(clinicaError(res.error));
          setSaved(true);
          router.refresh();
        });
      }}
    >
      <Section title="Datos personales">
        <div className="sm:col-span-2">{text("full_name", "Nombre y apellido", { required: true, maxLength: 120 })}</div>
        {text("dni", "DNI", { inputMode: "numeric", maxLength: 20 })}
        <div>
          <span className={labelCls}>CUIT</span>
          <CuitInput value={f.cuit} onChange={(v) => set("cuit", v)} />
        </div>
        <div>
          <span className={labelCls}>Fecha de nacimiento</span>
          <DatePicker value={f.birth_date} onChange={(v) => set("birth_date", v)} aria-label="Fecha de nacimiento" />
        </div>
        {text("phone", "Teléfono", { type: "tel", maxLength: 40 })}
        <div className="sm:col-span-2">{text("email", "Email profesional", { type: "email", maxLength: 200 })}</div>
      </Section>

      <Section title="Domicilio profesional">
        <div className="sm:col-span-2">{text("address", "Dirección del consultorio", { maxLength: 300 })}</div>
        {text("city", "Ciudad", { maxLength: 120 })}
        {text("province", "Provincia", { maxLength: 120 })}
      </Section>

      <Section title="Formación" hint="Lo que figura en tu título.">
        {text("especialidad", "Especialidad", { maxLength: 120 })}
        {text("degree_title", "Título", { maxLength: 200, placeholder: "Ej.: Médica cirujana" })}
        {text("university", "Universidad", { maxLength: 200 })}
        {text("graduation_year", "Año de egreso", { inputMode: "numeric", maxLength: 4 })}
      </Section>

      <Section title="Matrícula y registros" hint="Datos que se imprimen en tus recetas y certificados.">
        {text("matricula", "Matrícula profesional", { maxLength: 60 })}
        {text("matricula_jurisdiction", "Jurisdicción de la matrícula", { maxLength: 120, placeholder: "Ej.: Provincia de Buenos Aires" })}
        {text("refeps", "N.º de REFEPS", { maxLength: 60 })}
        {text("reprocann_prescriber", "N.º de prescriptor REPROCANN", { maxLength: 60 })}
      </Section>

      <Section title="Presentación" hint="Opcional. Una breve reseña profesional.">
        <label className="block sm:col-span-2">
          <textarea rows={4} value={f.bio} onChange={(e) => set("bio", e.target.value)} maxLength={2000} className={inputCls} aria-label="Reseña profesional" />
        </label>
      </Section>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className={primaryBtn}>
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar datos
        </button>
        {saved && (
          <span role="status" className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
            <Check className="size-4" aria-hidden="true" /> Guardado
          </span>
        )}
      </div>
    </form>
  );
}
