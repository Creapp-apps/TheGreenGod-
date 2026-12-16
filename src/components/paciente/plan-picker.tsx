"use client";

import { Check } from "lucide-react";
import { MembershipCard } from "@/components/ui/membership-card";
import { formatMoney } from "@/lib/paciente/orders";
import type { PatientPlan } from "@/app/paciente/pedido-actions";
import type { PatientView } from "./patient-app";

/** «Elegí tu plan»: una tarjeta de membresía por plan, con su cobertura mensual, su cuota y lo que incluye. Sin precio por gramo. */
export function PlanPicker({ plans, me, onPick }: { plans: PatientPlan[]; me: PatientView; onPick: (p: PatientPlan) => void }) {
  const name = `${me.firstName} ${me.lastName}`.trim();
  return (
    <ul className="grid gap-6">
      {plans.map((p) => (
        <li key={p.slug} className="space-y-3">
          <MembershipCard name={name} number={me.legajo ?? "—"} tier={p.nombre} tone={p.tono} className="mx-auto" />
          <div className="space-y-3 rounded-2xl border border-pub-line-dark p-4">
            <p className="flex items-baseline justify-between gap-3">
              <span className="font-pub-serif text-2xl font-semibold">{p.gramos} g <span className="text-base font-normal text-pub-on-night-dim">por mes</span></span>
              <span className="text-right">{p.descuentoPct > 0 && <s className="block text-xs text-pub-on-night-dim">{formatMoney(p.cuota ?? 0)}</s>}<b className="font-pub-serif text-2xl text-pub-lime">{formatMoney(p.cuotaFinal)}</b><span className="block text-xs text-pub-on-night-dim">{p.descuentoPct > 0 ? `cuota por permanencia · ${p.mesesSeguidos} meses` : "cuota mensual"}</span></span>
            </p>
            <ul className="space-y-1.5 text-sm">
              {p.beneficios.map((b) => (
                <li key={b} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden />{b}</li>
              ))}
            </ul>
            <button type="button" onClick={() => onPick(p)} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 active:scale-[.97]">Elegir el plan {p.nombre}</button>
          </div>
        </li>
      ))}
    </ul>
  );
}
