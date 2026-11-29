import { Faq } from "@/components/publico/faq";
import { LeadForm } from "@/components/publico/lead-form";
import { Hero } from "@/components/publico/home/hero";
import { SocialBand } from "@/components/publico/home/social-band";
import { ComoFunciona } from "@/components/publico/home/como-funciona";
import { Alcance } from "@/components/publico/home/alcance";
import { PorQue } from "@/components/publico/home/por-que";
import { Reveal } from "@/components/publico/motion/reveal";

const wrap = "mx-auto max-w-6xl px-4 sm:px-6";
const h2 = "font-pub-serif text-3xl font-semibold leading-tight text-pub-ink";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <SocialBand />
      <ComoFunciona />
      <Alcance />
      <PorQue />

      <section className={`${wrap} py-16`} aria-labelledby="faq">
        <Reveal>
          <h2 id="faq" className={`${h2} mb-6`}>
            Preguntas frecuentes
          </h2>
          <div className="max-w-3xl">
            <Faq />
          </div>
        </Reveal>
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
