import { describe, expect, test } from "vitest";
import { suggestMatches } from "./reconcile";

const L = (id: string, occurredOn: string, amount: number) => ({ id, occurredOn, amount });
const M = (id: string, occurredOn: string, signedAmount: number, proofDate?: string) => ({ id, occurredOn, signedAmount, proofDate });

describe("suggestMatches", () => {
  test("empareja por monto exacto y fecha dentro de ±3 días", () => {
    const r = suggestMatches([L("l1", "2026-12-15", 220000)], [M("m1", "2026-12-17", 220000)]);
    expect(r).toEqual([expect.objectContaining({ lineId: "l1", movementId: "m1" })]);
  });
  test("no empareja si la fecha se pasa de 3 días o el monto difiere un centavo", () => {
    expect(suggestMatches([L("l1", "2026-12-15", 220000)], [M("m1", "2026-12-20", 220000)])).toEqual([]);
    expect(suggestMatches([L("l1", "2026-12-15", 220000)], [M("m1", "2026-12-15", 220000.01)])).toEqual([]);
  });
  test("un ingreso no se empareja con un egreso del mismo monto", () => {
    expect(suggestMatches([L("l1", "2026-12-15", 1000)], [M("m1", "2026-12-15", -1000)])).toEqual([]);
  });
  test("cada línea y cada movimiento se usan una sola vez; gana el más cercano en fecha", () => {
    const r = suggestMatches([L("l1", "2026-12-15", 500), L("l2", "2026-12-16", 500)], [M("m1", "2026-12-16", 500), M("m2", "2026-12-18", 500)]);
    const pairs = Object.fromEntries(r.map((x) => [x.lineId, x.movementId]));
    expect(pairs).toEqual({ l2: "m1", l1: "m2" });
  });
  test("usa también la fecha del comprobante si está más cerca", () => {
    const r = suggestMatches([L("l1", "2026-12-15", 700)], [M("m1", "2026-12-25", 700, "2026-12-14")]);
    expect(r).toHaveLength(1);
  });
});
