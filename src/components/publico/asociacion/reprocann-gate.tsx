"use client";

import { useState } from "react";
import { ArrowLeft, BadgeCheck, Clock } from "lucide-react";
import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { AsociacionForm } from "./asociacion-form";
import { TurnosToast } from "./turnos-toast";
import { prefersReducedMotion } from "@/lib/publico/motion";

const chip =
  "group flex flex-col items-center gap-3 rounded-2xl border border-pub-line-dark bg-pub-night-2 p-6 text-center transition hover:-translate-y-0.5 hover:border-pub-lime hover:bg-pub-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const chipIcon =
  "flex size-12 items-center justify-center rounded-full border border-pub-line-dark bg-pub-night text-pub-lime transition group-hover:border-pub-lime";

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
        <AsociacionForm />
      </motion.div>
    );
  }

  return (
    <div className="text-center">
      <h2 className="font-pub-serif text-2xl font-semibold text-pub-on-night">
        ¿Tenés REPROCANN activo?
      </h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-pub-on-night-dim">
        Elegí tu situación y te llevamos al paso correcto.
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4">
        <button type="button" onClick={() => setChoice("si")} className={chip}>
          <span className={chipIcon}>
            <BadgeCheck className="size-6" aria-hidden="true" />
          </span>
          <span className="font-semibold text-pub-on-night">Sí, ya lo tengo</span>
          <span className="text-xs text-pub-on-night-dim">Alta directa al club</span>
        </button>

        <button type="button" onClick={() => setTurnosOpen(true)} className={chip}>
          <span className={chipIcon}>
            <Clock className="size-6" aria-hidden="true" />
          </span>
          <span className="font-semibold text-pub-on-night">No, todavía no</span>
          <span className="text-xs text-pub-on-night-dim">Turno con un médico</span>
        </button>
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
