import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { BOARD_STEPS, isOverdue, type OnboardingStep } from "./steps";

/**
 * Cantidad de tarjetas abiertas del tablero de Incorporación con el vencimiento pasado.
 * Recibe la ONG ya verificada por quien llama (no es una Server Action: no se expone al cliente).
 * Si la consulta falla devuelve 0: el aviso del menú nunca rompe una pantalla.
 */
export async function countOverdue(tenantId: string): Promise<number> {
  const { data, error } = await getTenantDb(tenantId)
    .from("member_onboarding")
    .select("step,due_at")
    .in("step", [...BOARD_STEPS])
    .limit(500);
  if (error) console.error("[incorporacion] countOverdue falló", error);
  const now = new Date();
  return ((data ?? []) as { step: OnboardingStep; due_at: string | null }[]).filter((r) => isOverdue(r, now)).length;
}
