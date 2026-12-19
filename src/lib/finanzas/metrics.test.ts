import { describe, expect, test } from "vitest";
import { excludeReversed, lastOperations, parseRange, summarize, toCsv, type LedgerRow } from "./metrics";

const row = (o: Partial<LedgerRow>): LedgerRow => ({
  id: "x", occurredOn: "2026-12-10", kind: "ingreso", amount: 100, accountId: "a1", accountName: "BBVA", categoryName: "Pedidos (dispensa)",
  accountingCode: "4.1.03", accountingName: "Dispensa (pedidos)", origin: "pedido", memberId: null, memberName: null, description: null,
  channel: "digital", deliveryMode: "envio", paymentMethod: "transferencia", province: null, locality: null, sourceId: null, ...o,
});
const range = { from: "2026-12-01", to: "2026-12-31" };

describe("summarize", () => {
  test("período sin movimientos: todo en cero, sin NaN", () => {
    const s = summarize([], range);
    expect(s).toMatchObject({ ingresos: 0, egresos: 0, neto: 0, ticketPromedioPedidos: 0 });
    expect(Object.values(s.porCanal)).toEqual([0, 0, 0]);
  });
  test("suma ingresos y egresos del rango e ignora lo de afuera", () => {
    const s = summarize([row({ amount: 1000 }), row({ kind: "egreso", amount: 300, origin: "manual", categoryName: "Alquiler" }), row({ occurredOn: "2026-11-30", amount: 999 })], range);
    expect(s).toMatchObject({ ingresos: 1000, egresos: 300, neto: 700 });
  });
  test("una reversa resta de los ingresos y no cuenta como egreso", () => {
    const s = summarize([row({ amount: 1000 }), row({ kind: "egreso", amount: 1000, origin: "reversa", categoryName: "Devoluciones" })], range);
    expect(s).toMatchObject({ ingresos: 0, egresos: 0, neto: 0 });
    expect(s.porOrigen.reversa).toBe(-1000);
  });
  test("las transferencias entre cajas no son ingreso ni egreso", () => {
    const s = summarize([row({ origin: "transferencia", amount: 5000 }), row({ origin: "transferencia", kind: "egreso", amount: 5000 })], range);
    expect(s).toMatchObject({ ingresos: 0, egresos: 0 });
  });
  test("separa ingresos por canal y por modo de entrega; sin dato aparte", () => {
    const s = summarize([row({ amount: 100 }), row({ amount: 50, channel: "sede", deliveryMode: "retiro" }), row({ amount: 7, channel: null, deliveryMode: null, origin: "cuota" })], range);
    expect(s.porCanal).toEqual({ digital: 100, sede: 50, sin_dato: 7 });
    expect(s.porModoEntrega).toEqual({ envio: 100, retiro: 50, sin_dato: 0 });
  });
  test("ticket promedio = promedio de los cobros de pedidos", () => {
    const s = summarize([row({ amount: 100 }), row({ amount: 300 }), row({ amount: 900, origin: "cuota" })], range);
    expect(s.ticketPromedioPedidos).toBe(200);
  });
  test("agrupa por categoría y por cuenta (neto)", () => {
    const s = summarize([row({ amount: 100 }), row({ kind: "egreso", amount: 40, origin: "manual", categoryName: "Servicios", accountName: "Efectivo", accountId: "a2" })], range);
    expect(s.porCategoria).toEqual(expect.arrayContaining([{ name: "Pedidos (dispensa)", kind: "ingreso", total: 100 }, { name: "Servicios", kind: "egreso", total: 40 }]));
    expect(s.porCuenta).toEqual({ BBVA: 100, Efectivo: -40 });
  });
});

describe("devoluciones en los desgloses", () => {
  const rev = row({ id: "rev", kind: "egreso", origin: "reversa", amount: 100, sourceId: "ped", channel: null, deliveryMode: null });
  test("restan del canal y del modo de entrega del cobro original, y el ticket no cuenta el pedido devuelto", () => {
    const s = summarize([row({ id: "ped", amount: 100 }), row({ id: "ped2", amount: 300 }), rev], range);
    expect(s.porCanal.digital).toBe(300);
    expect(s.porModoEntrega.envio).toBe(300);
    expect(s.ticketPromedioPedidos).toBe(300);
    expect(s.ingresos).toBe(300);
  });
  test("excludeReversed saca los movimientos que fueron devueltos y las propias devoluciones", () => {
    expect(excludeReversed([row({ id: "ped" }), row({ id: "ok" }), rev]).map((r) => r.id)).toEqual(["ok"]);
  });
});

describe("lastOperations", () => {
  test("las n más recientes, la más nueva primero", () => {
    const rows = [row({ id: "a", occurredOn: "2026-12-01" }), row({ id: "b", occurredOn: "2026-12-09" }), row({ id: "c", occurredOn: "2026-12-05" })];
    expect(lastOperations(rows, 2).map((r) => r.id)).toEqual(["b", "c"]);
  });
});

describe("toCsv", () => {
  test("usa fecha dd/mm/aaaa, coma decimal y escapa comillas y separadores", () => {
    const csv = toCsv([row({ amount: 1234.5, description: 'Pedido "P-5"; envío' })]);
    const [header, line] = csv.replace(/^﻿/, "").split("\r\n");
    expect(header.split(";")[0]).toBe("Fecha");
    expect(line).toContain("10/12/2026");
    expect(line).toContain("1234,50");
    expect(line).toContain('"Pedido ""P-5""; envío"');
  });
});

describe("toCsv · fórmulas", () => {
  test("una celda de texto que empieza con = + - @ se neutraliza con un apóstrofo", () => {
    const csv = toCsv([row({ memberName: "=HYPERLINK(1)", description: "+cmd", categoryName: "@x" })]);
    expect(csv).toContain(";'=HYPERLINK(1);");
    expect(csv).toContain(";'+cmd");
    expect(csv).toContain(";'@x;");
  });
  test("los montos del propio sistema no se tocan", () => {
    expect(toCsv([row({ amount: 5 })])).toContain(";5,00;");
  });
});

describe("parseRange", () => {
  test("sin parámetros: desde el 1.º del mes hasta hoy", () => {
    expect(parseRange({}, "2026-12-19")).toEqual({ from: "2026-12-01", to: "2026-12-19" });
  });
  test("respeta fechas válidas y ordena si vienen al revés", () => {
    expect(parseRange({ from: "2026-12-10", to: "2026-12-15" }, "2026-12-19")).toEqual({ from: "2026-12-10", to: "2026-12-15" });
    expect(parseRange({ from: "2026-12-15", to: "2026-12-10" }, "2026-12-19")).toEqual({ from: "2026-12-10", to: "2026-12-15" });
  });
  test("fechas inventadas o basura vuelven al período por defecto", () => {
    expect(parseRange({ from: "2026-13-45", to: "abc" }, "2026-12-19")).toEqual({ from: "2026-12-01", to: "2026-12-19" });
  });
});
