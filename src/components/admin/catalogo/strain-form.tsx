"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { removeStrainImage, saveStrain, uploadStrainImage } from "@/app/admin/catalogo/actions";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { Select } from "@/components/admin/ui/select";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import {
  EMPTY_PROFILE,
  STRAIN_TYPES,
  TYPE_LABEL,
  type Strain,
  type StrainProfile,
  type StrainInput,
} from "@/lib/catalogo/strain";
import { StrainRadar } from "@/components/ui/strain-radar";
import { StrainImagesInput, type PhotoChanges } from "./strain-images-input";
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

export function StrainForm({ strain, incluidaEn = [] }: { strain?: Strain; incluidaEn?: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState({
    name: strain?.name ?? "",
    type: (strain?.type ?? "hibrida") as string,
    description: strain?.description ?? "",
    lineage: strain?.lineage ?? "",
    thc_pct: strain?.thc_pct?.toString() ?? "",
    cbd_pct: strain?.cbd_pct?.toString() ?? "",
    thc_pct_max: strain?.thc_pct_max?.toString() ?? "",
    cbd_pct_max: strain?.cbd_pct_max?.toString() ?? "",
    effects: strain?.effects ?? [],
    uses: strain?.uses ?? [],
    flavors: strain?.flavors ?? [],
    profile: strain?.profile ?? (null as StrainProfile | null),
    published: strain?.published ?? false,
    unavailable: strain?.unavailable ?? false,
    sort_order: String(strain?.sort_order ?? 0),
    price_per_gram: strain?.price_per_gram?.toString().replace(".", ",") ?? "",
  });
  const [photos, setPhotos] = useState<PhotoChanges>([]);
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
      for (let i = 0; i < photos.length; i++) {
        const ch = photos[i];
        if (!ch) continue;
        if (ch === "remove") {
          await removeStrainImage(res.id, i + 1);
          continue;
        }
        const fd = new FormData();
        fd.set("image", ch);
        fd.set("slot", String(i + 1));
        const up = await uploadStrainImage(res.id, fd);
        if (!up.ok) {
          setError(
            up.error === "cupo_almacenamiento"
              ? "La genética se guardó, pero llegaste al cupo de almacenamiento de tu plan. Pedí una ampliación a MiONG."
              : "La genética se guardó, pero una foto no se pudo subir. Probá de nuevo.",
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
    <form onSubmit={submit} className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]" noValidate>
      <div className="min-w-0 space-y-6">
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
        <div className="space-y-3 sm:col-span-2">
          <p className="text-xs text-neutral-500">Los porcentajes casi nunca son exactos: cargá el rango (por ejemplo 18 a 25). Si es un valor fijo, dejá «hasta» vacío.</p>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="THC % desde" error={errors.thc_pct}>
              <input className={input} inputMode="decimal" placeholder="18" value={v.thc_pct} onChange={(e) => set("thc_pct", e.target.value)} />
            </Field>
            <Field label="THC % hasta" error={errors.thc_pct_max}>
              <input className={input} inputMode="decimal" placeholder="25" value={v.thc_pct_max} onChange={(e) => set("thc_pct_max", e.target.value)} />
            </Field>
            <Field label="CBD % desde" error={errors.cbd_pct}>
              <input className={input} inputMode="decimal" placeholder="0,5" value={v.cbd_pct} onChange={(e) => set("cbd_pct", e.target.value)} />
            </Field>
            <Field label="CBD % hasta" error={errors.cbd_pct_max}>
              <input className={input} inputMode="decimal" placeholder="1" value={v.cbd_pct_max} onChange={(e) => set("cbd_pct_max", e.target.value)} />
            </Field>
          </div>
        </div>
      </section>

      <Field label="Descripción" hint="Qué la distingue: aroma, sensación, para quién es." error={errors.description}>
        <textarea className={input} rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} />
      </Field>

      <section className="grid gap-4 sm:grid-cols-2">
        <Field label="Efectos" error={errors.effects}>
          <TagInput value={v.effects} onChange={(x) => set("effects", x)} placeholder="Escribí un efecto y Enter…" />
        </Field>
        <Field label="Usos orientativos" error={errors.uses}>
          <TagInput value={v.uses} onChange={(x) => set("uses", x)} placeholder="Escribí un uso y Enter…" />
        </Field>
        <Field label="Sabores y aromas" error={errors.flavors}>
          <TagInput value={v.flavors} onChange={(x) => set("flavors", x)} placeholder="Escribí un sabor y Enter…" />
        </Field>
      </section>

      </div>

      <aside className="space-y-4 xl:sticky xl:top-6">
        <section className="space-y-3 rounded-lg border border-neutral-200 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Perfil de la genética</h2>
              <p className="text-xs text-neutral-500">Arrastrá cada punta para calibrar sabor, potencia y efecto.</p>
            </div>
            {v.profile ? (
              <button type="button" onClick={() => set("profile", null)} className="shrink-0 text-xs text-neutral-500 underline hover:text-neutral-900">
                Quitar
              </button>
            ) : null}
          </div>
          {v.profile ? (
            <StrainRadar value={v.profile} onChange={(p) => set("profile", p)} className="mx-auto w-full max-w-[420px]" />
          ) : (
            <button
              type="button"
              onClick={() => set("profile", EMPTY_PROFILE)}
              className="w-full rounded-md border border-dashed border-neutral-300 px-3 py-8 text-sm text-neutral-600 hover:border-neutral-500 hover:bg-neutral-50"
            >
              Sin calibrar. Tocá para empezar.
            </button>
          )}
        </section>

        <section className="rounded-lg border border-neutral-200 p-4">
      <Field label="Fotos">
        <StrainImagesInput current={strain?.images ?? []} onChange={setPhotos} />
      </Field>
        </section>

      <section className="space-y-4 rounded-lg border border-neutral-200 p-4">
        <Checkbox
          label="Publicada en el catálogo del sitio"
          checked={v.published}
          onChange={(e) => set("published", e.target.checked)}
        />
        <Checkbox
          label="No disponible temporalmente (se sigue mostrando, con la marca)"
          checked={v.unavailable}
          onChange={(e) => set("unavailable", e.target.checked)}
        />
        <div className="space-y-1 text-sm">
          <p className="font-medium">Planes que la incluyen</p>
          <p className="text-neutral-700">{strain ? (incluidaEn.length > 0 ? incluidaEn.join(", ") : "Ningún plan todavía.") : "Se elige desde cada plan, una vez guardada la genética."}</p>
          <p className="text-xs text-neutral-500">Se tilda en <Link href="/admin/ajustes/planes" className="underline">Ajustes → Planes</Link>. Una genética nueva no entra en ningún plan hasta que se la agrega.</p>
        </div>
        <Field label="Precio por gramo (interno)" hint="Solo para el equipo: el paciente ya no lo ve (pide por plan)." error={errors.price_per_gram}>
          <input className={`${input} max-w-40`} inputMode="decimal" placeholder="10000" value={v.price_per_gram} onChange={(e) => set("price_per_gram", e.target.value)} />
        </Field>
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
      </aside>
    </form>
  );
}
