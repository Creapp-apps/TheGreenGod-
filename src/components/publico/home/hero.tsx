"use client";

import { useState } from "react";
import Link from "next/link";
import { HeroBackground } from "./hero-background";
import { TurnosToast } from "@/components/publico/asociacion/turnos-toast";
import { AsociacionModal } from "@/components/publico/asociacion/asociacion-modal";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const pathBtn = `flex items-center justify-between gap-4 max-md:justify-center rounded-xl border border-pub-line-dark px-5 py-4 text-left text-base font-semibold text-pub-on-night transition hover:-translate-y-0.5 hover:border-pub-lime ${focus}`;

export function Hero() {
  const [modal, setModal] = useState<{ open: boolean; initial: "si" | null }>({
    open: false,
    initial: null,
  });
  const [turnosOpen, setTurnosOpen] = useState(false);
  const close = () => setModal((m) => ({ ...m, open: false }));
  // Nunca dos superposiciones a la vez: abrir una cierra la otra.
  const openModal = (initial: "si" | null) => {
    setTurnosOpen(false);
    setModal({ open: true, initial });
  };
  const openTurnos = () => {
    setModal((m) => ({ ...m, open: false }));
    setTurnosOpen(true);
  };

  return (
    <section className="relative overflow-hidden bg-pub-night">
      <HeroBackground />
      <div className="relative z-10 mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-28 sm:px-6 md:grid-cols-[1.4fr_1fr] md:pb-24 md:pt-32">
        <div className="max-md:text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-pub-lime">
            Club social de cultivo · ONG · Ley 27.350
          </p>
          <h1 className="mt-4 font-pub-serif text-4xl font-semibold leading-[1.05] text-pub-on-night sm:text-6xl">
            Bienvenido a <span className="text-pub-lime">The Green God</span>, tu ONG más cerca.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-pub-on-night-dim max-md:mx-auto">
            El club que te abre la puerta al cannabis medicinal, con respaldo legal y médico real.
            Te sumás, te cuidamos y te acompañamos en cada paso.
          </p>
          <div className="mt-8 flex flex-wrap gap-3 max-md:flex-col max-md:items-stretch">
            <button
              type="button"
              onClick={() => openModal(null)}
              className={`inline-flex min-h-12 items-center max-md:justify-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 ${focus}`}
            >
              Quiero asociarme
            </button>
            <Link
              href="/#como-funciona"
              className={`inline-flex min-h-12 items-center max-md:justify-center rounded-md border border-pub-line-dark px-6 text-base font-semibold text-pub-on-night hover:bg-pub-night-2 ${focus}`}
            >
              Más información
            </Link>
          </div>
        </div>

        <aside
          aria-label="Empezá tu asociación"
          className="self-start rounded-2xl border border-pub-line-dark bg-pub-night-2/50 p-6 max-md:text-center"
        >
          <h2 className="text-base font-semibold text-pub-on-night">Empezá tu asociación</h2>
          <p className="mt-1 text-sm text-pub-on-night-dim">¿Tenés REPROCANN activo?</p>
          <div className="mt-4 space-y-3">
            <button
              type="button"
              onClick={() => openModal("si")}
              className={`w-full ${pathBtn}`}
            >
              <span>Sí, ya lo tengo</span>
              <span aria-hidden="true">→</span>
            </button>
            <button type="button" onClick={openTurnos} className={`w-full ${pathBtn}`}>
              <span>No, todavía no</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
          <p className="mt-4 text-xs leading-relaxed text-pub-on-night-dim">
            Te llevamos al paso correcto: alta directa o turno con un médico del REFEPS.
          </p>
        </aside>
      </div>

      <TurnosToast
        open={turnosOpen}
        onClose={() => setTurnosOpen(false)}
        onDone={() => setTurnosOpen(false)}
      />
      <AsociacionModal open={modal.open} initialChoice={modal.initial} onClose={close} />
    </section>
  );
}
