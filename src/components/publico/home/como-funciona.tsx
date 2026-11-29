"use client";

import { motion } from "motion/react";
import { prefersReducedMotion } from "@/lib/publico/motion";

const STEPS = [
  { t: "Te asociás", d: "Un clic. Elegís tu camino: con o sin REPROCANN." },
  { t: "Te acompañamos", d: "Si te falta, turno con un médico del REFEPS." },
  { t: "Gestionamos", d: "Cargamos tus datos y la solicitud ante el REPROCANN." },
  { t: "Sos parte", d: "Cultivo, aceites y comunidad, con respaldo legal." },
];

export function ComoFunciona() {
  const reduced = prefersReducedMotion();

  return (
    <section
      id="como-funciona"
      aria-labelledby="como-funciona-t"
      className="bg-pub-night py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2
          id="como-funciona-t"
          className="font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night sm:text-4xl"
        >
          Cómo funciona
        </h2>

        <div className="relative mt-12">
          {/* Conector: base + relleno lima que se dibuja. Vertical en mobile, horizontal en md+. */}
          <div
            aria-hidden="true"
            className="absolute left-[22px] top-0 bottom-0 w-[3px] bg-pub-line-dark md:left-[6%] md:right-[6%] md:top-[23px] md:bottom-auto md:h-[3px] md:w-auto"
          >
            <motion.div
              className="absolute left-0 top-0 h-full w-full origin-top bg-pub-lime md:origin-left"
              initial={reduced ? false : { scaleY: 0, scaleX: 0 }}
              whileInView={reduced ? undefined : { scaleY: 1, scaleX: 1 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 1.1, ease: "easeInOut" }}
            />
          </div>

          <ol className="relative grid gap-8 md:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.t} className="flex gap-4 md:block">
                <motion.span
                  className="z-10 flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-pub-lime bg-pub-night-2 font-pub-serif text-lg font-semibold text-pub-lime md:mx-auto"
                  initial={reduced ? false : { opacity: 0, scale: 0.8 }}
                  whileInView={reduced ? undefined : { opacity: 1, scale: 1 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: reduced ? 0 : 0.2 + i * 0.25 }}
                >
                  {i + 1}
                </motion.span>
                <div className="md:mt-4 md:text-center">
                  <h3 className="font-semibold text-pub-on-night">{s.t}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-pub-on-night-dim">{s.d}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
