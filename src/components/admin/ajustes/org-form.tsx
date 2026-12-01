"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { CuitInput } from "@/components/admin/ui/cuit-input";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { saveOrgSettings } from "@/app/admin/ajustes/actions";
import { orgSchema, type OrgFormOutput, type OrgSettings, type OrgSettingsInput } from "@/lib/org/settings";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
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
      {hint && !error && <span className="block text-xs text-neutral-500">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function OrgForm({ defaultValues }: { defaultValues: OrgSettings }) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<OrgSettingsInput, unknown, OrgFormOutput>({
    resolver: zodResolver(orgSchema),
    defaultValues: {
      legal_name: defaultValues.legal_name ?? "",
      display_name: defaultValues.display_name ?? "",
      cuit: defaultValues.cuit ?? "",
      reprocann_registration: defaultValues.reprocann_registration ?? "",
      legal_address: defaultValues.legal_address ?? "",
      city: defaultValues.city ?? "",
      province: defaultValues.province ?? "",
      contact_email: defaultValues.contact_email ?? "",
      contact_phone: defaultValues.contact_phone ?? "",
      show_address: defaultValues.show_address,
      show_email: defaultValues.show_email,
      show_phone: defaultValues.show_phone,
    },
  });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    const res = await saveOrgSettings(values);
    if (res.ok) {
      setSaved(true);
      router.refresh();
      return;
    }
    if (res.fieldErrors) {
      for (const [k, message] of Object.entries(res.fieldErrors)) {
        setError(k as keyof OrgSettingsInput, { message });
      }
    }
    setServerError(res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : null);
  });

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Razón social" required error={errors.legal_name?.message}>
          <input className={input} {...register("legal_name")} />
        </Field>
        <Field label="CUIT" required error={errors.cuit?.message}>
          <Controller
            control={control}
            name="cuit"
            render={({ field }) => (
              <CuitInput
                value={String(field.value ?? "")}
                onChange={field.onChange}
                invalid={!!errors.cuit}
              />
            )}
          />
        </Field>
        <Field
          label="N° de inscripción REPROCANN"
          hint="Opcional. Si lo cargás, figura en la declaración jurada del paciente."
          error={errors.reprocann_registration?.message}
        >
          <input className={input} {...register("reprocann_registration")} />
        </Field>
        <Field
          label="Nombre público"
          hint="Cómo se muestra la organización en la web. Opcional."
          error={errors.display_name?.message}
        >
          <input className={input} {...register("display_name")} />
        </Field>
        <Field label="Domicilio legal" error={errors.legal_address?.message}>
          <input className={input} {...register("legal_address")} />
        </Field>
        <Field label="Ciudad" error={errors.city?.message}>
          <input className={input} {...register("city")} />
        </Field>
        <Field label="Provincia" error={errors.province?.message}>
          <input className={input} {...register("province")} />
        </Field>
        <Field label="Email de contacto" error={errors.contact_email?.message}>
          <input type="email" className={input} {...register("contact_email")} />
        </Field>
        <Field label="Teléfono de contacto" error={errors.contact_phone?.message}>
          <input className={input} inputMode="tel" {...register("contact_phone")} />
        </Field>
      </section>

      <section className="space-y-3 rounded-lg border border-neutral-200 p-4">
        <div>
          <h2 className="text-sm font-semibold">Pie de página del sitio</h2>
          <p className="text-xs text-neutral-500">
            Elegí qué datos de contacto se muestran al público. Si un dato está vacío o lo ocultás, no aparece.
          </p>
        </div>
        <Checkbox label="Mostrar domicilio (domicilio legal, ciudad y provincia)" {...register("show_address")} />
        <Checkbox label="Mostrar email de contacto" {...register("show_email")} />
        <Checkbox label="Mostrar teléfono de contacto" {...register("show_phone")} />
      </section>

      {serverError && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {serverError}
        </p>
      )}
      <SuccessModal
        open={saved}
        onClose={() => setSaved(false)}
        message="¡Ajustes de la ONG guardados!"
      />

      <button
        type="submit"
        disabled={isSubmitting}
        className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60"
      >
        {isSubmitting && <Loader2 className="size-4 animate-spin" />}
        Guardar cambios
      </button>
    </form>
  );
}
