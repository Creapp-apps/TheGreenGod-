"use client";

import type * as React from "react";
import { Check } from "lucide-react";
import { CollectibleCard } from "@/components/ui/collectible-card";
import { MembershipCard } from "@/components/ui/membership-card";
import type { Arte } from "@/lib/paciente/artes";
import { formatMoney } from "@/lib/paciente/orders";
import type { PlanTone } from "@/lib/paciente/plans";

export type PlanCardData = {
  nombre: string;
  tono: PlanTone;
  gramos: number;
  /** Cuota mensual. Null = el plan todavía no tiene cuota (solo se ve en el preview del editor). */
  cuota: number | null;
  mesesSeguidos?: number;
  beneficios: string[];
  /** Ilustración de la tarjeta; null = tarjeta clásica por color. */
  arte: Arte | null;
};

/** Cómo ve el paciente un plan: la tarjeta de membresía más gramos, cuota y beneficios. La usan el portal y el preview del editor de planes. */
export function PlanCardView({ plan, memberName, memberNumber, action, className }: { plan: PlanCardData; memberName: string; memberNumber: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`space-y-3 ${className ?? ""}`}>
      {plan.arte ? (
        <CollectibleCard name={memberName} number={memberNumber} tier={plan.nombre} arte={plan.arte} sellos={plan.mesesSeguidos ?? 0} className="mx-auto" />
      ) : (
        <MembershipCard name={memberName} number={memberNumber} tier={plan.nombre} tone={plan.tono} className="mx-auto" />
      )}
      <div className="space-y-3 rounded-2xl border border-pub-line-dark p-4">
        <p className="flex items-baseline justify-between gap-3">
          <span className="font-pub-serif text-2xl font-semibold">{plan.gramos} g <span className="text-base font-normal text-pub-on-night-dim">por mes</span></span>
          <span className="text-right">
            <b className="font-pub-serif text-2xl text-pub-lime">{plan.cuota == null ? "Sin cuota" : formatMoney(plan.cuota)}</b>
            <span className="block text-xs text-pub-on-night-dim">cuota mensual</span>
          </span>
        </p>
        <ul className="space-y-1.5 text-sm">
          {plan.beneficios.map((b, i) => (
            <li key={`${i}-${b}`} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden />{b}</li>
          ))}
        </ul>
        {action}
      </div>
    </div>
  );
}
