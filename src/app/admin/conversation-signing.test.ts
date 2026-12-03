import { beforeEach, describe, expect, test, vi } from "vitest";

type Row = Record<string, unknown>;
const h = vi.hoisted(() => ({
  role: "admin" as "admin" | "agente",
  rows: [] as Record<string, unknown>[],
  error: null as unknown,
  adminCreated: 0,
}));

// Fake de asociacion_borradores que aplica de verdad los filtros sobre filas en memoria.
function query(rows: Row[]) {
  let out = [...rows];
  const b: Record<string, unknown> = {
    select: () => b,
    eq: (c: string, v: unknown) => ((out = out.filter((r) => r[c] === v)), b),
    is: (c: string, v: null) => ((out = out.filter((r) => r[c] === v)), b),
    not: (c: string, op: string, v: null) => {
      if (op === "is") out = out.filter((r) => r[c] !== v);
      return b;
    },
    gt: (c: string, v: string) =>
      ((out = out.filter((r) => typeof r[c] === "string" && Date.parse(r[c] as string) > Date.parse(v))), b),
    limit: (n: number) => ((out = out.slice(0, n)), b),
    then: (res: (v: unknown) => unknown) =>
      Promise.resolve(h.error ? { data: null, error: h.error } : { data: out, error: null }).then(res),
  };
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (needed: string) => {
    if (needed === "eliminar" && h.role !== "admin") throw new Error("REDIRECT:/acceso-denegado");
    return { id: "staff1", role: h.role, full_name: null };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => ({}) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    h.adminCreated++;
    return { from: () => query(h.rows) };
  },
}));

import { requirePermission } from "@/lib/auth/roles";
import { getDeleteChatInfo } from "./conversation-actions";

const CID = "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b";
const OTHER = "11111111-2222-4333-8444-555555555555";
const inHours = (hrs: number) => new Date(Date.now() + hrs * 3600_000).toISOString();
const draft = (over: Row = {}): Row => ({
  id: "d1",
  conversation_id: CID,
  token_hash: "hash-secreto",
  used_at: null,
  expires_at: inHours(24),
  data: { nombre: "dato del paciente" },
  ...over,
});

beforeEach(() => {
  h.role = "admin";
  h.rows = [];
  h.error = null;
  h.adminCreated = 0;
  vi.mocked(requirePermission).mockClear();
});

describe("getDeleteChatInfo", () => {
  test("solo admin: un agente es rechazado antes de tocar la base", async () => {
    h.role = "agente";
    await expect(getDeleteChatInfo(CID)).rejects.toThrow("REDIRECT:/acceso-denegado");
    expect(h.adminCreated).toBe(0);
  });

  test("id que no es uuid: error genérico sin consultar", async () => {
    expect(await getDeleteChatInfo("c1")).toEqual({ ok: false, error: "No se pudo cargar la información." });
    expect(h.adminCreated).toBe(0);
    expect(requirePermission).toHaveBeenCalledWith("eliminar");
  });

  test("link vigente → true", async () => {
    h.rows = [draft()];
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: true });
  });

  test("sin borrador → false", async () => {
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: false });
  });

  test("borrador de otra conversación → false", async () => {
    h.rows = [draft({ conversation_id: OTHER })];
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: false });
  });

  test("link vencido → false", async () => {
    h.rows = [draft({ expires_at: inHours(-1) })];
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: false });
  });

  test("link ya usado → false", async () => {
    h.rows = [draft({ used_at: inHours(-2) })];
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: false });
  });

  test("borrador sin link emitido (token_hash null) → false", async () => {
    h.rows = [draft({ token_hash: null })];
    expect(await getDeleteChatInfo(CID)).toEqual({ ok: true, pendingSigningLink: false });
  });

  test("no filtra datos: la respuesta no incluye token ni datos del borrador", async () => {
    h.rows = [draft()];
    const res = await getDeleteChatInfo(CID);
    expect(Object.keys(res).sort()).toEqual(["ok", "pendingSigningLink"]);
    const json = JSON.stringify(res);
    expect(json).not.toContain("hash-secreto");
    expect(json).not.toContain("dato del paciente");
  });

  test("error de base → error genérico", async () => {
    h.error = { message: "db detalle interno" };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await getDeleteChatInfo(CID);
    spy.mockRestore();
    expect(res).toEqual({ ok: false, error: "No se pudo cargar la información." });
  });
});
