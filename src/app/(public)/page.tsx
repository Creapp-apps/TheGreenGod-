import { Faq } from "@/components/publico/faq";
import { LeadForm } from "@/components/publico/lead-form";
import { Hero } from "@/components/publico/home/hero";
import { SocialBand } from "@/components/publico/home/social-band";
import { ComoFunciona } from "@/components/publico/home/como-funciona";
import { Alcance } from "@/components/publico/home/alcance";
import { Reveal } from "@/components/publico/motion/reveal";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <SocialBand />
      <ComoFunciona />
      <Alcance />

      <section className="bg-pub-night py-20" aria-labelledby="faq">
        <div className="mx-auto max-w-3xl px-4 text-center sm:px-6">
          <Reveal>
            <h2
              id="faq"
              className="font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night sm:text-4xl"
            >
              Preguntas frecuentes
            </h2>
            <div className="mt-8">
              <Faq />
            </div>
          </Reveal>
        </div>
      </section>

      <section
        id="contacto"
        className="scroll-mt-24 bg-pub-night-2 py-20"
        aria-labelledby="contacto-t"
      >
        <div className="mx-auto max-w-2xl px-4 sm:px-6">
          <Reveal>
            <div className="group relative overflow-hidden rounded-3xl border border-pub-line-dark bg-gradient-to-br from-pub-night to-pub-night-2 p-8 shadow-2xl shadow-black/40 transition-transform duration-300 hover:-translate-y-1 sm:p-10">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-pub-lime/15 blur-3xl transition-opacity duration-300 group-hover:opacity-80"
              />
              <div className="relative text-center">
                <h2
                  id="contacto-t"
                  className="font-pub-serif text-3xl font-semibold text-pub-on-night"
                >
                  ¿Preferís que te contactemos?
                </h2>
                <p className="mt-3 leading-relaxed text-pub-on-night-dim">
                  Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No
                  te compromete a nada.
                </p>
                <div className="mt-6">
                  <LeadForm />
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
