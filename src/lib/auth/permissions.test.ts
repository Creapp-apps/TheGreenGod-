import { describe, expect, test } from "vitest";
import { can, canAny, normalizeRole, PERMISSIONS, ROLE_HOME, ROLE_LABEL, ROLES, type Permission } from "./permissions";

const P = "presidente", A = "administracion", T = "tesoreria", M = "medico";

describe("matriz de permisos", () => {
  const expected: Record<Permission, string[]> = {
    bandeja: [P, A],
    "socios.todos": [P, A, T],
    "socios.propios": [M],
    "socios.editar": [P, A],
    "turnos.todos": [P, A],
    "turnos.propios": [M],
    "horarios.todos": [P, A],
    "horarios.propios": [M],
    "expedientes.todos": [P, A],
    "expedientes.propios": [M],
    "clinica.leer": [P, M],
    "clinica.escribir": [M],
    dispensario: [P, A],
    pedidos: [P, A],
    catalogo: [P, A],
    finanzas: [P, T],
    contabilidad: [P, A, T],
    eliminar: [P],
    "medicos.ver": [P, A],
    "medicos.gestionar": [P],
    ajustes: [P],
    roles: [P],
    dominios: [P],
    marca: [P],
    integraciones: [P],
    soporte: [P],
  };
  test.each(Object.entries(expected))("%s", (perm, roles) => {
    expect([...PERMISSIONS[perm as Permission]].sort()).toEqual([...roles].sort());
  });
});

describe("can / canAny", () => {
  test("separaciones clave", () => {
    expect(can("tesoreria", "expedientes.todos")).toBe(false);
    expect(can("administracion", "finanzas")).toBe(false);
    expect(can("administracion", "contabilidad")).toBe(true);
    expect(can("tesoreria", "contabilidad")).toBe(true);
    expect(can("medico", "contabilidad")).toBe(false);
    expect(can("medico", "turnos.todos")).toBe(false);
    expect(can("medico", "turnos.propios")).toBe(true);
  });
  test("sin rol o paciente no pueden nada", () => {
    for (const p of Object.keys(PERMISSIONS) as Permission[]) {
      expect(can(null, p)).toBe(false);
      expect(can(undefined, p)).toBe(false);
      expect(can("paciente", p)).toBe(false);
    }
  });
  test("canAny", () => {
    expect(canAny("medico", ["turnos.todos", "turnos.propios"])).toBe(true);
    expect(canAny("tesoreria", ["bandeja", "dispensario"])).toBe(false);
  });
});

describe("normalizeRole", () => {
  test("legados y válidos", () => {
    expect(normalizeRole("admin")).toBe("presidente");
    expect(normalizeRole("agente")).toBe("administracion");
    expect(normalizeRole("medico")).toBe("medico");
  });
  test("desconocidos -> null", () => {
    expect(normalizeRole("root")).toBeNull();
    expect(normalizeRole("")).toBeNull();
    expect(normalizeRole(null)).toBeNull();
  });
});

describe("etiquetas y destinos", () => {
  test("cubren todos los roles", () => {
    for (const r of ROLES) {
      expect(ROLE_LABEL[r]).toBeTruthy();
      expect(ROLE_HOME[r]).toMatch(/^\//);
    }
    expect(ROLE_HOME.medico).toBe("/admin/panel-medico");
    expect(ROLE_HOME.tesoreria).toBe("/admin/finanzas");
  });
});
