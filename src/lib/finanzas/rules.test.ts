import { describe, expect, it } from "vitest";
import { CUOTAS_MEMBER_STATUSES, addMonths, parseCashAmount, feeStatus, financeErrorMessage, formatQty, isPeriod, parseAmount, parseQuantity, periodLabel } from "./rules";

describe("parseAmount", () => {
  it.each([
    ["15.000,50", 15000.5],
    ["15000.5", 15000.5],
    ["$ 15.000", 15000],
    ["15,5", 15.5],
    ["1,234.56", 1234.56],
    ["12.5", 12.5],
    [15000, 15000],
  ])("%s -> %s", (i, o) => expect(parseAmount(i)).toBe(o));
  it.each(["", "abc", "0", "-5", "0,00", null, undefined])("rechaza %s", (i) => expect(parseAmount(i as string)).toBeNull());
});

describe("períodos", () => {
  it("valida", () => {
    expect(isPeriod("2026-12")).toBe(true);
    expect(isPeriod("2026-13")).toBe(false);
  });
  it("suma meses cruzando año", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
  });
  it("etiqueta", () => expect(periodLabel("2026-12")).toBe("diciembre 2026"));
});

describe("feeStatus", () => {
  const base = { paid: false, feeAmount: 15000, today: "2026-12-10" };
  it("pagado = al día", () => expect(feeStatus({ ...base, paid: true, nextDueDate: "2026-12-01" })).toBe("al_dia"));
  it("sin monto", () => expect(feeStatus({ ...base, feeAmount: null, nextDueDate: "2026-12-01" })).toBe("sin_cuota"));
  it("vencida = mora", () => expect(feeStatus({ ...base, nextDueDate: "2026-12-09" })).toBe("en_mora"));
  it("vence en 3 días", () => expect(feeStatus({ ...base, nextDueDate: "2026-12-13" })).toBe("vence_pronto"));
  it("vence lejos", () => expect(feeStatus({ ...base, nextDueDate: "2027-01-10" })).toBe("al_dia"));
});

describe("financeErrorMessage", () => {
  it("duplicado", () => expect(financeErrorMessage({ code: "23505", message: "member_payments_member_id_period_key" })).toMatch(/ya está pagado/));
  it("genérico", () => expect(financeErrorMessage({ message: "x" })).toMatch(/No se pudo/));
});

describe("parseQuantity", () => {
  it("acepta 3 decimales", () => expect(parseQuantity("2,125")).toBe(2.125));
  it("redondea a 3", () => expect(parseQuantity("1.00049")).toBe(1));
  it("rechaza cero", () => expect(parseQuantity("0")).toBeNull());
  it("formatQty", () => expect(formatQty(2.5, "kg")).toBe("2,5 kg"));
});

describe("socios en_alta en Cuotas", () => {
  it("entran a la lista de cuotas junto con los activos (para cobrarles la primera expensa)", () => {
    expect([...CUOTAS_MEMBER_STATUSES]).toEqual(["activo", "en_alta"]);
  });

  it("un socio en_alta con cuota y sin vencimiento no figura en mora", () => {
    expect(feeStatus({ paid: false, feeAmount: 60000, nextDueDate: null, today: "2026-12-07" })).toBe("vence_pronto");
  });
});

describe("parseCashAmount", () => {
  it("acepta cero (la expensa la cubre el crédito del alta)", () => {
    expect(parseCashAmount("0")).toBe(0);
    expect(parseCashAmount("0,00")).toBe(0);
    expect(parseCashAmount(0)).toBe(0);
  });
  it("lo demás se comporta como parseAmount", () => {
    expect(parseCashAmount("20.000,50")).toBe(20000.5);
    expect(parseCashAmount("")).toBeNull();
    expect(parseCashAmount("-5")).toBeNull();
  });
});
