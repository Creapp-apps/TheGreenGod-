import { describe, expect, test } from "vitest";
import { CONSIDERACIONES, CONSIDERACIONES_VERSION, ORG_NOTICE, ORG_NOTICE_VERSION } from "./consideraciones";

describe("consideraciones", () => {
  test("nueve puntos con los ids del diseño", () => {
    expect(CONSIDERACIONES.map((c) => c.id)).toEqual(["proveedor", "retencion", "rol", "registro", "revocar", "inyeccion", "equipos", "reconectar", "confidencialidad"]);
    for (const c of CONSIDERACIONES) {
      expect(c.titulo.length).toBeGreaterThan(5);
      expect(c.texto.length).toBeGreaterThan(80);
    }
  });
  test("el punto de confidencialidad nombra las leyes aplicables", () => {
    const t = CONSIDERACIONES.find((c) => c.id === "confidencialidad")!.texto;
    expect(t).toContain("Ley 25.326");
    expect(t).toContain("Ley 26.529");
    expect(t.toLowerCase()).toContain("secreto profesional");
  });
  test("el primer punto dice que los datos salen hacia el proveedor del asistente, incluidos los de salud", () => {
    const t = CONSIDERACIONES[0].texto.toLowerCase();
    expect(t).toContain("proveedor del asistente");
    expect(t).toContain("diagnóstico");
  });
  test("versiones fechadas y aviso de organización", () => {
    expect(CONSIDERACIONES_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(ORG_NOTICE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
    expect(ORG_NOTICE.toLowerCase()).toContain("datos de salud");
  });
});
