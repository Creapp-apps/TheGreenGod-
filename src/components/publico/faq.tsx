"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { prefersReducedMotion } from "@/lib/publico/motion";

const ITEMS = [
  {
    q: "¿Cuánto tarda el trámite?",
    a: "El plazo de aprobación depende del Ministerio de Salud de la Nación y no podemos fijarlo ni garantizarlo. Nosotros nos ocupamos de que tu solicitud se cargue completa y correcta para evitar demoras evitables.",
  },
  {
    q: "¿Cuánto cuesta?",
    a: "El trámite ante el Estado es gratuito. El club cobra la consulta médica y la gestión del trámite; te informamos el valor antes de que confirmes tu turno.",
  },
  {
    q: "¿Qué cubre el REPROCANN?",
    a: "Es el registro previsto en el marco de la Ley 27.350 para personas que usan cannabis con fines medicinales bajo indicación médica. Según lo autorizado, permite el cultivo de hasta 9 plantas, la elaboración de aceites y el traslado. La autorización tiene una vigencia de 3 años.",
  },
  {
    q: "¿Quién me atiende?",
    a: "Profesionales médicos inscriptos en el REFEPS (Registro Federal de Profesionales de la Salud).",
  },
  {
    q: "¿Mis datos están protegidos?",
    a: "Tratamos tus datos con confidencialidad y solo con tu consentimiento, conforme a la Ley 25.326. Podés leer los detalles en la política de privacidad.",
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  const reduced = prefersReducedMotion();

  return (
    <div className="divide-y divide-pub-line-dark border-y border-pub-line-dark text-left">
      {ITEMS.map((item, i) => {
        const isOpen = open === i;
        const panelId = `faq-panel-${i}`;
        return (
          <div key={item.q}>
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : i)}
              aria-expanded={isOpen}
              aria-controls={panelId}
              className="flex min-h-11 w-full items-center justify-between gap-4 py-4 text-left font-medium text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
            >
              {item.q}
              <span
                aria-hidden="true"
                className={`shrink-0 text-xl leading-none text-pub-lime transition-transform duration-300 ${isOpen ? "rotate-45" : ""}`}
              >
                +
              </span>
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  id={panelId}
                  key="content"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.34, ease: [0.4, 0, 0.2, 1] }}
                  className="overflow-hidden"
                >
                  <p className="max-w-prose pb-4 leading-relaxed text-pub-on-night-dim">{item.a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
