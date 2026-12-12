"use client";

import { SuccessModal } from "@/components/admin/ui/success-modal";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { uploadDoctorPhoto, type DoctorInput } from "@/app/admin/medicos/actions";
import { AvatarCropper } from "./avatar-cropper";
import {
  doctorSchema,
  type DoctorFormInput,
  type DoctorFormOutput,
} from "./doctor-schema";

type Props = {
  defaultValues?: Partial<DoctorFormInput>;
  mode: "alta" | "edicion";
  /** En edición, id del médico (para subir la foto). */
  doctorId?: string;
  avatarUrl?: string | null;
  onSubmit: (
    values: DoctorInput,
  ) => Promise<{ ok: boolean; doctorId?: string; error?: string } | void>;
};

const ERRORS: Record<string, string> = {
  nombre_requerido: "Ingresá el nombre.",
  no_autorizado: "Tu sesión expiró. Volvé a iniciar sesión.",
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

export function DoctorForm({ defaultValues, mode, doctorId, avatarUrl = null, onSubmit }: Props) {
  const router = useRouter();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DoctorFormInput, unknown, DoctorFormOutput>({
    resolver: zodResolver(doctorSchema),
    defaultValues,
  });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    setSaved(false);
    const res = await onSubmit(values as DoctorInput);
    if (res && !res.ok) {
      setServerError(ERRORS[res.error ?? ""] ?? "No pudimos guardar. Probá de nuevo.");
      return;
    }
    const id = doctorId ?? res?.doctorId;
    if (photo && id) {
      const fd = new FormData();
      fd.append("photo", photo, "foto.webp");
      const up = await uploadDoctorPhoto(id, fd);
      if (!up.ok) {
        setServerError(
          up.error === "foto_muy_grande"
            ? "La foto es muy pesada."
            : up.error === "cupo_almacenamiento"
              ? "Guardamos los datos, pero llegaste al cupo de almacenamiento de tu plan. Pedí una ampliación a MiONG."
              : "Guardamos los datos, pero no pudimos subir la foto. Probá de nuevo desde la edición.",
        );
        if (mode === "alta") router.push(`/admin/medicos/${id}`);
        return;
      }
    }
    if (mode === "alta" && id) router.push(`/admin/medicos/${id}`);
    else {
      setSaved(true);
      router.refresh();
    }
  });

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <section className="space-y-1">
        <span className="text-xs font-medium text-neutral-600">Foto de perfil</span>
        <AvatarCropper value={avatarUrl} onChange={setPhoto} />
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre completo" required error={errors.full_name?.message}>
          <input className={input} {...register("full_name")} />
        </Field>
        <Field label="Especialidad" error={errors.especialidad?.message}>
          <input className={input} {...register("especialidad")} />
        </Field>
        <Field label="Matrícula" error={errors.matricula?.message}>
          <input className={input} {...register("matricula")} />
        </Field>
        <Field label="REFEPS" error={errors.refeps?.message}>
          <input className={input} {...register("refeps")} />
        </Field>
        <Field label="Monto de la consulta" error={errors.fee_amount?.message}>
          <input
            type="number"
            min={0}
            step="0.01"
            className={input}
            {...register("fee_amount")}
          />
        </Field>
      </section>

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
        {mode === "alta" ? "Crear médico" : "Guardar cambios"}
      </button>
    </form>
  );
}
