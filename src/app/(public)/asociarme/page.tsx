import type { Metadata } from "next";
import { ReprocannGate } from "@/components/publico/asociacion/reprocann-gate";
import { AsociarmeFaq, Benefits, FinalCta, Needs, Paths, TrustSeals } from "@/components/publico/asociarme/sections";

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
  const sp = await searchParams;
  const initial = sp.reprocann === "si" ? "si" : null;

  return (
    <div className="flex-1 bg-pub-night">
      <section id="empezar" className="scroll-mt-4">
        <div className="mx-auto grid max-w-5xl items-center gap-10 px-4 pb-16 pt-28 sm:px-6 md:grid-cols-[1fr_1.1fr] md:pb-20 md:pt-32">
          <div className="max-md:text-center">
            <p className="text-sm font-semibold uppercase tracking-wide text-pub-lime">Club social de cultivo · ONG</p>
            <h1 className="mt-3 font-pub-serif text-4xl font-semibold leading-[1.1] text-pub-on-night sm:text-5xl">
              Sumate al club
            </h1>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-pub-on-night-dim max-md:mx-auto">
              Asociarte es el primer paso. Según tu situación con el REPROCANN te llevamos al camino correcto,
              siempre dentro del marco de la Ley 27.350.
            </p>
            <TrustSeals />
          </div>

          <div className="rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
            <ReprocannGate initial={initial} />
          </div>
        </div>
      </section>

      <Benefits />
      <Paths />
      <Needs />
      <AsociarmeFaq />
      <FinalCta />
    </div>
  );
}
