"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { updateLead, type LeadDetail } from "@/app/admin/leads-lista/actions";
import type { LeadEditInput } from "@/lib/leads/edit";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

function F({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {children}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const initial = (d: LeadDetail): Record<keyof LeadEditInput, string> => ({
  display_name: d.contact?.display_name ?? "",
  phone: d.contact?.phone ?? "",
  email: d.contact?.email ?? "",
  dni: d.dni ?? "",
  edad: d.edad != null ? String(d.edad) : "",
  codigo_vinculacion: d.codigo_vinculacion ?? "",
  numero_tramite: d.numero_tramite ?? "",
  domicilio: d.domicilio ?? "",
  localidad: d.localidad ?? "",
  provincia: d.provincia ?? "",
  medico_tratante: d.medico_tratante ?? "",
  medico_matricula: d.medico_matricula ?? "",
  diagnostico: d.diagnostico ?? "",
  notes: d.notes ?? "",
});

// Edición manual de un lead dentro del drawer.
export function LeadEditForm({
  detail,
  onCancel,
  onSaved,
}: {
  detail: LeadDetail;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [v, setV] = useState(() => initial(detail));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (k: keyof LeadEditInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setV((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const res = await updateLead(detail.id, v);
      if (res.ok) return onSaved();
      if (res.fieldErrors) setErrors(res.fieldErrors);
      setError(res.error === "datos_invalidos" ? "Revisá los campos marcados." : (res.error ?? "No se pudo guardar."));
    } catch {
      setError("No se pudo guardar. Probá de nuevo.");
    } finally {
      setSaving(false);
    }
  }

  const hasDj = !!detail.dj_firma;

  return (
    <form onSubmit={submit} className="space-y-4 p-4 text-sm" noValidate>
      <p className="rounded-md bg-neutral-50 p-2 text-xs text-neutral-600">
        {hasDj
          ? "La declaración jurada firmada conserva los datos originales: editar acá no la modifica."
          : "Editá los datos de este lead."}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <F label="Nombre" error={errors.display_name}><input className={input} value={v.display_name} onChange={set("display_name")} /></F>
        <F label="Teléfono" error={errors.phone}><input className={input} inputMode="tel" value={v.phone} onChange={set("phone")} /></F>
        <F label="Email" error={errors.email}><input className={input} type="email" value={v.email} onChange={set("email")} /></F>
        <F label="DNI" error={errors.dni}><input className={input} inputMode="numeric" value={v.dni} onChange={set("dni")} /></F>
        <F label="Edad" error={errors.edad}><input className={input} inputMode="numeric" value={v.edad} onChange={set("edad")} /></F>
      </div>

      <fieldset className="space-y-3 rounded-md border border-neutral-200 p-3">
        <legend className="px-1 text-xs font-medium text-neutral-600">REPROCANN</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Código de vinculación" error={errors.codigo_vinculacion}><input className={input} value={v.codigo_vinculacion} onChange={set("codigo_vinculacion")} /></F>
          <F label="Número de trámite" error={errors.numero_tramite}><input className={input} value={v.numero_tramite} onChange={set("numero_tramite")} /></F>
        </div>
      </fieldset>

      <fieldset className="space-y-3 rounded-md border border-neutral-200 p-3">
        <legend className="px-1 text-xs font-medium text-neutral-600">Domicilio</legend>
        <F label="Calle y número" error={errors.domicilio}><input className={input} value={v.domicilio} onChange={set("domicilio")} /></F>
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Localidad" error={errors.localidad}><input className={input} value={v.localidad} onChange={set("localidad")} /></F>
          <F label="Provincia" error={errors.provincia}><input className={input} value={v.provincia} onChange={set("provincia")} /></F>
        </div>
      </fieldset>

      <fieldset className="space-y-3 rounded-md border border-neutral-200 p-3">
        <legend className="px-1 text-xs font-medium text-neutral-600">Tratamiento</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <F label="Médico tratante" error={errors.medico_tratante}><input className={input} value={v.medico_tratante} onChange={set("medico_tratante")} /></F>
          <F label="Matrícula" error={errors.medico_matricula}><input className={input} value={v.medico_matricula} onChange={set("medico_matricula")} /></F>
        </div>
        <F label="Diagnóstico" error={errors.diagnostico}><textarea rows={3} className={input} value={v.diagnostico} onChange={set("diagnostico")} /></F>
      </fieldset>

      <F label="Notas" error={errors.notes}><textarea rows={3} className={input} value={v.notes} onChange={set("notes")} /></F>

      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-md border border-neutral-300 px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-50">
          Cancelar
        </button>
        <button type="submit" disabled={saving} className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-1.5 font-medium text-white hover:bg-neutral-800 disabled:opacity-60">
          {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          Guardar cambios
        </button>
      </div>
    </form>
  );
}
