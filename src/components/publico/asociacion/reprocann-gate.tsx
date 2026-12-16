"use client";

import { useState } from "react";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { AsociacionForm } from "./asociacion-form";
import { TurnosToast } from "./turnos-toast";
import { prefersReducedMotion } from "@/lib/publico/motion";

// Opciones editoriales: filas a todo el ancho con numeral y título en Oswald; al pasar el mouse
// se barre un fondo lima y el texto se oscurece (mismo gesto que la lista de guías).
const row =
  "group relative flex w-full items-center justify-between gap-4 overflow-hidden border-t border-white/25 px-2 py-5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pub-lime md:px-4 md:py-6";
const DISPLAY = "font-[family-name:var(--font-oswald)] uppercase";

function Option({ n, title, sub, onClick }: { n: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={row}>
      <span aria-hidden className="absolute inset-0 origin-bottom scale-y-0 bg-pub-lime transition-transform duration-500 ease-[cubic-bezier(.7,0,.2,1)] group-hover:scale-y-100 group-focus-visible:scale-y-100" />
      <span className="relative flex items-center gap-4 md:gap-6">
        <span aria-hidden className={`${DISPLAY} text-[clamp(30px,3.4vw,48px)] font-semibold leading-none text-pub-lime transition-colors duration-500 group-hover:text-pub-night group-focus-visible:text-pub-night`}>{n}</span>
        <span className="transition-colors duration-500 group-hover:text-pub-night group-focus-visible:text-pub-night">
          <span className={`${DISPLAY} block text-[clamp(22px,2.2vw,32px)] font-semibold leading-none`}>{title}</span>
          <span className="mt-1.5 block font-mono text-[11px] uppercase tracking-[.14em] opacity-70">{sub}</span>
        </span>
      </span>
      <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-current text-pub-on-night transition duration-500 group-hover:rotate-45 group-hover:text-pub-night group-focus-visible:text-pub-night md:size-14">
        <ArrowUpRight className="size-6" aria-hidden="true" />
      </span>
    </button>
  );
}

export function ReprocannGate({
  initial = null,
  onClose,
}: {
  initial?: "si" | null;
  /** Cierra el contenedor (modal) al terminar una reserva. */
  onClose?: () => void;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState<"si" | null>(initial);
  const [turnosOpen, setTurnosOpen] = useState(false);
  const reduced = prefersReducedMotion();

  if (choice === "si") {
    return (
      <motion.div
        key="form"
        initial={reduced ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reduced ? { duration: 0 } : { duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-5"
      >
        <button
          type="button"
          onClick={() => setChoice(null)}
          className="inline-flex items-center gap-2 max-md:mx-auto max-md:flex max-md:w-fit rounded-full border border-pub-line-dark bg-pub-night-2 px-4 py-2 text-sm font-medium text-pub-on-night-dim transition hover:-translate-y-0.5 hover:border-pub-lime hover:text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Volver
        </button>
        <AsociacionForm onClose={onClose} />
      </motion.div>
    );
  }

  return (
    <div className="text-left">
      <h2 className="font-pub-serif text-[clamp(28px,2.6vw,40px)] font-bold leading-[1] tracking-[-.035em] text-pub-on-night">
        ¿Tenés REPROCANN <span className="text-pub-lime">activo?</span>
      </h2>
      <p className="mt-3 max-w-sm text-base text-pub-on-night/75">Elegí tu situación y te llevamos al paso correcto.</p>

      <div className="mt-6 border-b border-white/25">
        <Option n="01" title="Sí, ya lo tengo" sub="Alta directa al club" onClick={() => setChoice("si")} />
        <Option n="02" title="No, todavía no" sub="Turno con un médico" onClick={() => setTurnosOpen(true)} />
      </div>
      <TurnosToast
        open={turnosOpen}
        onClose={() => setTurnosOpen(false)}
        onDone={() => {
          setTurnosOpen(false);
          onClose?.();
          router.push("/");
        }}
      />
    </div>
  );
}
