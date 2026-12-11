import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Clock, FileCheck2, KeyRound, MapPin, Scale, UserCheck } from "lucide-react";
import { GUIAS } from "@/lib/publico/guias";
import { getLandingMedia } from "@/lib/landing/public-media";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import { CtaBand } from "@/components/publico/landing/cta-band";
import { getSiteCopy } from "@/lib/site-copy/public";
import { tx } from "@/lib/site-copy/copy";

export const metadata: Metadata = {
  title: "Guías",
  description:
    "Guías claras y paso a paso: crear tu cuenta en Mi Argentina, tramitar el REPROCANN y entender la Ley 27.350.",
};

const ICON = { "mi-argentina": UserCheck, reprocann: FileCheck2, "ley-27350": Scale, "codigo-vinculacion": KeyRound, "domicilio-cultivo": MapPin } as const;

export default async function GuiasPage() {
  const [media, { v: copy }] = await Promise.all([getLandingMedia(), getSiteCopy()]);
  return (
    <>
      <PageHero
        cfg={media.guias}
        eyebrow={tx(copy, "guias.eyebrow")}
        title={tx(copy, "guias.title")}
        lead={
          <>
            <span className="font-bold text-pub-on-night">{tx(copy, "guias.lead_strong")}</span>{" "}
            {tx(copy, "guias.lead")}
          </>
        }
      />

      <section className="relative z-10 bg-pub-night pb-[14vh] text-pub-on-night" aria-label="Listado de guías">
        <ScrollReveal className="mx-auto max-w-[1400px] px-5 sm:px-[4.5vw]" scrub>
          <ul className="border-b border-pub-line-dark">
            {GUIAS.map((g) => {
              const Icon = ICON[g.slug];
              return (
                <li key={g.slug} data-rv className="border-t border-pub-line-dark">
                  <Link
                    href={`/guias/${g.slug}`}
                    className="group relative grid items-center gap-5 overflow-hidden px-1 py-9 transition-colors duration-500 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pub-lime md:grid-cols-[170px_1fr_auto] md:gap-10 md:px-6 md:py-12"
                  >
                    {/* Barrido lima al pasar el mouse */}
                    <span aria-hidden className="absolute inset-0 origin-bottom scale-y-0 bg-pub-lime transition-transform duration-500 ease-[cubic-bezier(.7,0,.2,1)] group-hover:scale-y-100 group-focus-visible:scale-y-100" />
                    <span className="relative font-[family-name:var(--font-oswald)] text-[clamp(64px,9vw,150px)] font-semibold leading-[.8] text-pub-lime transition-colors duration-500 group-hover:text-pub-night group-focus-visible:text-pub-night">
                      0{g.n}
                    </span>
                    <div className="relative transition-colors duration-500 group-hover:text-pub-night group-focus-visible:text-pub-night">
                      <p className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[.16em] opacity-80">
                        <Icon className="size-4" aria-hidden="true" /> Guía {g.n} · {g.kind}
                      </p>
                      <h2 className="mt-3 max-w-[22ch] font-pub-serif text-[clamp(28px,3.6vw,58px)] font-bold leading-[.98] tracking-[-.04em]">{g.title}</h2>
                      <p className="mt-3 max-w-[60ch] text-base leading-relaxed opacity-80 md:text-lg">{g.short}</p>
                    </div>
                    <div className="relative flex items-center gap-4 transition-colors duration-500 group-hover:text-pub-night group-focus-visible:text-pub-night md:flex-col md:items-end md:gap-5">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-current px-3 py-1 text-sm opacity-80">
                        <Clock className="size-4" aria-hidden="true" /> {g.minutes} min
                      </span>
                      <span className="flex size-14 items-center justify-center rounded-full border-2 border-current transition-transform duration-500 group-hover:rotate-45 md:size-16">
                        <ArrowUpRight className="size-7" aria-hidden="true" />
                        <span className="sr-only">Leer guía</span>
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </ScrollReveal>
      </section>

      <CtaBand cfg={media.outro} title={tx(copy, "guias.cta_title")} text={tx(copy, "guias.cta_text")} href="/asociarme" label={tx(copy, "guias.cta_button")} />
    </>
  );
}
