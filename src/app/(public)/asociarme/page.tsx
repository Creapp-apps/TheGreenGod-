import type { Metadata } from "next";
import { ReprocannGate } from "@/components/publico/asociacion/reprocann-gate";
import { AsociarmeFaq, Benefits, FinalCta, Needs, Paths, TrustSeals } from "@/components/publico/asociarme/sections";
import { PageHero } from "@/components/publico/landing/page-hero";
import { getBranding } from "@/lib/brand/branding";
import { metaName } from "@/lib/brand/metadata";
import { getLandingMedia } from "@/lib/landing/public-media";
import { getSiteCopy } from "@/lib/site-copy/public";
import { tx } from "@/lib/site-copy/copy";

export async function generateMetadata(): Promise<Metadata> {
  const name = metaName(await getBranding());
  return {
    title: "Asociarme",
    description: `Sumate a ${name}: ONG constituida e inscripta en el REPROCANN, con médicos del REFEPS y acompañamiento en todo el trámite.`,
  };
}

export default async function AsociarmePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [sp, media, copy] = await Promise.all([searchParams, getLandingMedia(), getSiteCopy()]);
  const initial = sp.reprocann === "si" ? "si" : null;

  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.asociarme}
        eyebrow={tx(copy.v, "asociarme.eyebrow")}
        title={tx(copy.v, "asociarme.title")}
        compact
        tall
        lead={tx(copy.v, "asociarme.lead")}
        aside={
          <div id="empezar" className="scroll-mt-24">
            {/* Panel principal: borde de luz que gira, igual que el CTA de la portada */}
            <div className="relative overflow-hidden rounded-3xl p-[3px]">
              <div
                aria-hidden
                className="cta-anim absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2"
                style={{ background: "conic-gradient(from 0deg, transparent 0 55%, var(--color-pub-lime) 80%, color-mix(in srgb, var(--color-pub-lime), white 55%) 92%, transparent 100%)", animation: "cta-spin 3.6s linear infinite" }}
              />
              <div className="relative rounded-[1.35rem] bg-pub-night/90 p-6 backdrop-blur-xl sm:p-8">
                <ReprocannGate initial={initial} />
              </div>
            </div>
          </div>
        }
      >
        <TrustSeals />
      </PageHero>

      <div className="relative z-10">
        <Benefits />
        <Paths />
        <Needs />
        <AsociarmeFaq copy={copy.v} items={copy.faq} />
        <FinalCta cfg={media.outro} />
      </div>
    </div>
  );
}
