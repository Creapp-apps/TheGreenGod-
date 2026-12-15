import { describe, expect, it } from "vitest";
import { canTransition, formatMoney, formatOrderNumber, priceCart } from "./orders";
import { checkCode, generateCode, hashCode, isValidCode, normalizeDni } from "./code";

const catalog = [
  { id: "a", name: "Blue Dream", price: 10000 },
  { id: "b", name: "Sin precio", price: null },
];

describe("priceCart", () => {
  it("usa el precio del catálogo, junta repetidos y suma", () => {
    const r = priceCart([{ strainId: "a", quantity: 20 }, { strainId: "a", quantity: 5 }], catalog);
    expect(r).toEqual({ ok: true, total: 250000, lines: [{ strainId: "a", name: "Blue Dream", unitPrice: 10000, quantity: 25, subtotal: 250000 }] });
  });
  it("exige la dispensa mínima de $200.000", () => {
    expect(priceCart([{ strainId: "a", quantity: 19.5 }], catalog)).toEqual({ ok: false, error: "minimo_no_alcanzado" });
    expect(priceCart([{ strainId: "a", quantity: 20 }], catalog)).toMatchObject({ ok: true, total: 200000 });
  });
  it("rechaza vacío, cantidades raras y genéticas sin precio o inexistentes", () => {
    expect(priceCart([], catalog)).toEqual({ ok: false, error: "vacio" });
    expect(priceCart([{ strainId: "a", quantity: 0 }], catalog)).toEqual({ ok: false, error: "cantidad_invalida" });
    expect(priceCart([{ strainId: "a", quantity: 0.3 }], catalog)).toEqual({ ok: false, error: "cantidad_invalida" });
    expect(priceCart([{ strainId: "a", quantity: 101 }], catalog)).toEqual({ ok: false, error: "cantidad_invalida" });
    expect(priceCart([{ strainId: "a", quantity: Number.NaN }], catalog)).toEqual({ ok: false, error: "cantidad_invalida" });
    expect(priceCart([{ strainId: "b", quantity: 1 }], catalog)).toEqual({ ok: false, error: "genetica_no_disponible" });
    expect(priceCart([{ strainId: "zzz", quantity: 1 }], catalog)).toEqual({ ok: false, error: "genetica_no_disponible" });
  });
  it("juntar repetidos no esquiva el tope por línea", () => {
    expect(priceCart([{ strainId: "a", quantity: 60 }, { strainId: "a", quantity: 60 }], catalog)).toEqual({ ok: false, error: "cantidad_invalida" });
  });
});

describe("estados y formatos", () => {
  it("solo avanza en el orden permitido", () => {
    expect(canTransition("pago_por_verificar", "pago_verificado")).toBe(true);
    expect(canTransition("pago_por_verificar", "entregado")).toBe(false);
    expect(canTransition("entregado", "rechazado")).toBe(false);
  });
  it("formatea", () => {
    expect(formatMoney(10000)).toBe("$10.000");
    expect(formatOrderNumber(7)).toBe("P-000007");
  });
});

describe("código de ingreso", () => {
  const now = Date.now();
  const row = (over = {}) => ({ code_hash: hashCode("123456", "t", "m", "p"), expires_at: new Date(now + 60_000).toISOString(), used_at: null, attempts: 0, ...over });
  it("genera 6 dígitos y normaliza el DNI", () => {
    expect(isValidCode(generateCode())).toBe(true);
    expect(normalizeDni("46.982.196")).toBe("46982196");
  });
  it("acepta el correcto vigente; rechaza vencido, usado, bloqueado o distinto", () => {
    const typed = hashCode("123456", "t", "m", "p");
    expect(checkCode(row(), typed, now)).toBe("ok");
    expect(checkCode(row(), hashCode("000000", "t", "m", "p"), now)).toBe("invalido");
    expect(checkCode(row({ expires_at: new Date(now - 1).toISOString() }), typed, now)).toBe("invalido");
    expect(checkCode(row({ used_at: new Date(now).toISOString() }), typed, now)).toBe("invalido");
    expect(checkCode(row({ attempts: 5 }), typed, now)).toBe("bloqueado");
    expect(checkCode(null, typed, now)).toBe("invalido");
  });
  it("el mismo código en otra persona da otro hash", () => {
    expect(hashCode("123456", "t", "m1", "p")).not.toBe(hashCode("123456", "t", "m2", "p"));
  });
});
