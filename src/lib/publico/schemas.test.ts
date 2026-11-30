import { describe, expect, it } from "vitest";
import { asociacionSchema } from "./schemas";

const base = {
  nombre: "Ana",
  apellido: "García",
  edad: "34",
  telefono: "1122334455",
  email: "ana@example.com",
  dni: "30111222",
  codigo_vinculacion: "geQaSJR596596",
  numero_tramite: "123456",
  consentimiento: true as const,
};

describe("asociacionSchema", () => {
  it("acepta una solicitud completa y coacciona edad a número", () => {
    const res = asociacionSchema.safeParse(base);
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.edad).toBe(34);
  });

  it("rechaza si falta el código de vinculación", () => {
    const { codigo_vinculacion: _omit, ...sinCodigo } = base;
    const res = asociacionSchema.safeParse(sinCodigo);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path[0] === "codigo_vinculacion")).toBe(true);
    }
  });

  it("rechaza si falta el número de trámite", () => {
    const { numero_tramite: _omit, ...sinTramite } = base;
    const res = asociacionSchema.safeParse(sinTramite);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues.some((i) => i.path[0] === "numero_tramite")).toBe(true);
    }
  });

  it("rechaza sin consentimiento", () => {
    const res = asociacionSchema.safeParse({ ...base, consentimiento: false });
    expect(res.success).toBe(false);
  });
});
