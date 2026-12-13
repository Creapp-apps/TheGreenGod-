import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ALL_TOOLS } from "./index";

describe("ALL_TOOLS", () => {
  test("nombres únicos, en minúsculas con guiones bajos y con descripción", () => {
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const t of ALL_TOOLS) {
      expect(t.name).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(t.description.length).toBeGreaterThan(30);
      expect(t.permissions.length).toBeGreaterThan(0);
    }
  });
  test("ninguna herramienta borra ni exporta en masa, y ninguna exige el permiso de eliminar", () => {
    for (const t of ALL_TOOLS) {
      expect(t.name).not.toMatch(/borrar|eliminar|delete|exportar|export|volcar|dump/);
      expect(t.permissions).not.toContain("eliminar");
    }
  });
  test("las únicas herramientas de escritura son las propuestas conocidas (lista cerrada)", () => {
    expect(ALL_TOOLS.filter((t) => t.kind === "escritura").map((t) => t.name).sort()).toEqual(["incorporacion_mover", "incorporacion_nota", "socio_estado", "turno_cancelar", "turno_confirmar"]);
  });
});
