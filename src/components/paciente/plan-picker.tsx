"use client";

import { PlanCardView } from "./plan-card-view";
import type { PatientPlan } from "@/app/paciente/pedido-actions";
import type { PatientView } from "./patient-app";

/** «Elegí tu plan»: una tarjeta de membresía por plan, con su cobertura mensual, su cuota y lo que incluye. Sin precio por gramo. */
export function PlanPicker({ plans, me, onPick }: { plans: PatientPlan[]; me: PatientView; onPick: (p: PatientPlan) => void }) {
  const name = `${me.firstName} ${me.lastName}`.trim();
  return (
    <ul className="grid gap-6">
      {plans.map((p) => (
        <li key={p.slug}>
          <PlanCardView
            plan={p}
            memberName={name}
            memberNumber={me.legajo ?? "—"}
            action={<button type="button" onClick={() => onPick(p)} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 active:scale-[.97]">Elegir el plan {p.nombre}</button>}
          />
        </li>
      ))}
    </ul>
  );
}
