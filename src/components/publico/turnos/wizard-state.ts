import { isValidLinkCode } from "@/lib/reprocann/link-code";

export type WizardState =
  | { phase: "pregunta" }
  | { phase: "pasos"; step: number; done: number[] }
  | { phase: "codigo" }
  | { phase: "reservar"; code: string };

export const WIZARD_STORAGE_KEY = "tgg.linkcode.v1";

export function serializeWizard(s: WizardState): string {
  return JSON.stringify(s);
}

/** Cualquier valor nulo, corrupto o inconsistente vuelve a la pregunta inicial. */
export function parseWizard(raw: string | null, totalSteps: number): WizardState {
  const start: WizardState = { phase: "pregunta" };
  if (!raw) return start;
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return start;
    if (v.phase === "codigo") return { phase: "codigo" };
    if (v.phase === "pasos") {
      const step = Math.min(Math.max(Math.trunc(Number(v.step)) || 0, 0), Math.max(totalSteps - 1, 0));
      const done = Array.isArray(v.done)
        ? v.done.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < totalSteps)
        : [];
      return { phase: "pasos", step, done };
    }
    if (v.phase === "reservar") {
      return typeof v.code === "string" && isValidLinkCode(v.code)
        ? { phase: "reservar", code: v.code }
        : { phase: "codigo" };
    }
    return start;
  } catch {
    return start;
  }
}

/** "Hecho, seguir": marca el paso como hecho y avanza, o pasa al código si era el último. */
export function completeStep(state: Extract<WizardState, { phase: "pasos" }>, n: number, total: number): WizardState {
  if (n >= total - 1) return { phase: "codigo" };
  return { phase: "pasos", step: n + 1, done: [...new Set([...state.done, n])] };
}
