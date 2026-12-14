import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { toolAllowedFor } from "../registry";
import { call, ctxFor, DOC } from "../testing/tools";
import { socioDetalle, sociosBuscar } from "./socios";

const M1 = "a1111111-1111-4111-8111-111111111111";
const M2 = "a2222222-2222-4222-8222-222222222222";
const seed = () => ({
  contacts: [
    { id: "k1", display_name: "Juan Pérez", phone: "+5491111", email: "j@x.com" },
    { id: "k2", display_name: "María Gómez", phone: "+5492222", email: "m@x.com" },
  ],
  members: [
    { id: M1, contact_id: "k1", first_name: "Juan", last_name: "Pérez", dni: "111", status: "activo", fee_amount: 1000, fee_period: "mensual", next_due_date: "2026-12-20", last_payment_at: "2026-11-20", treating_doctor_id: DOC, birth_date: "1980-01-01", address: "Calle 1", province: "BA", notes: "nota", legajo: { localidad: "La Plata", diagnostico: "Dolor crónico", emergencia_nombre: "Ana" } },
    { id: M2, contact_id: "k2", first_name: "María", last_name: "Gómez", dni: "222", status: "inactivo", fee_amount: 1000, fee_period: "mensual", legajo: {} },
  ],
  appointments: [{ id: "x1", doctor_id: DOC, contact_id: "k1", starts_at: "2026-12-14T13:00:00.000Z" }],
});

describe("socios_buscar", () => {
  test("permisos: P, A, T y Médico", () => {
    for (const r of ["presidente", "administracion", "tesoreria", "medico"]) expect(toolAllowedFor(r as never, sociosBuscar)).toBe(true);
    expect(toolAllowedFor("paciente" as never, sociosBuscar)).toBe(false);
  });
  test("busca por nombre sin importar tildes y mayúsculas, o por DNI", async () => {
    const { ctx } = ctxFor("administracion", seed());
    expect(((await call(sociosBuscar, ctx, { q: "PEREZ" })).data as { id: string }[]).map((x) => x.id)).toEqual([M1]);
    expect(((await call(sociosBuscar, ctx, { q: "222" })).data as { id: string }[]).map((x) => x.id)).toEqual([M2]);
  });
  test("filtra por estado y devuelve contacto y cuota", async () => {
    const { ctx } = ctxFor("tesoreria", seed());
    const r = (await call(sociosBuscar, ctx, { estado: "activo" })).data as Record<string, unknown>[];
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ nombre: "Juan Pérez", dni: "111", telefono: "+5491111", cuota: 1000, proximo_vencimiento: "2026-12-20" });
  });
  test("una persona en legajo (todavía no es socia) no aparece, ni sin filtro de estado ni por DNI", async () => {
    const base = seed();
    const members = [...base.members, { id: "a3333333-3333-4333-8333-333333333333", contact_id: "k3", first_name: "Luz", last_name: "Vega", dni: "333", status: "en_legajo" }];
    const { ctx } = ctxFor("administracion", { ...base, members });
    expect(((await call(sociosBuscar, ctx, {})).data as { id: string }[]).map((x) => x.id).sort()).toEqual([M1, M2]);
    expect((await call(sociosBuscar, ctx, { q: "333" })).data).toEqual([]);
  });
  test("Médico: el alcance se aplica antes del tope de 2000 filas (un paciente al final del orden aparece)", async () => {
    const base = seed();
    const filler = Array.from({ length: 2100 }, (_, n) => ({ id: `f${n}`, contact_id: `kf${n}`, first_name: "A", last_name: `A${String(n).padStart(5, "0")}`, dni: `9${n}`, status: "activo" }));
    const members = [...filler, { ...base.members[0], last_name: "Zeta" }];
    const { ctx } = ctxFor("medico", { ...base, members }, DOC);
    const r = (await call(sociosBuscar, ctx, {})).data as { id: string }[];
    expect(r.map((x) => x.id)).toEqual([M1]);
  });
  test("Médico con ficha: solo sus pacientes; sin ficha: denegado", async () => {
    const { ctx } = ctxFor("medico", seed(), DOC);
    expect(((await call(sociosBuscar, ctx, {})).data as { id: string }[]).map((x) => x.id)).toEqual([M1]);
    await expect(call(sociosBuscar, ctxFor("medico", seed(), null).ctx, {})).rejects.toThrow("denegado");
  });
});

describe("socio_detalle", () => {
  test("marca salud; Administración no ve los campos clínicos del legajo, Presidente sí", async () => {
    expect(socioDetalle.health).toBe(true);
    const a = (await call(socioDetalle, ctxFor("administracion", seed()).ctx, { id: M1 })).data as { legajo: Record<string, string> };
    expect(a.legajo.localidad).toBe("La Plata");
    expect(a.legajo.diagnostico).toBeUndefined();
    const p = (await call(socioDetalle, ctxFor("presidente", seed()).ctx, { id: M1 })).data as { legajo: Record<string, string> };
    expect(p.legajo.diagnostico).toBe("Dolor crónico");
  });
  test("Médico no ve un socio que no es su paciente", async () => {
    await expect(call(socioDetalle, ctxFor("medico", seed(), DOC).ctx, { id: M2 })).rejects.toThrow("denegado");
    await expect(call(socioDetalle, ctxFor("medico", seed(), DOC).ctx, { id: M1 })).resolves.toBeTruthy();
  });
  test("socio inexistente → denegado", async () => {
    await expect(call(socioDetalle, ctxFor("presidente", seed()).ctx, { id: "99999999-9999-4999-8999-999999999999" })).rejects.toThrow("denegado");
  });
});
