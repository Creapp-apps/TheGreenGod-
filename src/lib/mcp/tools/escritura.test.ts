import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../executors", async () => {
  const { z } = await import("zod");
  const schema = z.object({ id: z.string().uuid() }).passthrough();
  const ex = (permissions: string[]) => ({ schema, permissions, run: async () => ({ ok: true }) });
  return { EXECUTORS: { "turno.confirmar": ex(["turnos.todos", "turnos.propios"]), "turno.cancelar": ex(["turnos.todos", "turnos.propios"]), "incorporacion.mover": ex(["socios.editar"]), "incorporacion.nota": ex(["socios.editar"]), "socio.estado": ex(["socios.editar"]) } };
});
const h = vi.hoisted(() => ({ mem: null as unknown }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as { db: unknown }).db }));
vi.mock("../store", () => ({ getConnection: async () => null }));

import { toolAllowedFor } from "../registry";
import { call, ctxFor as baseCtxFor, DOC } from "../testing/tools";
import { incorporacionMover, incorporacionNota, socioEstado, turnoCancelar, turnoConfirmar } from "./escritura";

// createProposal usa getTenantDb: se apunta a la misma base en memoria que usa la herramienta.
const ctxFor = (...a: Parameters<typeof baseCtxFor>) => {
  const r = baseCtxFor(...a);
  h.mem = r.mem;
  return r;
};
const O1 = "a1111111-1111-4111-8111-111111111111";
const A1 = "b1111111-1111-4111-8111-111111111111";
const M1 = "c1111111-1111-4111-8111-111111111111";
const OTHER = "d1111111-1111-4111-8111-111111111111";
const seed = () => ({
  contacts: [{ id: "k1", display_name: "Thomás Pérez" }],
  leads: [{ id: "l1", contact_id: "k1" }],
  member_onboarding: [{ id: O1, lead_id: "l1", step: "en_proceso" }],
  doctors: [{ id: DOC, full_name: "Dra. Gómez" }],
  appointments: [
    { id: A1, doctor_id: DOC, contact_id: "k1", starts_at: "2026-12-14T13:00:00.000Z", status: "pendiente_pago" },
    { id: "e1111111-1111-4111-8111-111111111111", doctor_id: OTHER, contact_id: "k1", starts_at: "2026-12-14T14:00:00.000Z", status: "pendiente_pago" },
  ],
  members: [{ id: M1, first_name: "Ana", last_name: "Gómez", status: "activo" }],
});

describe("herramientas de escritura: solo proponen", () => {
  test("todas son kind «escritura»", () => {
    for (const t of [incorporacionMover, incorporacionNota, turnoConfirmar, turnoCancelar, socioEstado]) expect(t.kind).toBe("escritura");
  });
  test("incorporacion_mover: crea una propuesta pendiente con resumen legible y NO toca la tarjeta", async () => {
    const { ctx, mem } = ctxFor("administracion", seed());
    const r = (await call(incorporacionMover, ctx, { id: O1, a: "en_revision_medica" })).data as { estado: string; resumen: string; mensaje: string };
    expect(r.estado).toBe("pendiente");
    expect(r.resumen).toBe("Pasar a Thomás Pérez de «En proceso» a «Revisión médica»");
    // con nota: el resumen avisa que REEMPLAZA y no recorta el texto (la pantalla lo muestra completo)
    const largo = "x".repeat(500);
    const r2 = (await call(incorporacionMover, ctx, { id: O1, a: "en_revision_medica", nota: largo })).data as { resumen: string };
    expect(r2.resumen).toContain("REEMPLAZAR la nota");
    expect(r2.resumen.length).toBeLessThan(200);
    expect(mem.tables.mcp_proposals.at(-1)?.args).toMatchObject({ nota: largo });
    expect(r.mensaje).toContain("No se ejecutó nada todavía");
    expect(mem.tables.member_onboarding[0].step).toBe("en_proceso");
    expect(mem.tables.mcp_proposals[0]).toMatchObject({ status: "pendiente", action: "incorporacion.mover" });
  });
  test("«activa» no se puede proponer (convertir es del panel)", () => {
    expect(incorporacionMover.input.safeParse({ id: O1, a: "activa" }).success).toBe(false);
  });
  test("turno: resumen con paciente, médico y estado actual; no cambia el turno", async () => {
    const { ctx, mem } = ctxFor("administracion", seed());
    const r = (await call(turnoConfirmar, ctx, { id: A1 })).data as { resumen: string };
    expect(r.resumen).toContain("Confirmar el turno de Thomás Pérez con Dra. Gómez");
    expect(mem.tables.appointments[0].status).toBe("pendiente_pago");
    await call(turnoCancelar, ctx, { id: A1 });
    expect(mem.tables.mcp_proposals.map((p) => p.action)).toEqual(["turno.confirmar", "turno.cancelar"]);
  });
  test("Médico: solo turnos propios; el de otro médico → denegado; sin ficha → denegado", async () => {
    await expect(call(turnoConfirmar, ctxFor("medico", seed(), DOC).ctx, { id: "e1111111-1111-4111-8111-111111111111" })).rejects.toThrow("denegado");
    await expect(call(turnoConfirmar, ctxFor("medico", seed(), null).ctx, { id: A1 })).rejects.toThrow("denegado");
    expect(((await call(turnoConfirmar, ctxFor("medico", seed(), DOC).ctx, { id: A1 })).data as { estado: string }).estado).toBe("pendiente");
  });
  test("socio_estado y nota: proponen; id inexistente → denegado", async () => {
    const { ctx, mem } = ctxFor("presidente", seed());
    expect(((await call(socioEstado, ctx, { id: M1, estado: "inactivo" })).data as { resumen: string }).resumen).toBe("Dejar al socio Ana Gómez como «inactivo» (hoy «activo»)");
    expect(mem.tables.members[0].status).toBe("activo");
    await call(incorporacionNota, ctx, { id: O1, nota: "llamar mañana" });
    await expect(call(socioEstado, ctx, { id: "99999999-9999-4999-8999-999999999999", estado: "inactivo" })).rejects.toThrow("denegado");
  });
  test("permisos por rol: Tesorería no puede proponer; Médico solo turnos", () => {
    expect(toolAllowedFor("tesoreria" as never, incorporacionMover)).toBe(false);
    expect(toolAllowedFor("tesoreria" as never, turnoConfirmar)).toBe(false);
    expect(toolAllowedFor("medico" as never, turnoConfirmar)).toBe(true);
    expect(toolAllowedFor("medico" as never, socioEstado)).toBe(false);
  });
  test("el agente no tiene camino para aprobar: ningún archivo de tools/ ni rpc.ts toca decideProposal", () => {
    const dir = "src/lib/mcp/tools";
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => `${dir}/${f}`).concat("src/lib/mcp/rpc.ts", "src/lib/mcp/guard.ts", "src/app/api/mcp/route.ts");
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/decideProposal|approveProposal/);
  });
});

import { cleanName } from "./escritura";
describe("cleanName", () => {
  test("saca caracteres de dirección, comillas angulares y recorta a 60", () => {
    expect(cleanName("Ana\u202e »fake« \u200b", "x")).toBe("Ana fake");
    expect(cleanName("a".repeat(300), "x")).toHaveLength(60);
    expect(cleanName("\u202e", "persona")).toBe("persona");
  });
});
