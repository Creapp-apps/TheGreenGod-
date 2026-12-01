import { describe, expect, test } from "vitest";
import { formatCuit, isValidCuit, joinCuit, normalizeCuit, orgIsComplete, orgSchema, parseOrg, splitCuit } from "./settings";

describe("CUIT", () => {
  test("valida dígito verificador", () => {
    expect(isValidCuit("20-12345678-6")).toBe(true);
    expect(isValidCuit("20123456786")).toBe(true);
    expect(isValidCuit("20-12345678-5")).toBe(false);
    expect(isValidCuit("123")).toBe(false);
  });
  test("normaliza y formatea", () => {
    expect(normalizeCuit("20-12345678-6")).toBe("20123456786");
    expect(formatCuit("20123456786")).toBe("20-12345678-6");
  });
});

describe("orgSchema", () => {
  const base = { legal_name: "Asociación X", cuit: "20-12345678-6" };
  test("acepta mínimos y normaliza vacíos a null", () => {
    const r = orgSchema.safeParse({ ...base, city: "  ", contact_email: "" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.city).toBeNull();
      expect(r.data.contact_email).toBeNull();
    }
  });
  test("exige razón social y CUIT válido", () => {
    expect(orgSchema.safeParse({ ...base, legal_name: "" }).success).toBe(false);
    expect(orgSchema.safeParse({ ...base, cuit: "20-12345678-5" }).success).toBe(false);
  });
});

describe("visibilidad del pie de página", () => {
  test("por defecto se muestran los tres datos", () => {
    const o = parseOrg({ legal_name: "X" });
    expect([o.show_address, o.show_email, o.show_phone]).toEqual([true, true, true]);
  });
  test("solo se ocultan si se guardó false", () => {
    const o = parseOrg({ show_email: false, show_phone: "no" });
    expect([o.show_address, o.show_email, o.show_phone]).toEqual([true, false, true]);
  });
  test("el schema los completa en true si faltan", () => {
    const r = orgSchema.safeParse({ legal_name: "X", cuit: "20-12345678-6" });
    expect(r.success && r.data.show_email).toBe(true);
  });
});

describe("parseOrg / orgIsComplete", () => {
  test("tolera basura", () => {
    expect(parseOrg(null).legal_name).toBeNull();
    expect(parseOrg({ legal_name: 5 }).legal_name).toBeNull();
  });
  test("completo solo con razón social y CUIT válido", () => {
    expect(orgIsComplete(parseOrg({ legal_name: "X", cuit: "20-12345678-6" }))).toBe(true);
    expect(orgIsComplete(parseOrg({ legal_name: "X" }))).toBe(false);
  });
});

describe("splitCuit / joinCuit", () => {
  test("parte un CUIT completo con y sin guiones", () => {
    expect(splitCuit("20-12345678-6")).toEqual(["20", "12345678", "6"]);
    expect(splitCuit("20123456786")).toEqual(["20", "12345678", "6"]);
  });
  test("tolera valores incompletos", () => {
    expect(splitCuit("")).toEqual(["", "", ""]);
    expect(splitCuit("20-123")).toEqual(["20", "123", ""]);
    expect(splitCuit("2")).toEqual(["2", "", ""]);
  });
  test("ignora caracteres no numéricos y recorta al largo de cada segmento", () => {
    expect(splitCuit("2a0-1234x5678999-66")).toEqual(["20", "12345678", "6"]);
  });
  test("une sin dejar guiones colgando", () => {
    expect(joinCuit(["20", "12345678", "6"])).toBe("20-12345678-6");
    expect(joinCuit(["20", "123", ""])).toBe("20-123");
    expect(joinCuit(["20", "", ""])).toBe("20");
    expect(joinCuit(["", "", ""])).toBe("");
  });
  test("ida y vuelta", () => {
    for (const v of ["20", "20-1", "20-12345678", "20-12345678-6"]) expect(joinCuit(splitCuit(v))).toBe(v);
  });
});
