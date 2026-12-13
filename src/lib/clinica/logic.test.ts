import { describe, expect, it, test } from "vitest";
import { cleanTemplateData, daysBetween, followUpDate, followUpStatus, improvementPercent, renderBody, safeFileName, type TemplateField } from "./logic";

describe("improvementPercent", () => {
  test("positivo si el dolor bajó, negativo si subió", () => {
    expect(improvementPercent(8, 4)).toBe(50);
    expect(improvementPercent(4, 6)).toBe(-50);
  });
  test("null sin datos o con dolor previo 0", () => {
    expect(improvementPercent(null, 3)).toBeNull();
    expect(improvementPercent(5, undefined)).toBeNull();
    expect(improvementPercent(0, 2)).toBeNull();
  });
});

describe("followUpDate", () => {
  test("suma meses", () => expect(followUpDate("2026-01-15", 6)).toBe("2026-07-15"));
  test("no se pasa de fin de mes", () => {
    expect(followUpDate("2026-01-31", 1)).toBe("2026-02-28");
    expect(followUpDate("2028-01-31", 1)).toBe("2028-02-29");
  });
  test("cruza de año", () => expect(followUpDate("2026-11-10", 3)).toBe("2027-02-10"));
});

describe("followUpStatus", () => {
  test("estados", () => {
    expect(followUpStatus(null, "2026-12-05")).toBe("sin_fecha");
    expect(followUpStatus("2026-12-04", "2026-12-05")).toBe("vencido");
    expect(followUpStatus("2026-12-05", "2026-12-05")).toBe("por_vencer");
    expect(followUpStatus("2027-01-04", "2026-12-05")).toBe("por_vencer");
    expect(followUpStatus("2027-03-01", "2026-12-05")).toBe("ok");
  });
  test("daysBetween", () => expect(daysBetween("2026-12-05", "2026-12-08")).toBe(3));
});

describe("cleanTemplateData", () => {
  const fields: TemplateField[] = [
    { id: "a", label: "Texto", type: "text", required: true },
    { id: "b", label: "Op", type: "select", required: false, options: ["x", "y"] },
    { id: "c", label: "Chk", type: "checkbox", required: false },
    { id: "d", label: "EVA", type: "eva", required: false },
    { id: "e", label: "Fecha", type: "date", required: false },
  ];
  test("limpia, descarta lo ajeno y marca faltantes", () => {
    const r = cleanTemplateData(fields, { a: "  hola ", b: "z", c: "true", d: "7", e: "no-fecha", extra: "x" });
    expect(r.data).toEqual({ a: "hola", c: true, d: 7 });
    expect(r.missing).toEqual([]);
  });
  test("obligatorio vacío", () => expect(cleanTemplateData(fields, { a: "  " }).missing).toEqual(["a"]));
  test("EVA fuera de rango se ignora", () => expect(cleanTemplateData(fields, { a: "x", d: 11 }).data.d).toBeUndefined());
});

test("renderBody reemplaza claves y vacía las desconocidas", () => {
  expect(renderBody("Para {{socio}} el {{ FECHA }} {{nada}}.", { socio: "Ana", fecha: "5/12" })).toBe("Para Ana el 5/12 .");
});

test("safeFileName", () => {
  expect(safeFileName("../Estudio de sangre (1).pdf")).toBe("Estudio-de-sangre-1.pdf");
  expect(safeFileName("???")).toBe("archivo");
});

describe("controlDateFromChoice / CONTROL_ALERT_DAYS", () => {
  it("convierte «En N meses» en la fecha del control", async () => {
    const { controlDateFromChoice, CONTROL_ALERT_DAYS } = await import("./logic");
    expect(controlDateFromChoice("En 1 mes", "2026-01-31")).toBe("2026-02-28");
    expect(controlDateFromChoice("En 6 meses", "2026-12-13")).toBe("2027-06-13");
    expect(controlDateFromChoice("nunca", "2026-12-13")).toBeNull();
    expect(controlDateFromChoice(undefined, "2026-12-13")).toBeNull();
    expect(CONTROL_ALERT_DAYS).toBe(10);
  });
});
