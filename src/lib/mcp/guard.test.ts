import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ touch: vi.fn(), audit: vi.fn(), db: { tenantId: "t1" } }));
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => h.db }));
vi.mock("./store", async (orig) => ({ ...(await orig<object>()), touchConnection: (a: unknown) => h.touch(a), recordAudit: (a: unknown) => h.audit(a) }));

import { MAX_BYTES, MAX_ROWS, runTool } from "./guard";
import { defineTool, ToolDenied } from "./registry";
import type { Principal } from "./types";

const principal = (role: string): Principal => ({ tenantId: "t1", connectionId: "c1", profile: { id: "u1", role: role as never, full_name: "Ana", doctor_id: null, active: true, tenantId: "t1" } });
const tool = (over: Partial<Parameters<typeof defineTool<{ q?: string }>>[0]> = {}) =>
  defineTool({
    name: "demo",
    description: "demo",
    input: z.object({ q: z.string().optional() }),
    permissions: ["bandeja"],
    kind: "lectura",
    health: false,
    async handler() {
      return { data: [{ a: 1 }], rowCount: 1 };
    },
    ...over,
  });
const run = (t: ReturnType<typeof tool>, role = "presidente", raw: unknown = {}) => runTool({ tool: t as never, rawInput: raw, principal: principal(role), ip: "1.1.1.1" });
beforeEach(() => {
  h.touch.mockReset();
  h.audit.mockReset();
});

describe("runTool", () => {
  test("rol sin permiso → denegado, auditado y sin ejecutar el handler", async () => {
    const handler = vi.fn();
    const r = await run(tool({ handler }), "tesoreria");
    expect(r.ok).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ tool: "demo", result: "denegado", connectionId: "c1", userId: "u1" }));
  });
  test("entrada inválida → error sin ejecutar", async () => {
    const handler = vi.fn();
    const r = await run(tool({ handler }), "presidente", { q: 5 });
    expect(r.ok).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ result: "error" }));
  });
  test("ok: devuelve datos rotulados, registra pedido y auditoría con la cantidad de filas", async () => {
    const r = await run(tool());
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.text).toContain("<datos etiqueta=\"demo\">");
    expect(h.touch).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", id: "c1", ip: "1.1.1.1" }));
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ result: "ok", rowCount: 1 }));
  });
  test("más de 50 filas se recortan y se avisa", async () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({ i }));
    const r = await run(tool({ handler: async () => ({ data: rows, rowCount: rows.length }) }));
    expect(MAX_ROWS).toBe(50);
    if (r.ok) {
      expect((r.text.match(/"i":/g) ?? []).length).toBe(50);
      expect(r.text).toContain("Resultado recortado");
    }
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ rowCount: 50 }));
  });
  test("salida mayor a 60 000 bytes se corta", async () => {
    const big = [{ t: "x".repeat(70_000) }];
    const r = await run(tool({ handler: async () => ({ data: big, rowCount: 1 }) }));
    expect(MAX_BYTES).toBe(60_000);
    if (r.ok) {
      expect(r.text.length).toBeLessThanOrEqual(MAX_BYTES + 400);
      expect(r.text).toContain("Resultado recortado");
      expect(r.text).toContain("</datos>"); // el cierre de los datos no se pierde al recortar
    }
  });
  test("ToolDenied del handler → denegado (por ejemplo, médico sin ficha)", async () => {
    const r = await run(tool({ handler: async () => { throw new ToolDenied(); } }));
    expect(r.ok).toBe(false);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ result: "denegado" }));
  });
  test("excepción del handler → mensaje genérico, sin filtrar el interno", async () => {
    const r = await run(tool({ handler: async () => { throw new Error("secreto interno db"); } }));
    expect(r.ok).toBe(false);
    expect(r.text).not.toContain("secreto interno");
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ result: "error" }));
  });
  test("si no se puede auditar, no se entrega ningún dato (falla cerrado)", async () => {
    h.audit.mockRejectedValueOnce(new Error("db"));
    const r = await run(tool());
    expect(r.ok).toBe(false);
    expect(r.text).not.toContain("<datos");
  });
  test("las herramientas de salud se marcan en la auditoría y los argumentos sensibles no se guardan", async () => {
    await run(tool({ health: true }), "presidente", { q: "x" });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ argsSummary: expect.objectContaining({ _salud: true }) }));
  });
});
