"use client";

import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import type { MemberInput } from "@/app/admin/socios/actions";
import {
  memberSchema,
  type MemberFormInput,
  type MemberFormOutput,
} from "./member-schema";
import { Select } from "@/components/admin/ui/select";
import { DatePicker } from "@/components/admin/ui/date-picker";
import { Checkbox } from "@/components/admin/ui/checkbox";

export type MemberFormMode = "alta" | "edicion" | "conversion";

type Props = {
  defaultValues?: Partial<MemberFormInput>;
  mode: MemberFormMode;
  onSubmit: (values: MemberInput) => Promise<{ ok: boolean; error?: string } | void>;
};

const SUBMIT_LABEL: Record<MemberFormMode, string> = {
  alta: "Crear socio",
  edicion: "Guardar cambios",
  conversion: "Convertir en socio",
};

const ERRORS: Record<string, string> = {
  dni_duplicado: "Ya existe un socio con ese DNI.",
  ya_socio: "Este contacto ya es socio.",
  cupo_socios: "Llegaste al cupo de socios de tu plan. Pedí una ampliación a MiONG.",
  contacto_error: "No pudimos guardar el contacto. Probá de nuevo.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
  no_encontrado: "No encontramos el socio.",
};

const input =
  "w-full rounded-md border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

function Field({
  label,
  error,
  required,
  children,
}: {
  label: string;
  error?: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">
        {label}
        {required && " *"}
      </span>
      {children}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function MemberForm({ defaultValues, mode, onSubmit }: Props) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<MemberFormInput, unknown, MemberFormOutput>({
    resolver: zodResolver(memberSchema),
    defaultValues: { cultivation_active: false, ...defaultValues },
  });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    const res = await onSubmit(values as MemberInput);
    if (res && !res.ok) {
      setServerError(ERRORS[res.error ?? ""] ?? "No pudimos guardar. Probá de nuevo.");
    } else if (mode === "edicion") {
      setSaved(true);
    }
  });

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" required error={errors.first_name?.message}>
          <input className={input} {...register("first_name")} />
        </Field>
        <Field label="Apellido" required error={errors.last_name?.message}>
          <input className={input} {...register("last_name")} />
        </Field>
        <Field label="DNI" required error={errors.dni?.message}>
          <input className={input} inputMode="numeric" {...register("dni")} />
        </Field>
        <Field label="Fecha de nacimiento" error={errors.birth_date?.message}>
          <Controller
            control={control}
            name="birth_date"
            render={({ field }) => (
              <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Fecha de nacimiento" />
            )}
          />
        </Field>
        <Field label="Domicilio" error={errors.address?.message}>
          <input className={input} {...register("address")} />
        </Field>
        <Field label="Provincia" error={errors.province?.message}>
          <input className={input} {...register("province")} />
        </Field>
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Teléfono" error={errors.phone?.message}>
          <input className={input} inputMode="tel" {...register("phone")} />
        </Field>
        <Field label="Email" error={errors.email?.message}>
          <input type="email" className={input} {...register("email")} />
        </Field>
        <Field label="Nombre para mostrar" error={errors.display_name?.message}>
          <input className={input} {...register("display_name")} />
        </Field>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Field label="Cuota (monto)" error={errors.fee_amount?.message}>
          <input
            type="number"
            min={0}
            step="0.01"
            className={input}
            {...register("fee_amount")}
          />
        </Field>
        <Field label="Periodicidad" error={errors.fee_period?.message}>
          <Controller
            control={control}
            name="fee_period"
            render={({ field }) => (
              <Select
                aria-label="Periodicidad"
                value={String(field.value ?? "")}
                onChange={field.onChange}
                options={[
                  { value: "", label: "Sin definir" },
                  { value: "mensual", label: "Mensual" },
                  { value: "anual", label: "Anual" },
                ]}
              />
            )}
          />
        </Field>
        <Field label="Próxima cuota" error={errors.next_due_date?.message}>
          <Controller
            control={control}
            name="next_due_date"
            render={({ field }) => (
              <DatePicker value={String(field.value ?? "")} onChange={field.onChange} aria-label="Próxima cuota" />
            )}
          />
        </Field>
      </section>

      <Checkbox label="Cultivo activo" {...register("cultivation_active")} />

      <Field label="Notas" error={errors.notes?.message}>
        <textarea rows={4} className={input} {...register("notes")} />
      </Field>

      {serverError && (
        <p role="alert" className="text-sm text-red-600">
          {serverError}
        </p>
      )}
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Cambios guardados!" />

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
      >
        {isSubmitting && <Loader2 className="size-4 animate-spin" />}
        {SUBMIT_LABEL[mode]}
      </button>
    </form>
  );
}
