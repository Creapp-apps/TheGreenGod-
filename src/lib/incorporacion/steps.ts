// Pasos de la incorporación de socios y reglas de movimiento del tablero. Lógica pura: sin base ni red.
import type { IncorporacionPlan } from "./plan";

export const STEPS = ["por_contactar", "contactada", "condiciones_aceptadas", "alta_pagada", "activa", "descartada"] as const;
export type OnboardingStep = (typeof STEPS)[number];

export const BOARD_STEPS: readonly OnboardingStep[] = ["por_contactar", "contactada", "condiciones_aceptadas", "alta_pagada"];
export const CLOSED_STEPS: readonly OnboardingStep[] = ["activa", "descartada"];

export type MoveVerdict =
  | { ok: true; needs?: "convertir" | "pago_alta" }
  | { ok: false; reason: "salto_invalido" | "retroceso_con_pago" | "paso_cerrado" | "plan_sin_configurar" };

const ORDER: readonly OnboardingStep[] = ["por_contactar", "contactada", "condiciones_aceptadas", "alta_pagada", "activa"];

export function nextStep(s: OnboardingStep): OnboardingStep | null {
  const i = ORDER.indexOf(s);
  return i >= 0 && i < ORDER.length - 1 ? ORDER[i + 1] : null;
}

export function canMove(from: OnboardingStep, to: OnboardingStep, planConfigured: boolean): MoveVerdict {
  if (CLOSED_STEPS.includes(from)) return { ok: false, reason: "paso_cerrado" };
  if (from === to) return { ok: false, reason: "salto_invalido" };

  if (to === "descartada") {
    // hasta antes de cobrar el alta; con plata en caja ya no (un movimiento de caja no se deshace)
    return from === "por_contactar" || from === "contactada" || from === "condiciones_aceptadas"
      ? { ok: true }
      : { ok: false, reason: "salto_invalido" };
  }
  if (to === "activa") return { ok: false, reason: "salto_invalido" };

  // retroceso: solo antes de convertir; con plata en caja no se vuelve atrás
  if (ORDER.indexOf(to) < ORDER.indexOf(from)) {
    if (from === "alta_pagada") return { ok: false, reason: "retroceso_con_pago" };
    return from === "contactada" && to === "por_contactar" ? { ok: true } : { ok: false, reason: "salto_invalido" };
  }

  if (nextStep(from) !== to) return { ok: false, reason: "salto_invalido" };
  if (to === "condiciones_aceptadas") {
    return planConfigured ? { ok: true, needs: "convertir" } : { ok: false, reason: "plan_sin_configurar" };
  }
  if (to === "alta_pagada") return { ok: true, needs: "pago_alta" };
  return { ok: true };
}

/**
 * Pasos por los que pasa una tarjeta al soltarla en `to`. Hacia adelante recorre todos los intermedios (se puede
 * soltar lejos); hacia atrás, al mismo paso o a un cierre es un solo salto, que canMove valida.
 */
export function pathTo(from: OnboardingStep, to: OnboardingStep): OnboardingStep[] {
  const i = ORDER.indexOf(from);
  const j = ORDER.indexOf(to);
  if (i >= 0 && j > i && to !== "activa") return ORDER.slice(i + 1, j + 1);
  return [to];
}

export function dueAt(step: OnboardingStep, plan: IncorporacionPlan, from: Date): Date | null {
  if (!BOARD_STEPS.includes(step)) return null;
  const days = plan.vencimientos_dias[step as keyof IncorporacionPlan["vencimientos_dias"]];
  return new Date(from.getTime() + days * 24 * 60 * 60 * 1000);
}

export function isOverdue(row: { step: OnboardingStep; due_at: string | null }, now: Date): boolean {
  if (!row.due_at || !BOARD_STEPS.includes(row.step)) return false;
  return new Date(row.due_at).getTime() < now.getTime();
}
