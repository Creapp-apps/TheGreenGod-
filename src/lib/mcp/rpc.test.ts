import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ run: vi.fn(), audit: vi.fn() }));
vi.mock("./guard", () => ({ runTool: (a: unknown) => h.run(a), auditOnly: (a: unknown) => h.audit(a) }));

import { handleRpc, PROTOCOL_VERSION } from "./rpc";
import { defineTool } from "./registry";
import type { AuthResult } from "./principal";
import type { ConnectionRow } from "./types";

const conn = { id: "c1", tenant_id: "t1", user_id: "u1" } as ConnectionRow;
const profile = (role: string) => ({ id: "u1", role, full_name: null, doctor_id: null, active: true, tenantId: "t1" });
const okAuth = (role = "presidente"): AuthResult => ({ ok: true, principal: { tenantId: "t1", connectionId: "c1", profile: profile(role) as never }, connection: conn });
const pending: AuthResult = { ok: false, status: 403, code: "pendiente", connection: conn };
const T1 = defineTool({ name: "bandeja_demo", description: "Bandeja", input: z.object({ q: z.string().optional() }), permissions: ["bandeja"], kind: "lectura", health: false, async handler() { return { data: [], rowCount: 0 }; } });
const T2 = defineTool({ name: "finanzas_demo", description: "Finanzas", input: z.object({}), permissions: ["finanzas"], kind: "lectura", health: false, async handler() { return { data: [], rowCount: 0 }; } });
const tools = [T1, T2] as never[];
const CONNECT = "https://x.test/admin/mcp/conexion/c1";
const rpc = (body: unknown, auth: AuthResult = okAuth()) => handleRpc({ body, auth, tools, ip: "1.1.1.1", connectUrl: CONNECT });
// id `null` = notificación (sin id)
const req = (method: string, params?: unknown, id: number | string | null = 1) => ({ jsonrpc: "2.0", method, params, ...(id === null ? {} : { id }) });
beforeEach(() => {
  h.run.mockReset();
  h.audit.mockReset();
});

describe("handleRpc", () => {
  test("initialize: versión de protocolo, capacidad de herramientas e info del servidor (también pendiente)", async () => {
    for (const auth of [okAuth(), pending]) {
      const r = await rpc(req("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "x", version: "1" } }), auth);
      expect(r.status).toBe(200);
      expect(r.json).toMatchObject({ jsonrpc: "2.0", id: 1, result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: { name: expect.any(String) } } });
    }
  });
  test("initialize con una versión que soportamos la devuelve igual", async () => {
    const r = await rpc(req("initialize", { protocolVersion: "2025-03-26" }));
    expect((r.json as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-03-26");
  });
  test("ping → {}", async () => expect((await rpc(req("ping"))).json).toMatchObject({ id: 1, result: {} }));
  test("notifications/initialized → 202 sin cuerpo", async () => expect(await rpc(req("notifications/initialized", undefined, null))).toEqual({ status: 202, json: null }));
  test("tools/list pendiente → []", async () => expect((await rpc(req("tools/list"), pending)).json).toMatchObject({ result: { tools: [] } }));
  test("tools/list solo muestra las herramientas que el rol puede usar, con su esquema", async () => {
    const adm = (await rpc(req("tools/list"), okAuth("administracion"))).json as { result: { tools: { name: string; inputSchema: { type: string }; annotations: { readOnlyHint: boolean } }[] } };
    expect(adm.result.tools.map((t) => t.name)).toEqual(["bandeja_demo"]);
    expect(adm.result.tools[0].inputSchema.type).toBe("object");
    expect(adm.result.tools[0].annotations.readOnlyHint).toBe(true);
    const pres = (await rpc(req("tools/list"), okAuth("presidente"))).json as { result: { tools: { name: string }[] } };
    expect(pres.result.tools.map((t) => t.name)).toEqual(["bandeja_demo", "finanzas_demo"]);
  });
  test("tools/call pendiente → isError con el enlace para autorizar", async () => {
    const r = (await rpc(req("tools/call", { name: "bandeja_demo", arguments: {} }), pending)).json as { result: { isError: boolean; content: { text: string }[] } };
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toContain("Falta autorizar la conexión en el navegador");
    expect(r.result.content[0].text).toContain(CONNECT);
    expect(h.run).not.toHaveBeenCalled();
  });
  test("tools/call de herramienta inexistente → -32602", async () => {
    expect((await rpc(req("tools/call", { name: "nada" }))).json).toMatchObject({ error: { code: -32602 } });
  });
  test("tools/call ejecuta la herramienta con el principal y devuelve el texto", async () => {
    h.run.mockResolvedValue({ ok: true, text: "RESULT" });
    const r = (await rpc(req("tools/call", { name: "bandeja_demo", arguments: { q: "a" } }))).json as { result: { isError: boolean; content: { type: string; text: string }[] } };
    expect(r.result).toEqual({ content: [{ type: "text", text: "RESULT" }], isError: false });
    expect(h.run).toHaveBeenCalledWith(expect.objectContaining({ tool: T1, rawInput: { q: "a" }, ip: "1.1.1.1", principal: expect.objectContaining({ connectionId: "c1" }) }));
  });
  test("tools/call con error de la guardia → isError true", async () => {
    h.run.mockResolvedValue({ ok: false, text: "No tenés permiso" });
    const r = (await rpc(req("tools/call", { name: "bandeja_demo" }))).json as { result: { isError: boolean } };
    expect(r.result.isError).toBe(true);
  });
  test("tools/call con una herramienta que el rol no puede usar no la ejecuta (y se audita como denegado por la guardia)", async () => {
    h.run.mockResolvedValue({ ok: false, text: "No tenés permiso" });
    await rpc(req("tools/call", { name: "finanzas_demo" }), okAuth("administracion"));
    expect(h.run).toHaveBeenCalledTimes(1);
  });
  test("método desconocido → -32601; cuerpo que no es JSON-RPC → -32600", async () => {
    expect((await rpc(req("foo/bar"))).json).toMatchObject({ error: { code: -32601 } });
    expect((await rpc({ hola: 1 })).json).toMatchObject({ error: { code: -32600 } });
    expect((await rpc("texto")).json).toMatchObject({ error: { code: -32600 } });
  });
  test("lote: responde cada pedido (máximo 10) y omite las notificaciones", async () => {
    const r = await rpc([req("ping", undefined, 1), req("notifications/initialized", undefined, null), req("ping", undefined, 2)]);
    expect((r.json as unknown[]).length).toBe(2);
    expect((await rpc(Array.from({ length: 11 }, (_, i) => req("ping", undefined, i)))).json).toMatchObject({ error: { code: -32600 } });
  });
});

describe("auditoría de pedidos que no llegan a una herramienta", () => {
  test("herramienta inexistente se audita como error", async () => {
    await rpc(req("tools/call", { name: "no_existe", arguments: {} }));
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tool: "no_existe", result: "error", connectionId: "c1", userId: "u1" }));
  });
  test("llamada con la conexión pendiente se audita como denegada", async () => {
    await rpc(req("tools/call", { name: "bandeja_demo" }), pending);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tool: "bandeja_demo", result: "denegado", userId: "u1" }));
  });
});
