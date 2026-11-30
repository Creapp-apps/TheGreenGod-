"use client";

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { searchContacts, type ContactHit } from "@/app/admin/turnos/actions";
import { caseSchema, type CaseFormInput, type CaseFormOutput } from "./case-schema";
import { Select } from "@/components/admin/ui/select";

export type CaseCreateValues = {
  contact: {
    contactId?: string;
    email?: string | null;
    phone?: string | null;
    display_name?: string | null;
  };
  memberId?: string | null;
  doctorId?: string | null;
  appointmentId?: string | null;
  notes?: string | null;
};

type Option = { id: string; label: string };

type Props = {
  doctors: Option[];
  members: Option[];
  onSubmit: (values: CaseCreateValues) => Promise<{ ok: boolean; error?: string } | void>;
};

const ERRORS: Record<string, string> = {
  expediente_activo: "Este paciente ya tiene un expediente activo.",
  contacto_error: "No pudimos crear el contacto. Revisá los datos.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
};

const input =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">{label}</span>
      {children}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function CaseForm({ doctors, members, onSubmit }: Props) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ContactHit[]>([]);
  const [chosen, setChosen] = useState<ContactHit | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CaseFormInput, unknown, CaseFormOutput>({
    resolver: zodResolver(caseSchema),
  });

  const search = async () => setHits(await searchContacts(q));
  const choose = (h: ContactHit | null) => {
    setChosen(h);
    setValue("contactId", h?.id ?? "", { shouldValidate: true });
    setHits([]);
  };

  const submit = handleSubmit(async (v) => {
    setServerError(null);
    const res = await onSubmit({
      contact: v.contactId
        ? { contactId: v.contactId }
        : { email: v.email, phone: v.phone, display_name: v.display_name },
      memberId: v.memberId,
      doctorId: v.doctorId,
      appointmentId: v.appointmentId,
      notes: v.notes,
    });
    if (res && !res.ok) {
      setServerError(ERRORS[res.error ?? ""] ?? "No pudimos guardar. Probá de nuevo.");
    }
  });

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <input type="hidden" {...register("contactId")} />
      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Paciente</h2>
        {chosen ? (
          <div className="flex items-center justify-between rounded-md border border-neutral-200 px-3 py-2 text-sm">
            <span>{chosen.display_name || chosen.email || chosen.phone}</span>
            <button type="button" onClick={() => choose(null)} className="text-xs text-neutral-500 hover:underline">
              Cambiar
            </button>
          </div>
        ) : (
          <>
            <div className="flex gap-2">
              <input
                className={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar contacto por nombre, email o teléfono"
              />
              <button
                type="button"
                onClick={search}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100"
              >
                Buscar
              </button>
            </div>
            {hits.length > 0 && (
              <ul className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button
                      type="button"
                      onClick={() => choose(h)}
                      className="w-full px-3 py-2 text-left hover:bg-neutral-50"
                    >
                      {h.display_name || "Sin nombre"}{" "}
                      <span className="text-xs text-neutral-500">
                        {[h.email, h.phone].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-neutral-500">O cargá un contacto nuevo:</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Nombre" error={errors.display_name?.message}>
                <input className={input} {...register("display_name")} />
              </Field>
              <Field label="Email" error={errors.email?.message}>
                <input type="email" className={input} {...register("email")} />
              </Field>
              <Field label="Teléfono" error={errors.phone?.message}>
                <input className={input} {...register("phone")} />
              </Field>
            </div>
          </>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Socio (opcional)">
          <Controller
            control={control}
            name="memberId"
            render={({ field }) => (
              <Select
                value={String(field.value ?? "")}
                onChange={field.onChange}
                options={[{ value: "", label: "—" }, ...members.map((m) => ({ value: m.id, label: m.label }))]}
              />
            )}
          />
        </Field>
        <Field label="Médico (opcional)">
          <Controller
            control={control}
            name="doctorId"
            render={({ field }) => (
              <Select
                value={String(field.value ?? "")}
                onChange={field.onChange}
                options={[{ value: "", label: "—" }, ...doctors.map((d) => ({ value: d.id, label: d.label }))]}
              />
            )}
          />
        </Field>
        <Field label="ID de turno (opcional)">
          <input className={input} {...register("appointmentId")} />
        </Field>
      </section>

      <Field label="Notas">
        <textarea rows={3} className={input} {...register("notes")} />
      </Field>

      {serverError && (
        <p role="alert" className="text-sm text-red-600">
          {serverError}
        </p>
      )}
      <button
        type="submit"
        disabled={isSubmitting}
        className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
      >
        {isSubmitting && <Loader2 className="size-4 animate-spin" />}
        Crear expediente
      </button>
    </form>
  );
}
