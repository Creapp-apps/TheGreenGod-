import Link from "next/link";
import { Leaf, Plus } from "lucide-react";
import { getSessionProfile, canProfile } from "@/lib/auth/roles";
import { TYPE_LABEL, formatPct } from "@/lib/catalogo/strain";
import { StrainRowActions } from "@/components/admin/catalogo/strain-row-actions";
import { listStrains } from "./actions";

export const dynamic = "force-dynamic";

export default async function CatalogoAdminPage() {
  const [strains, profile] = await Promise.all([listStrains(), getSessionProfile()]);
  const isAdmin = canProfile(profile, "eliminar");
  const published = strains.filter((s) => s.published).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Catálogo</h1>
          <p className="text-sm text-neutral-500">
            {strains.length} genéticas · {published} publicadas en el sitio.{" "}
            <Link href="/catalogo" target="_blank" className="underline">Ver catálogo público</Link>
          </p>
        </div>
        <Link
          href="/admin/catalogo/nuevo"
          className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
        >
          <Plus className="size-4" /> Nueva genética
        </Link>
      </div>

      {strains.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-neutral-300 p-12 text-center">
          <Leaf className="size-8 text-neutral-400" strokeWidth={1.5} />
          <p className="mt-3 text-sm font-medium">Todavía no hay genéticas cargadas</p>
          <p className="mt-1 max-w-sm text-sm text-neutral-500">
            Cargá la primera con sus efectos y una foto. Se muestra en el sitio recién cuando la publicás.
          </p>
        </div>
      ) : (
        <ul className="tgg-stagger divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
          {strains.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-4 p-4">
              <div className="size-16 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                {s.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- miniatura del admin
                  <img src={s.image_url} alt="" className="size-full object-cover" />
                ) : (
                  <Leaf className="m-5 size-6 text-neutral-400" strokeWidth={1.5} aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-medium">
                  {s.name}
                  <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium">{TYPE_LABEL[s.type]}</span>
                  {s.published ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900">Publicada</span>
                  ) : (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">Borrador</span>
                  )}
                  {s.unavailable && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-900">No disponible</span>}
                </p>
                <p className="truncate text-sm text-neutral-500">
                  {[s.thc_pct != null && `THC ${formatPct(s.thc_pct, s.thc_pct_max)}`, s.cbd_pct != null && `CBD ${formatPct(s.cbd_pct, s.cbd_pct_max)}`, s.effects.slice(0, 3).join(", ")]
                    .filter(Boolean)
                    .join(" · ") || "Sin datos cargados"}
                </p>
              </div>
              <StrainRowActions id={s.id} name={s.name} published={s.published} isAdmin={isAdmin} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
