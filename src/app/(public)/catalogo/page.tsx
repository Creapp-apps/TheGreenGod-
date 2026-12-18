import type { Metadata } from "next";
import Link from "next/link";
import { Leaf } from "lucide-react";
import { getPublishedStrains } from "@/lib/catalogo/public";
import { getLandingMedia } from "@/lib/landing/public-media";
import { CatalogView } from "@/components/publico/catalogo/catalog-view";
import { PageHero } from "@/components/publico/landing/page-hero";
import { getSiteCopy } from "@/lib/site-copy/public";
import { tx } from "@/lib/site-copy/copy";
import { AvisoLegal } from "@/components/legal/aviso-legal";

export const metadata: Metadata = {
  title: "Catálogo de genéticas",
  description: "Conocé las genéticas del club: tipo, perfil de cannabinoides y efectos.",
};

// Dinámica (la define el layout): el catálogo es el de la ONG del Host, no se cachea entre ONG.

export default async function CatalogoPage() {
  const [strains, media, { v: copy }] = await Promise.all([getPublishedStrains(), getLandingMedia(), getSiteCopy()]);
  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.catalogo}
        eyebrow={tx(copy, "catalogo.eyebrow")}
        title={tx(copy, "catalogo.title")}
        lead={tx(copy, "catalogo.lead")}
      />
      <div className="relative z-10 pt-6">
        <div className="mx-auto max-w-3xl px-4 pb-4 sm:px-6"><AvisoLegal nivel="pie" /></div>
        {strains.length > 0 ? (
          <CatalogView strains={strains} />
        ) : (
          <section className="mx-auto max-w-xl px-4 pb-24 text-center sm:px-6">
            <div className="rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-8 backdrop-blur">
              <Leaf className="mx-auto size-9 text-pub-lime" strokeWidth={1.5} aria-hidden="true" />
              <h2 className="mt-4 font-pub-serif text-3xl font-bold tracking-[-.03em]">Estamos preparando el catálogo</h2>
              <p className="mt-2 text-pub-on-night-dim">
                Muy pronto vas a encontrar acá todas las genéticas con sus fichas completas. Mientras tanto, podés empezar tu asociación.
              </p>
              <Link href="/asociarme" className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-pub-lime px-7 text-base font-bold text-pub-night hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
                Quiero asociarme
              </Link>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
