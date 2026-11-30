"use client";

import { Scale, ShieldCheck, Stethoscope } from "lucide-react";
import { TiltCard } from "./tilt-card";

const ITEMS = [
  {
    icon: Stethoscope,
    t: "Médicos del REFEPS",
    d: "Profesionales con matrícula verificable.",
  },
  { icon: Scale, t: "Ley 27.350", d: "Todo dentro del marco legal vigente." },
  {
    icon: ShieldCheck,
    t: "Confidencialidad",
    d: "Tus datos de salud, con reserva (Ley 25.326).",
  },
];

// Respaldos no numéricos: usamos cifras reales recién cuando las tengamos (spec 5.2).
export function SocialBand() {
  return (
    <section className="border-y border-pub-line-dark bg-pub-night py-12">
      <div className="mx-auto grid max-w-6xl gap-5 px-4 sm:grid-cols-3 sm:px-6">
        {ITEMS.map((i) => (
          <TiltCard key={i.t} icon={i.icon} title={i.t} description={i.d} />
        ))}
      </div>
    </section>
  );
}
