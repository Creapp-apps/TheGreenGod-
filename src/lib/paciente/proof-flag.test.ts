import { describe, expect, it } from "vitest";
import { buildProofFlag, parseArs } from "./proof-flag";

describe("parseArs", () => {
  it("entiende formatos argentinos", () => {
    expect(parseArs("$ 200.000,00")).toBe(200000);
    expect(parseArs("200000")).toBe(200000);
    expect(parseArs("$1.234.567,5")).toBe(1234567.5);
    expect(parseArs("200.000")).toBe(200000);
    expect(parseArs("200,000.50")).toBe(200000.5);
    expect(parseArs("abc")).toBeNull();
  });
});

describe("buildProofFlag", () => {
  it("marca destino y monto sin bloquear", () => {
    expect(buildProofFlag({ ok: true, check: { status: "verificado", monto: "$200.000,00" } }, 200000)).toMatchObject({ destino: "coincide", monto: "coincide" });
    expect(buildProofFlag({ ok: true, check: { status: "verificado", monto: "150000" } }, 200000)).toMatchObject({ monto: "distinto" });
    expect(buildProofFlag({ ok: true, check: { status: "sin_verificar" } }, 200000)).toEqual({ destino: "sin_verificar", monto: "no_leido", leido: undefined });
    expect(buildProofFlag({ ok: false, reason: "destino_distinto" }, 1)).toMatchObject({ destino: "distinto" });
    expect(buildProofFlag({ ok: false, reason: "no_es_comprobante" }, 1)).toMatchObject({ destino: "no_comprobante" });
  });
});
