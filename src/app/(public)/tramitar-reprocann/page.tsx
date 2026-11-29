import type { Metadata } from "next";
import Link from "next/link";
import { WizardStepper } from "@/components/publico/wizard-stepper";
import { WIZARD_STEPS } from "@/lib/publico/wizard";

export const metadata: Metadata = {
  title: "Tramitar el REPROCANN, paso a paso",
  description:
    "Guía para tramitar tu inscripción en el REPROCANN: qué hacer, en qué orden y cuándo reservar tu consulta médica.",
};

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";
const btnPrimary = `inline-flex min-h-11 items-center rounded-md bg-pub-green-700 px-6 text-base font-semibold text-white hover:bg-pub-green-800 ${focus}`;
const btnSecondary = `inline-flex min-h-11 items-center rounded-md border border-pub-green-700 px-6 text-base font-semibold text-pub-green-700 hover:bg-pub-mist ${focus}`;
const wrap = "mx-auto max-w-6xl px-4 sm:px-6";

export default function TramitarReprocannPage() {
  return (
    <>
      <section className="border-b border-pub-line bg-pub-mist">
        <div className={`${wrap} py-12 md:py-16`}>
          <h1 className="max-w-2xl font-pub-serif text-4xl font-semibold leading-[1.1] text-pub-ink sm:text-5xl">
            Tu trámite del REPROCANN, paso a paso
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-pub-muted">
            Son {WIZARD_STEPS.length} pasos. Algunos los hacés vos en las plataformas del Estado y
            en otros te acompañamos nosotros. Los plazos de resolución dependen del Ministerio de
            Salud.
          </p>
        </div>
      </section>

      <section className={`${wrap} py-14`} aria-label="Pasos del trámite">
        <WizardStepper steps={WIZARD_STEPS} />
      </section>

      <section className="border-t border-pub-line bg-pub-mist py-14" aria-labelledby="siguiente">
        <div className={wrap}>
          <h2
            id="siguiente"
            className="font-pub-serif text-3xl font-semibold leading-tight text-pub-ink"
          >
            ¿Cómo seguimos?
          </h2>
          <p className="mt-3 max-w-xl leading-relaxed text-pub-muted">
            Podés reservar tu consulta médica ahora o dejarnos tus datos para que te contactemos.
            No te compromete a nada.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/turnos" className={btnPrimary}>
              Reservar mi consulta
            </Link>
            <Link href="/#contacto" className={btnSecondary}>
              Dejar mis datos
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
