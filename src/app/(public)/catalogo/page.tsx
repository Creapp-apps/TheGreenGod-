import type { Metadata } from "next";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { getPublishedStrains } from "@/lib/catalogo/public";
import { CatalogView } from "@/components/publico/catalogo/catalog-view";

export const metadata: Metadata = {
  title: "Catálogo de genéticas",
  description: "Conocé las genéticas del club: tipo, perfil de cannabinoides, terpenos y efectos.",
};

// Se regenera al editar el catálogo desde el panel; el margen es solo una red de seguridad.
export const revalidate = 300;

export default async function CatalogoPage() {
  const strains = await getPublishedStrains();
  return (
    <div className="flex-1 bg-pub-night">
      <section>
        <div className="mx-auto max-w-3xl px-4 pb-10 pt-28 text-center sm:px-6 md:pt-32">
          <p className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-pub-lime">
            <Leaf className="size-4" aria-hidden="true" /> Catálogo
          </p>
          <h1 className="mt-3 font-pub-serif text-4xl font-semibold leading-[1.05] text-pub-on-night sm:text-5xl">
            Las genéticas del club
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-pub-on-night-dim">
            Explorá cada genética: su perfil de cannabinoides, terpenos, efectos y sabores. Filtrá por tipo o por lo que
            estás buscando.
          </p>
        </div>
      </section>
      {strains.length > 0 ? (
        <CatalogView strains={strains} />
      ) : (
        <section className="mx-auto max-w-xl px-4 pb-24 text-center sm:px-6">
          <div className="rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-8">
            <Leaf className="mx-auto size-9 text-pub-lime" strokeWidth={1.5} aria-hidden="true" />
            <h2 className="mt-4 font-pub-serif text-2xl font-semibold text-pub-on-night">Estamos preparando el catálogo</h2>
            <p className="mt-2 text-pub-on-night-dim">
              Muy pronto vas a encontrar acá todas las genéticas con sus fichas completas. Mientras tanto, podés empezar tu asociación.
            </p>
            <Link href="/asociarme" className="mt-6 inline-flex min-h-11 items-center justify-center rounded-md bg-pub-lime px-6 text-sm font-semibold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
              Quiero asociarme
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
