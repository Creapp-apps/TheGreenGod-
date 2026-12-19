// Sugerencias de conciliación entre líneas de extracto y movimientos de caja. Lógica pura.
export type ReconLine = { id: string; occurredOn: string; /** con signo: ingreso > 0, egreso < 0 */ amount: number };
export type ReconMovement = { id: string; occurredOn: string; signedAmount: number; /** fecha que leyó la revisión del comprobante, si hay */ proofDate?: string };
export type Suggestion = { lineId: string; movementId: string; days: number };

const MAX_DAYS = 3;
const cents = (n: number) => Math.round(n * 100);
const dayNum = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

/** Monto exacto con signo y fecha a ±3 días (de la operación o del comprobante). Uno a uno: gana el par más cercano. */
export function suggestMatches(lines: readonly ReconLine[], movements: readonly ReconMovement[]): Suggestion[] {
  const pairs: Suggestion[] = [];
  for (const l of lines) {
    for (const m of movements) {
      if (cents(l.amount) !== cents(m.signedAmount)) continue;
      const days = Math.min(Math.abs(dayNum(l.occurredOn) - dayNum(m.occurredOn)), m.proofDate ? Math.abs(dayNum(l.occurredOn) - dayNum(m.proofDate)) : Infinity);
      if (days <= MAX_DAYS) pairs.push({ lineId: l.id, movementId: m.id, days });
    }
  }
  pairs.sort((a, b) => a.days - b.days);
  const usedL = new Set<string>();
  const usedM = new Set<string>();
  const out: Suggestion[] = [];
  for (const p of pairs) {
    if (usedL.has(p.lineId) || usedM.has(p.movementId)) continue;
    usedL.add(p.lineId);
    usedM.add(p.movementId);
    out.push(p);
  }
  return out;
}
