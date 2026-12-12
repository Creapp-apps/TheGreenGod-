import type { Metadata } from "next";
import { LinkCodeGate } from "@/components/publico/turnos/link-code-gate";
import { getPublicBookingSetup } from "@/app/(public)/actions";
import { getLandingMedia } from "@/lib/landing/public-media";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import { getSiteCopy } from "@/lib/site-copy/public";
import { tx } from "@/lib/site-copy/copy";

export const metadata: Metadata = {
  title: "Reservar consulta médica",
  description:
    "Elegí profesional y horario para tu consulta médica del REPROCANN. Nuestro equipo te contacta para confirmar y coordinar el pago.",
};

export const dynamic = "force-dynamic";

export default async function TurnosPage() {
  const [{ doctors, tz, consulta, payments }, media, { v: copy }] = await Promise.all([getPublicBookingSetup(), getLandingMedia(), getSiteCopy()]);
  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.turnos}
        eyebrow={tx(copy, "turnos.eyebrow")}
        title={tx(copy, "turnos.title")}
        lead={
          <>
            <span className="font-bold text-pub-on-night">{tx(copy, "turnos.lead_strong")}</span> {tx(copy, "turnos.lead")}
          </>
        }
      />
      <section className="relative z-10 px-4 pb-[14vh] sm:px-6" aria-label="Reserva">
        <ScrollReveal className="mx-auto max-w-3xl">
          <div data-rv className="pub-dark rounded-3xl border border-pub-line-dark bg-pub-night-2/70 p-6 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-10">
            <LinkCodeGate doctors={doctors} tz={tz} consulta={consulta} payments={payments} />
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
