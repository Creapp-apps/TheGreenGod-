"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { removeStrainImage, saveStrain, uploadStrainImage } from "@/app/admin/catalogo/actions";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { Select } from "@/components/admin/ui/select";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import {
  EFFECT_SUGGESTIONS,
  STRAIN_TYPES,
  TERPENE_SUGGESTIONS,
  TYPE_LABEL,
  USE_SUGGESTIONS,
  type Strain,
  type StrainInput,
} from "@/lib/catalogo/strain";
import { StrainImageInput } from "./strain-image-input";
import { TagInput } from "./tag-input";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-xs font-medium text-neutral-600">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-neutral-500">{hint}</span>}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </div>
  );
}

const ERR: Record<string, string> = {
  error_guardar: "No pudimos guardar. Probá de nuevo.",
  no_encontrada: "No encontramos la genética.",
  no_encontrado: "No encontramos la genética.",
  slug_duplicado: "Ya existe una genética con ese nombre.",
  datos_invalidos: "Revisá los campos marcados.",
};

export function StrainForm({ strain }: { strain?: Strain }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState({
    name: strain?.name ?? "",
    type: (strain?.type ?? "hibrida") as string,
    description: strain?.description ?? "",
    lineage: strain?.lineage ?? "",
    thc_pct: strain?.thc_pct?.toString() ?? "",
    cbd_pct: strain?.cbd_pct?.toString() ?? "",
    terpenes: strain?.terpenes ?? [],
    effects: strain?.effects ?? [],
    uses: strain?.uses ?? [],
    flavors: strain?.flavors ?? [],
    published: strain?.published ?? false,
    sort_order: String(strain?.sort_order ?? 0),
  });
  const [image, setImage] = useState<Blob | null | "remove">(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((s) => ({ ...s, [k]: val }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErrors({});
    start(async () => {
      const res = await saveStrain(strain?.id ?? null, v as unknown as StrainInput);
      if (!res.ok || !res.id) {
        setErrors(res.fieldErrors ?? {});
        setError(ERR[res.error ?? ""] ?? "No pudimos guardar.");
        return;
      }
      if (image === "remove") await removeStrainImage(res.id);
      else if (image) {
        const fd = new FormData();
        fd.set("image", image);
        const up = await uploadStrainImage(res.id, fd);
        if (!up.ok) {
          setError(
            up.error === "cupo_almacenamiento"
              ? "La genética se guardó, pero llegaste al cupo de almacenamiento de tu plan. Pedí una ampliación a MiONG."
              : "La genética se guardó, pero la foto no se pudo subir. Probá de nuevo.",
          );
          router.replace(`/admin/catalogo/${res.id}`);
          return;
        }
      }
      setSaved(true);
      setTimeout(() => router.push("/admin/catalogo"), 1300);
    });
  }

  return (
    <form onSubmit={submit} className="max-w-3xl space-y-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre *" error={errors.name}>
          <input className={input} value={v.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <Field label="Tipo *" error={errors.type}>
          <Select
            value={v.type}
            onChange={(x) => set("type", x)}
            options={STRAIN_TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
          />
        </Field>
        <Field label="Genética / cruce" hint="Por ejemplo: Blueberry × Haze." error={errors.lineage}>
          <input className={input} value={v.lineage} onChange={(e) => set("lineage", e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="THC %" error={errors.thc_pct}>
            <input className={input} inputMode="decimal" value={v.thc_pct} onChange={(e) => set("thc_pct", e.target.value)} />
          </Field>
          <Field label="CBD %" error={errors.cbd_pct}>
            <input className={input} inputMode="decimal" value={v.cbd_pct} onChange={(e) => set("cbd_pct", e.target.value)} />
          </Field>
        </div>
      </section>

      <Field label="Descripción" hint="Qué la distingue: aroma, sensación, para quién es." error={errors.description}>
        <textarea className={input} rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} />
      </Field>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Efectos" error={errors.effects}>
          <TagInput value={v.effects} onChange={(x) => set("effects", x)} suggestions={EFFECT_SUGGESTIONS} placeholder="Relajante…" />
        </Field>
        <Field label="Usos orientativos" error={errors.uses}>
          <TagInput value={v.uses} onChange={(x) => set("uses", x)} suggestions={USE_SUGGESTIONS} placeholder="Insomnio…" />
        </Field>
        <Field label="Terpenos" error={errors.terpenes}>
          <TagInput value={v.terpenes} onChange={(x) => set("terpenes", x)} suggestions={TERPENE_SUGGESTIONS} placeholder="Mirceno…" />
        </Field>
        <Field label="Sabores y aromas" error={errors.flavors}>
          <TagInput value={v.flavors} onChange={(x) => set("flavors", x)} placeholder="Cítrico, dulce…" />
        </Field>
      </section>

      <Field label="Foto">
        <StrainImageInput current={strain?.image_url ?? null} onChange={setImage} />
      </Field>

      <section className="grid gap-4 rounded-lg border border-neutral-200 p-4 sm:grid-cols-2">
        <Checkbox
          label="Publicada en el catálogo del sitio"
          checked={v.published}
          onChange={(e) => set("published", e.target.checked)}
        />
        <Field label="Orden" hint="Menor número aparece primero." error={errors.sort_order}>
          <input className={`${input} max-w-28`} inputMode="numeric" value={v.sort_order} onChange={(e) => set("sort_order", e.target.value)} />
        </Field>
      </section>

      {error && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Genética guardada!" />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60"
        >
          {pending && <Loader2 className="size-4 animate-spin" />}
          Guardar
        </button>
        <button type="button" onClick={() => router.push("/admin/catalogo")} className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100">
          Cancelar
        </button>
      </div>
    </form>
  );
}
