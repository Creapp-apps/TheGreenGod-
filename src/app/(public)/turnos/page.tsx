import type { Metadata } from "next";
import { BookingFlow } from "@/components/publico/booking-flow";
import { getPublicDoctors } from "@/app/(public)/actions";
import { getClubTz } from "@/lib/time/zone";

export const metadata: Metadata = {
  title: "Reservar consulta médica",
  description:
    "Elegí profesional y horario para tu consulta médica del REPROCANN. Nuestro equipo te contacta para confirmar y coordinar el pago.",
};

export const dynamic = "force-dynamic";

export default async function TurnosPage() {
  const [doctors, tz] = await Promise.all([getPublicDoctors(), getClubTz()]);
  return (
    <>
      <section className="bg-pub-night">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-28 sm:px-6 md:pb-20 md:pt-32">
          <p className="text-sm font-semibold uppercase tracking-wide text-pub-lime">
            Club social de cultivo · ONG
          </p>
          <h1 className="mt-3 max-w-2xl font-pub-serif text-4xl font-semibold leading-[1.05] text-pub-on-night sm:text-5xl">
            Reservá tu consulta médica
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-pub-on-night-dim">
            Elegí profesional y horario, y dejanos tus datos. La reserva queda pendiente: una
            persona de nuestro equipo te contacta para confirmarla y coordinar el pago.
          </p>
        </div>
      </section>
      <section className="mx-auto max-w-3xl px-4 py-12 sm:px-6" aria-label="Reserva">
        <BookingFlow doctors={doctors} tz={tz} />
      </section>
    </>
  );
}
