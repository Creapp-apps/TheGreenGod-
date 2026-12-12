"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Stethoscope } from "lucide-react";
import { Select } from "@/components/admin/ui/select";
import { setTreatingDoctor } from "@/app/admin/socios/treating-actions";

const NONE = "";

/** Médico tratante del socio: se carga solo con quien lo atendió, y acá se puede cambiar. */
export function TreatingDoctor({
  memberId,
  current,
  doctors,
  canEdit,
}: {
  memberId: string;
  current: string | null;
  doctors: { id: string; full_name: string; active: boolean }[];
  canEdit: boolean;
}) {
  const [value, setValue] = useState(current ?? NONE);
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Se ofrecen los médicos activos y, si el actual ya no lo es, también él (marcado), para que no desaparezca de la ficha.
  const options = [
    { value: NONE, label: "Sin asignar" },
    ...doctors.filter((d) => d.active || d.id === value).map((d) => ({ value: d.id, label: d.active ? d.full_name : `${d.full_name} (inactivo)` })),
  ];
  const label = options.find((o) => o.value === value)?.label ?? "Sin asignar";

  function change(next: string) {
    const prev = value;
    setValue(next);
    setError(null);
    setSaved(false);
    start(async () => {
      const r = await setTreatingDoctor(memberId, next === NONE ? null : next);
      if (r.ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1800);
      } else {
        setValue(prev);
        setError(r.error === "migracion_pendiente" ? "Falta aplicar la migración 0076." : "No se pudo cambiar el médico.");
      }
    });
  }

  return (
    <div className="space-y-1.5 py-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 text-neutral-500">
          <Stethoscope className="size-3.5" aria-hidden="true" /> Médico tratante
        </span>
        <span aria-live="polite" className="inline-flex items-center gap-1 text-xs text-emerald-700">
          {pending && <Loader2 className="size-3.5 animate-spin" aria-label="Guardando" />}
          {saved && !pending && (
            <>
              <Check className="size-3.5" aria-hidden="true" /> Guardado
            </>
          )}
        </span>
      </div>
      {canEdit ? <Select value={value} onChange={change} options={options} aria-label="Médico tratante" disabled={pending} /> : <p className="text-sm font-medium">{label}</p>}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
