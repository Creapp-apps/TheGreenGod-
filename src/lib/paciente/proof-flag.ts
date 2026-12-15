import type { ProofVerdict } from "@/lib/turnos/proof-check";

/** Marca informativa del comprobante de un pedido. Nunca bloquea al socio: administración confirma la acreditación. */
export type ProofFlag = { destino: "coincide" | "distinto" | "no_comprobante" | "sin_verificar"; monto: "coincide" | "distinto" | "no_leido"; leido?: string };

/** «$ 200.000,00», «200000», «1.234.567,5» → número. null si no se entiende. */
export function parseArs(s?: string | null): number | null {
  if (!s) return null;
  let t = s.replace(/[^\d.,]/g, "");
  if (!t) return null;
  const lastComma = t.lastIndexOf(","), lastDot = t.lastIndexOf(".");
  if (lastComma > lastDot) t = t.replace(/\./g, "").replace(",", ".");
  else if (lastDot > lastComma && lastComma !== -1) t = t.replace(/,/g, "");
  else if (lastDot !== -1 && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  else if (lastComma !== -1) t = /^\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function buildProofFlag(verdict: ProofVerdict, orderTotal: number): ProofFlag {
  if (!verdict.ok) return { destino: verdict.reason === "no_es_comprobante" ? "no_comprobante" : "distinto", monto: "no_leido" };
  const { check } = verdict;
  const n = parseArs(check.monto);
  const monto = n == null ? "no_leido" : Math.abs(n - orderTotal) < 1 ? "coincide" : "distinto";
  return { destino: check.status === "verificado" ? "coincide" : "sin_verificar", monto, leido: check.monto };
}

export const PROOF_FLAG_LABEL: Record<ProofFlag["destino"], string> = {
  coincide: "Destino coincide",
  distinto: "Destino distinto",
  no_comprobante: "No parece un comprobante",
  sin_verificar: "Sin verificar",
};
