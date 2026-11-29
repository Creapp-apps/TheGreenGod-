import { Faq } from "@/components/publico/faq";
import { LeadForm } from "@/components/publico/lead-form";
import { Hero } from "@/components/publico/home/hero";
import { SocialBand } from "@/components/publico/home/social-band";
import { ComoFunciona } from "@/components/publico/home/como-funciona";

const wrap = "mx-auto max-w-6xl px-4 sm:px-6";
const h2 = "font-pub-serif text-3xl font-semibold leading-tight text-pub-ink";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <SocialBand />
      <ComoFunciona />

      <section className="border-y border-pub-line bg-pub-mist py-16" aria-labelledby="por-que">
        <div className={`${wrap} grid gap-8 md:grid-cols-3`}>
          <h2 id="por-que" className={`${h2} md:col-span-3`}>
            Por qué hacerlo con el club
          </h2>
          {[
            ["Médicos inscriptos en el REFEPS", "Te atiende un profesional de la salud con matrícula verificable."],
            ["Acompañamiento", "Te guiamos en cada paso y respondemos tus dudas del trámite."],
            ["Confidencialidad", "Tus datos de salud se tratan con reserva, conforme a la Ley 25.326."],
          ].map(([t, d]) => (
            <div key={t}>
              <h3 className="font-semibold text-pub-green-800">{t}</h3>
              <p className="mt-2 leading-relaxed text-pub-muted">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className={`${wrap} py-16`} aria-labelledby="faq">
        <h2 id="faq" className={`${h2} mb-6`}>
          Preguntas frecuentes
        </h2>
        <div className="max-w-3xl">
          <Faq />
        </div>
      </section>

      <section id="contacto" className="scroll-mt-4 bg-pub-mist py-16" aria-labelledby="contacto-t">
        <div className={`${wrap} grid gap-10 md:grid-cols-[1fr_1.2fr]`}>
          <div>
            <h2 id="contacto-t" className={h2}>
              ¿Preferís que te contactemos?
            </h2>
            <p className="mt-4 max-w-md leading-relaxed text-pub-muted">
              Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No
              te compromete a nada.
            </p>
          </div>
          <div className="relative rounded-md border border-pub-line bg-white p-6">
            <LeadForm />
          </div>
        </div>
      </section>
    </>
  );
}
