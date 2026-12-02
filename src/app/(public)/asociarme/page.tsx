import type { Metadata } from "next";
import { ReprocannGate } from "@/components/publico/asociacion/reprocann-gate";
import { AsociarmeFaq, Benefits, FinalCta, Needs, Paths, TrustSeals } from "@/components/publico/asociarme/sections";
import { PageHero } from "@/components/publico/landing/page-hero";
import { getLandingMedia } from "@/lib/landing/public-media";

export const metadata: Metadata = {
  title: "Asociarme",
  description:
    "Sumate a The Green God: ONG constituida e inscripta en el REPROCANN, con médicos del REFEPS y acompañamiento en todo el trámite.",
};

export default async function AsociarmePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [sp, media] = await Promise.all([searchParams, getLandingMedia()]);
  const initial = sp.reprocann === "si" ? "si" : null;

  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.asociarme}
        eyebrow="Club social de cultivo · ONG"
        title="Sumate al club"
        compact
        tall
        lead="Asociarte es el primer paso. Según tu situación con el REPROCANN te llevamos al camino correcto, siempre dentro del marco de la Ley 27.350."
        aside={
          <div id="empezar" className="scroll-mt-24">
            {/* Panel principal: borde de luz que gira, igual que el CTA de la portada */}
            <div className="relative overflow-hidden rounded-3xl p-[3px]">
              <div
                aria-hidden
                className="cta-anim absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2"
                style={{ background: "conic-gradient(from 0deg, transparent 0 55%, #b8f24a 80%, #eaffb0 92%, transparent 100%)", animation: "cta-spin 3.6s linear infinite" }}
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
        <AsociarmeFaq />
        <FinalCta cfg={media.outro} />
      </div>
    </div>
  );
}
