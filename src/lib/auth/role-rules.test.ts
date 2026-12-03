import { describe, expect, test } from "vitest";
import { validateRoleChange, type RuleUser } from "./role-rules";

const users: RuleUser[] = [
  { id: "p1", role: "presidente", active: true },
  { id: "p2", role: "presidente", active: true },
  { id: "m1", role: "medico", active: true },
  { id: "t1", role: "tesoreria", active: false },
];

describe("validateRoleChange", () => {
  test("no se puede cambiar el propio rol ni desactivarse", () => {
    expect(validateRoleChange({ actorId: "p1", targetId: "p1", newRole: "tesoreria", users })).toEqual({ ok: false, error: "propio_rol" });
    expect(validateRoleChange({ actorId: "p1", targetId: "p1", newActive: false, users })).toEqual({ ok: false, error: "propio_rol" });
  });
  test("sí se permite reafirmar el mismo rol propio", () => {
    expect(validateRoleChange({ actorId: "p1", targetId: "p1", newRole: "presidente", users })).toEqual({ ok: true });
  });
  test("no se deja al sistema sin Presidente activo", () => {
    const solo: RuleUser[] = [{ id: "p1", role: "presidente", active: true }, { id: "m1", role: "medico", active: true }];
    expect(validateRoleChange({ actorId: "x", targetId: "p1", newRole: "administracion", users: solo })).toEqual({ ok: false, error: "ultimo_presidente" });
    expect(validateRoleChange({ actorId: "x", targetId: "p1", newActive: false, users: solo })).toEqual({ ok: false, error: "ultimo_presidente" });
  });
  test("bajar a un Presidente con otro activo está bien", () => {
    expect(validateRoleChange({ actorId: "p1", targetId: "p2", newRole: "administracion", users })).toEqual({ ok: true });
  });
  test("un Presidente desactivado no cuenta como respaldo", () => {
    const u: RuleUser[] = [
      { id: "p1", role: "presidente", active: true },
      { id: "p2", role: "presidente", active: false },
    ];
    expect(validateRoleChange({ actorId: "x", targetId: "p1", newActive: false, users: u })).toEqual({ ok: false, error: "ultimo_presidente" });
  });
  test("objetivo inexistente", () => {
    expect(validateRoleChange({ actorId: "p1", targetId: "zz", newRole: "medico", users })).toEqual({ ok: false, error: "no_encontrado" });
  });
  test("cambiar a un Médico de rol o reactivar a alguien está bien", () => {
    expect(validateRoleChange({ actorId: "p1", targetId: "m1", newRole: "tesoreria", users })).toEqual({ ok: true });
    expect(validateRoleChange({ actorId: "p1", targetId: "t1", newActive: true, users })).toEqual({ ok: true });
  });
});
