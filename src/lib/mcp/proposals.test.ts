import { beforeEach, describe, expect, test, vi } from "vitest";
import { memoryDb, type MemoryDb } from "./testing/memory-db";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ mem: null as unknown, run: vi.fn(), audit: vi.fn(), connStatus: "activa" as string }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => (h.mem as MemoryDb).db }));
vi.mock("./store", () => ({ getConnection: async () => (h.connStatus ? { id: "c1", status: h.connStatus } : null), recordAudit: (a: unknown) => h.audit(a) }));
vi.mock("./settings", () => ({ getMcpSettings: async () => ({ limits: {} }) }));
vi.mock("./activity", () => ({ getActivity: async () => null }));
vi.mock("./lifecycle", () => ({ checkConnection: () => ({ ok: h.connStatus === "activa" }) }));
vi.mock("./executors", async () => {
  const { z } = await import("zod");
  const schema = z.object({ id: z.string().uuid() }).passthrough();
  const ex = (permissions: string[]) => ({ schema, permissions, run: (a: unknown) => h.run(a) });
  return { EXECUTORS: { "turno.confirmar": ex(["turnos.todos"]), "turno.cancelar": ex(["turnos.todos"]), "incorporacion.mover": ex(["socios.editar"]), "incorporacion.nota": ex(["socios.editar"]), "socio.estado": ex(["socios.editar"]) } };
});

import { createProposal, decideProposal, expireProposals, listProposals } from "./proposals";

const T = "11111111-1111-4111-8111-111111111111";
const U = "22222222-2222-4222-8222-222222222222";
const X = "33333333-3333-4333-8333-333333333333";
const ID = "44444444-4444-4444-8444-444444444444";
const NOW = new Date("2026-12-14T12:00:00Z");
let mem: MemoryDb;
beforeEach(() => {
  mem = memoryDb(T);
  h.mem = mem;
  h.run.mockReset();
  h.audit.mockReset();
  h.run.mockResolvedValue({ ok: true });
  h.connStatus = "activa";
});
const mk = (o: Partial<Parameters<typeof createProposal>[0]> = {}) =>
  createProposal({ tenantId: T, connectionId: "c1", userId: U, role: "presidente", action: "turno.confirmar", args: { id: ID }, summary: "Confirmar turno", now: NOW, ...o });
const decide = (id: string, o: Partial<Parameters<typeof decideProposal>[0]> = {}) => decideProposal({ tenantId: T, userId: U, role: "presidente", id, approve: true, now: NOW, ...o });

describe("createProposal", () => {
  test("guarda pendiente con vencimiento a 10 min y NO ejecuta nada", async () => {
    const r = await mk();
    expect(r).toMatchObject({ ok: true, duplicate: false });
    expect(mem.tables.mcp_proposals[0]).toMatchObject({ status: "pendiente", user_id: U, expires_at: "2026-12-14T12:10:00.000Z" });
    expect(h.run).not.toHaveBeenCalled();
  });
  test("rol sin permiso → sin_permiso; argumentos inválidos → argumentos; nada se guarda", async () => {
    expect(await mk({ role: "tesoreria" as never })).toEqual({ ok: false, error: "sin_permiso" });
    expect(await mk({ args: { id: "x" } })).toEqual({ ok: false, error: "argumentos" });
    expect(mem.tables.mcp_proposals ?? []).toHaveLength(0);
  });
  test("el dedupe no depende del orden de las claves (jsonb las reordena)", async () => {
    const A = { id: ID, a: "en_revision_medica", nota: "x" };
    const a = await mk({ action: "incorporacion.mover", args: A });
    mem.tables.mcp_proposals[0].args = { a: A.a, id: A.id, nota: A.nota };
    const b = await mk({ action: "incorporacion.mover", args: A });
    expect(b).toMatchObject({ duplicate: true, id: (a as { id: string }).id });
  });
  test("una igual y vigente se reutiliza; a las 10 pendientes se frena", async () => {
    const a = await mk();
    const b = await mk();
    expect(b).toMatchObject({ ok: true, duplicate: true, id: (a as { id: string }).id });
    for (let n = 0; n < 9; n++) await mk({ args: { id: `${n}0000000-0000-4000-8000-000000000000` } });
    expect(await mk({ args: { id: "ff000000-0000-4000-8000-000000000000" } })).toEqual({ ok: false, error: "demasiadas_pendientes" });
  });
});

