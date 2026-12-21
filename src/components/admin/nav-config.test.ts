import { describe, expect, test } from "vitest";
import { navFor, navHrefs, visibleCounts } from "./nav-config";

describe("navHrefs", () => {
  test("presidente ve todo", () => {
    const h = navHrefs("presidente");
    for (const href of ["/admin", "/admin/leads", "/admin/turnos", "/admin/socios", "/admin/catalogo", "/admin/finanzas", "/admin/ajustes"]) {
      expect(h).toContain(href);
    }
  });
  test("administración: sin Finanzas ni Ajustes", () => {
    const h = navHrefs("administracion");
    expect(h).toContain("/admin/leads");
    expect(h.some((x) => x.startsWith("/admin/finanzas"))).toBe(false);
    expect(h).not.toContain("/admin/ajustes");
  });
  test("tesorería: solo Finanzas y Contable, sin Socios/Pacientes ni ítems repetidos", () => {
    const h = navHrefs("tesoreria");
    expect(h).not.toContain("/admin/socios");
    expect(h).not.toContain("/admin/pacientes");
    expect(new Set(h).size).toBe(h.length);
    expect(h).toContain("/admin/finanzas/cuotas");
    expect(h).not.toContain("/admin");
    for (const no of ["/admin/leads", "/admin/turnos", "/admin/expedientes", "/admin/dispensario", "/admin/catalogo", "/admin/medicos", "/admin/ajustes"]) {
      expect(h).not.toContain(no);
    }
  });
  test("médico: Turnos, Mis horarios, y Socios", () => {
    const h = navHrefs("medico");
    expect(h).toEqual(expect.arrayContaining(["/admin/turnos", "/admin/mis-horarios", "/admin/socios"]));
    for (const no of ["/admin", "/admin/leads", "/admin/medicos", "/admin/dispensario", "/admin/catalogo", "/admin/ajustes"]) {
      expect(h).not.toContain(no);
    }
    expect(h.some((x) => x.startsWith("/admin/finanzas"))).toBe(false);
  });
  test("paciente: nada", () => {
    expect(navHrefs("paciente")).toEqual([]);
  });
});

describe("Incorporación en el menú", () => {
  test("la ven quienes pueden editar socios (presidente y administración)", () => {
    expect(navHrefs("presidente")).toContain("/admin/incorporacion");
    expect(navHrefs("administracion")).toContain("/admin/incorporacion");
  });
  test("tesorería, médico y paciente no la ven", () => {
    for (const r of ["tesoreria", "medico", "paciente"] as const) {
      expect(navHrefs(r)).not.toContain("/admin/incorporacion");
    }
  });
});

describe("Médicos sin ítem propio", () => {
  test("ningún rol ve /admin/medicos en el menú (se gestionan desde Roles de la ONG)", () => {
    for (const r of ["presidente", "administracion", "tesoreria", "medico", "paciente"] as const) {
      expect(navHrefs(r)).not.toContain("/admin/medicos");
    }
  });
});

describe("visibleCounts", () => {
  const all = { bandeja: 3, turnos: 2, expedientes: 4, ajustes: 1, configuracion: 5, incorporacion: 6, pedidos: 7 };
  test("médico ve sus solicitudes de turno y los pendientes de su perfil, no los de gestión", () => {
    expect(visibleCounts("medico", all)).toEqual({ bandeja: 0, turnos: 2, expedientes: 0, ajustes: 0, configuracion: 5, incorporacion: 0, pedidos: 0 });
  });
  test("administración ve bandeja, turnos y expedientes, no documentos", () => {
    expect(visibleCounts("administracion", all)).toEqual({ bandeja: 3, turnos: 2, expedientes: 4, ajustes: 0, configuracion: 0, incorporacion: 6, pedidos: 7 });
  });
  test("presidente ve todo menos los pendientes de perfil de médico", () => {
    expect(visibleCounts("presidente", all)).toEqual({ ...all, configuracion: 0 });
  });
  test("el ítem Pedidos lleva su contador", () => {
    const item = navFor("presidente").flatMap((g) => g.items).find((i) => i.href === "/admin/pedidos");
    expect(item?.badge).toBe("pedidos");
  });
  test("el ítem Incorporación lleva su contador", () => {
    const item = navFor("presidente").flatMap((g) => g.items).find((i) => i.href === "/admin/incorporacion");
    expect(item?.badge).toBe("incorporacion");
  });
});
