import { describe, expect, it } from "vitest";
import { creditToApply } from "./credit";

describe("creditToApply", () => {
  it("sin expensa cargada no hay base para descontar", () => {
    expect(creditToApply({ fee: null, cash: 0, available: 40000 })).toBe(0);
  });
  it("sin crédito disponible no descuenta", () => {
    expect(creditToApply({ fee: 60000, cash: 20000, available: 0 })).toBe(0);
  });
  it("si se cobra la expensa entera no se descuenta nada", () => {
    expect(creditToApply({ fee: 60000, cash: 60000, available: 40000 })).toBe(0);
    expect(creditToApply({ fee: 60000, cash: 70000, available: 40000 })).toBe(0);
  });
  it("cubre el hueco entre lo cobrado y la expensa", () => {
    expect(creditToApply({ fee: 60000, cash: 20000, available: 40000 })).toBe(40000);
  });
  it("no pasa del crédito disponible", () => {
    expect(creditToApply({ fee: 60000, cash: 0, available: 40000 })).toBe(40000);
  });
  it("un crédito mayor que la expensa cubre la expensa entera y deja el resto", () => {
    expect(creditToApply({ fee: 60000, cash: 0, available: 100000 })).toBe(60000);
  });
  it("redondea a centavos", () => {
    expect(creditToApply({ fee: 100, cash: 0.333, available: 50 })).toBe(50);
    expect(creditToApply({ fee: 10.005, cash: 0, available: 99 })).toBe(10.01);
  });
});
