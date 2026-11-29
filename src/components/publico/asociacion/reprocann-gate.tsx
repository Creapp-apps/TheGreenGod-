"use client";

import { useState } from "react";
import Link from "next/link";
import { AsociacionForm } from "./asociacion-form";

const card =
  "flex items-center justify-between gap-4 rounded-xl border border-pub-line-dark bg-pub-night-2 px-5 py-4 text-left text-base font-semibold text-pub-on-night transition hover:border-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export function ReprocannGate({ initial = null }: { initial?: "si" | null }) {
  const [choice, setChoice] = useState<"si" | "no" | null>(initial);

  if (choice === "si") {
    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => setChoice(null)}
          className="text-sm font-medium text-pub-on-night-dim underline underline-offset-2 hover:text-pub-on-night"
        >
          ← Volver
        </button>
        <AsociacionForm />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-base font-semibold text-pub-on-night">¿Tenés REPROCANN activo?</p>
      <button type="button" className={card} onClick={() => setChoice("si")}>
        <span>Sí, ya lo tengo</span>
        <span aria-hidden="true">→</span>
      </button>
      <Link href="/turnos" className={card}>
        <span>No, todavía no</span>
        <span aria-hidden="true">→</span>
      </Link>
      <p className="pt-1 text-sm text-pub-on-night-dim">
        Te llevamos al paso correcto: alta directa si ya tenés REPROCANN, o un turno con un médico
        del REFEPS si todavía no.
      </p>
    </div>
  );
}
