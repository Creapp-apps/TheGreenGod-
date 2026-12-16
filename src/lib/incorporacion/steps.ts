// Pasos del tablero de incorporación y reglas de movimiento. Lógica pura: sin base ni red.
// El tablero tiene dos columnas de trabajo y dos zonas de cierre (Socio y Paciente): el cierre lo marca el alta (activa) o el descarte.
// «reprocann_tramite» ya no es una columna: queda en el tipo solo por las filas viejas (la migración 0094 las pasa a revisión médica).

export const STEPS = ["en_proceso", "en_revision_medica", "reprocann_tramite", "activa", "descartada"] as const;
export type OnboardingStep = (typeof STEPS)[number];

export const BOARD_STEPS: readonly OnboardingStep[] = ["en_proceso", "en_revision_medica"];
export const CLOSED_STEPS: readonly OnboardingStep[] = ["activa", "descartada"];

export type MoveVerdict =
  | { ok: true; needs?: "convertir" }
  | { ok: false; reason: "salto_invalido" | "paso_cerrado" };

export function nextStep(s: OnboardingStep): OnboardingStep | null {
  const i = BOARD_STEPS.indexOf(s);
  return i >= 0 && i < BOARD_STEPS.length - 1 ? BOARD_STEPS[i + 1] : null;
}

export function canMove(from: OnboardingStep, to: OnboardingStep): MoveVerdict {
  if (CLOSED_STEPS.includes(from)) return { ok: false, reason: "paso_cerrado" };
  if (from === to) return { ok: false, reason: "salto_invalido" };
  if (to === "descartada") return { ok: true };
  // ser socio se marca convirtiendo: tiene su propio diálogo
  if (to === "activa") return { ok: true, needs: "convertir" };
  return BOARD_STEPS.includes(to) ? { ok: true } : { ok: false, reason: "salto_invalido" };
}

export function isOverdue(row: { step: OnboardingStep; due_at: string | null }, now: Date): boolean {
  if (!row.due_at || !BOARD_STEPS.includes(row.step)) return false;
  return new Date(row.due_at).getTime() < now.getTime();
}