describe("decideProposal", () => {
  const make = async () => ((await mk()) as { id: string }).id;
  test("solo la persona dueña; otra recibe no_es_tuya y nada corre", async () => {
    const id = await make();
    expect(await decide(id, { userId: X })).toEqual({ ok: false, error: "no_es_tuya" });
    expect(h.run).not.toHaveBeenCalled();
  });
  test("aprobar ejecuta UNA sola vez; la segunda vez es ya_decidida", async () => {
    const id = await make();
    expect(await decide(id)).toEqual({ ok: true });
    expect(await decide(id)).toEqual({ ok: false, error: "ya_decidida" });
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(mem.tables.mcp_proposals[0]).toMatchObject({ status: "aprobada", decided_by: U });
  });
  test("la decisión queda en la auditoría con el id de la propuesta", async () => {
    const id = await make();
    await decide(id);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tool: "propuesta_aprobada", proposalId: id, userId: U }));
    const id2 = ((await mk({ args: { id: "66666666-6666-4666-8666-666666666666" } })) as { id: string }).id;
    await decide(id2, { approve: false });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tool: "propuesta_rechazada", proposalId: id2 }));
  });
  test("la conexión «activa» pero ya vencida por vigencia tampoco ejecuta (checkConnection)", async () => {
    const id = await make();
    h.connStatus = "vencida-en-reloj";
    expect(await decide(id)).toEqual({ ok: false, error: "conexion_terminada" });
  });
  test("vencida: no ejecuta y queda marcada", async () => {
    const id = await make();
    expect(await decide(id, { now: new Date(NOW.getTime() + 11 * 60_000) })).toEqual({ ok: false, error: "vencida" });
    expect(h.run).not.toHaveBeenCalled();
    expect(mem.tables.mcp_proposals[0].status).toBe("vencida");
  });
  test("rechazar no ejecuta", async () => {
    const id = await make();
    expect(await decide(id, { approve: false })).toEqual({ ok: true });
    expect(h.run).not.toHaveBeenCalled();
    expect(mem.tables.mcp_proposals[0].status).toBe("rechazada");
  });
  test("si la conexión del asistente ya terminó, aprobar no ejecuta", async () => {
    const id = await make();
    h.connStatus = "revocada";
    expect(await decide(id)).toEqual({ ok: false, error: "conexion_terminada" });
    expect(h.run).not.toHaveBeenCalled();
  });
  test("si el rol de quien aprueba ya no alcanza → sin_permiso y sigue pendiente", async () => {
    const id = await make();
    expect(await decide(id, { role: "tesoreria" as never })).toEqual({ ok: false, error: "sin_permiso" });
    expect(mem.tables.mcp_proposals[0].status).toBe("pendiente");
  });
  test("si la acción falla o lanza: estado fallida con el motivo", async () => {
    const id = await make();
    h.run.mockResolvedValue({ ok: false, error: "transicion_invalida" });
    expect(await decide(id)).toEqual({ ok: true, failed: true });
    expect(mem.tables.mcp_proposals[0]).toMatchObject({ status: "fallida", result: { ok: false, error: "transicion_invalida" } });
  });
  test("no existe → no_encontrada", async () => {
    expect(await decide(ID)).toEqual({ ok: false, error: "no_encontrada" });
  });
});

describe("listas y barrido", () => {
  test("listProposals marca vencidas y devuelve solo las de la persona", async () => {
    await mk();
    await mk({ userId: X, args: { id: "55555555-5555-4555-8555-555555555555" } });
    const rows = await listProposals(T, U, new Date(NOW.getTime() + 11 * 60_000));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("vencida");
  });
  test("expireProposals marca las vencidas de toda la ONG", async () => {
    await mk();
    await expireProposals(T, new Date(NOW.getTime() + 11 * 60_000));
    expect(mem.tables.mcp_proposals[0].status).toBe("vencida");
  });
});
