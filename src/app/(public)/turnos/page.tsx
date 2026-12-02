import type { Metadata } from "next";
import { BookingFlow } from "@/components/publico/booking-flow";
import { getPublicDoctors } from "@/app/(public)/actions";
import { getClubTz } from "@/lib/time/zone";
import { getLandingMedia } from "@/lib/landing/public-media";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";

export const metadata: Metadata = {
  title: "Reservar consulta médica",
  description:
    "Elegí profesional y horario para tu consulta médica del REPROCANN. Nuestro equipo te contacta para confirmar y coordinar el pago.",
};

export const dynamic = "force-dynamic";

export default async function TurnosPage() {
  const [doctors, tz, media] = await Promise.all([getPublicDoctors(), getClubTz(), getLandingMedia()]);
  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.turnos}
        eyebrow="Club social de cultivo · ONG"
        title="Turnos"
        lead={
          <>
            <span className="font-bold text-pub-on-night">Reservá tu consulta médica.</span> Elegí profesional y horario, y dejanos tus datos. La reserva queda pendiente: una persona de nuestro equipo te contacta para confirmarla y coordinar el pago.
          </>
        }
      />
      <section className="relative z-10 px-4 pb-[14vh] sm:px-6" aria-label="Reserva">
        <ScrollReveal className="mx-auto max-w-3xl">
          <div data-rv className="pub-dark rounded-3xl border border-pub-line-dark bg-pub-night-2/70 p-6 shadow-2xl shadow-black/40 backdrop-blur-xl sm:p-10">
            <BookingFlow doctors={doctors} tz={tz} />
          </div>
        </ScrollReveal>
      </section>
    </div>
  );
}
