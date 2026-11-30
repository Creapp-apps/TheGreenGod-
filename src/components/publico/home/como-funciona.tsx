"use client";

import { CalendarHeart, FileCheck2, Sprout, UserPlus } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type Step = { icon: LucideIcon; t: string; d: string };

const STEPS: Step[] = [
  { icon: UserPlus, t: "Te asociás", d: "Un clic. Elegís tu camino: con o sin REPROCANN." },
  { icon: CalendarHeart, t: "Te acompañamos", d: "Si te falta, turno con un médico del REFEPS." },
  { icon: FileCheck2, t: "Gestionamos", d: "Cargamos tus datos y la solicitud ante el REPROCANN." },
  { icon: Sprout, t: "Sos parte", d: "Cultivo, aceites y comunidad, con respaldo legal." },
];

// md: tarjetas intercaladas (zigzag) con un conector punteado que fluye entre ellas.
const OFFSET = ["md:mt-0", "md:mt-24", "md:mt-6", "md:mt-28"];
const ROTATE = ["md:-rotate-2", "md:rotate-2", "md:-rotate-1", "md:rotate-2"];

export function ComoFunciona() {
  return (
    <section id="como-funciona" aria-labelledby="como-funciona-t" className="bg-pub-night py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2
          id="como-funciona-t"
          className="font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night max-md:text-center sm:text-4xl"
        >
          Cómo funciona
        </h2>

        <div className="relative mt-12">
          {/* Conector punteado que fluye (marching dashes), solo md+ */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden h-full w-full md:block"
            viewBox="0 0 1000 300"
            preserveAspectRatio="none"
          >
            <path
              className="tgg-anim text-pub-lime/50"
              d="M 110 70 C 290 70, 290 210, 460 210 C 630 210, 560 90, 740 90 C 860 90, 860 230, 940 230"
              stroke="currentColor"
              strokeWidth="2"
              strokeDasharray="8 6"
              fill="none"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              style={{ animation: "tgg-dash 3s linear infinite" }}
            />
          </svg>

          <ol className="relative grid gap-6 md:grid-cols-4 md:items-start">
            {STEPS.map((s, i) => (
              <li
                key={s.t}
                className={`group relative z-10 rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night p-6 max-md:text-center shadow-lg shadow-black/25 transition-transform duration-300 hover:z-20 hover:-translate-y-1 hover:scale-[1.04] ${OFFSET[i]} ${ROTATE[i]}`}
              >
                <div className="flex items-center justify-between max-md:flex-col max-md:gap-2">
                  <span className="flex size-11 items-center justify-center rounded-xl border border-pub-line-dark bg-pub-night text-pub-lime">
                    <s.icon className="size-5" aria-hidden="true" />
                  </span>
                  <span className="font-pub-serif text-3xl font-semibold text-pub-lime/40">
                    0{i + 1}
                  </span>
                </div>
                <h3 className="mt-4 text-lg font-semibold text-pub-on-night">{s.t}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-pub-on-night-dim">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
