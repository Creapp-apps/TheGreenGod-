import { describe, expect, test } from "vitest";
import { parseStatement } from "./statements";

const BBVA = `Fecha;Concepto;Débito;Crédito;Saldo
15/12/2026;TRANSFERENCIA RECIBIDA QUIROGA THOMAS;;220.000,00;1.520.000,50
16/12/2026;PAGO SERVICIO LUZ;35.400,25;;1.484.600,25
17/12/2026;COMISION MANTENIMIENTO;1.200,00;;1.483.400,25
`;

const MP = `Fecha de liberación,Tipo de operación,Referencia,Monto neto
2026-12-15 10:32:11,Cobro,123456789,"220000.00"
2026-12-16 09:00:00,Pago a proveedor,555,-35400.25
`;

describe("parseStatement", () => {
  test("BBVA con débito y crédito en columnas separadas: egresos negativos, ingresos positivos", () => {
    const { lines, errors } = parseStatement("bbva", BBVA);
    expect(errors).toEqual([]);
    expect(lines.map((l) => [l.occurredOn, l.amount])).toEqual([
      ["2026-12-15", 220000],
      ["2026-12-16", -35400.25],
      ["2026-12-17", -1200],
    ]);
    expect(lines[0].description).toBe("TRANSFERENCIA RECIBIDA QUIROGA THOMAS");
  });

  test("MercadoPago con monto neto con signo, fecha ISO y referencia", () => {
    const { lines, errors } = parseStatement("mercadopago", MP);
    expect(errors).toEqual([]);
    expect(lines.map((l) => [l.occurredOn, l.amount, l.reference])).toEqual([
      ["2026-12-15", 220000, "123456789"],
      ["2026-12-16", -35400.25, "555"],
    ]);
  });

  test("una fila inválida va a errores y no corta el resto", () => {
    const csv = `Fecha;Concepto;Importe\n15/12/2026;OK;100,00\nno-es-fecha;MAL;100,00\n16/12/2026;SIN MONTO;\n17/12/2026;OTRO;-50,00\n`;
    const { lines, errors } = parseStatement("bbva", csv);
    expect(lines).toHaveLength(2);
    expect(errors.map((e) => e.row)).toEqual([3, 4]);
  });

  test("reimportar el mismo contenido da los mismos hashes; filas idénticas no colisionan", () => {
    const csv = `Fecha;Concepto;Importe\n15/12/2026;PEAJE;-500,00\n15/12/2026;PEAJE;-500,00\n`;
    const a = parseStatement("bbva", csv).lines;
    const b = parseStatement("bbva", csv).lines;
    expect(a.map((l) => l.lineHash)).toEqual(b.map((l) => l.lineHash));
    expect(new Set(a.map((l) => l.lineHash)).size).toBe(2);
  });

  test("sin columnas reconocibles devuelve un error claro y ninguna línea", () => {
    const { lines, errors } = parseStatement("bbva", "a;b;c\n1;2;3\n");
    expect(lines).toEqual([]);
    expect(errors[0].reason).toMatch(/columnas/i);
  });

  test("archivo vacío no rompe", () => {
    expect(parseStatement("mercadopago", "").lines).toEqual([]);
  });

  test("un campo entre comillas con salto de línea no rompe la fila", () => {
    const csv = 'Fecha;Concepto;Importe\n15/12/2026;"TRANSF\nQUIROGA";1.500,00\n16/12/2026;LUZ;-200,00\n';
    const { lines, errors } = parseStatement("bbva", csv);
    expect(errors).toEqual([]);
    expect(lines.map((l) => l.amount)).toEqual([1500, -200]);
    expect(lines[0].description).toContain("QUIROGA");
  });

  test("un importe con el signo al final es negativo", () => {
    const { lines } = parseStatement("bbva", "Fecha;Concepto;Importe\n15/12/2026;LUZ;1.500,00-\n");
    expect(lines[0].amount).toBe(-1500);
  });
});
