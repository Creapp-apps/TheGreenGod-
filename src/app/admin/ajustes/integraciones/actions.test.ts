import { beforeEach, describe, expect, test, vi } from "vitest";

const SESSION_TENANT = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({
  deny: false,
  existing: null as null | { publicIdentifiers: Record<string, string> },
  saveError: null as Error | null,
  saved: [] as unknown[][],
  disconnected: [] as unknown[][],
  rotated: [] as unknown[][],
  invalidated: [] as unknown[],
  storedToken: "EAAB-guardado-" + "y".repeat(20) as string | null,
  verify: { ok: true } as { ok: boolean; reason?: string; field?: string },
  verifyCalls: [] as unknown[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => {
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", tenantId: SESSION_TENANT };
  }),
}));
vi.mock("@/lib/integrations/service", () => ({
  getIntegration: vi.fn(async () => h.existing),
  saveIntegration: vi.fn(async (...a: unknown[]) => {
    if (h.saveError) throw h.saveError;
    h.saved.push(a);
    return {};
  }),
  getIntegrationSecrets: vi.fn(async () => (h.storedToken ? { secrets: { graphToken: h.storedToken } } : null)),
  disconnectIntegration: vi.fn(async (...a: unknown[]) => void h.disconnected.push(a)),
  rotateWebhookKey: vi.fn(async (...a: unknown[]) => (h.rotated.push(a), "nuevaclave")),
  invalidateIntegrationCache: vi.fn((t: unknown) => void h.invalidated.push(t)),
}));

vi.mock("@/lib/integrations/verify-meta", () => ({
  verifyMetaOwnership: vi.fn(async (i: unknown) => (h.verifyCalls.push(i), h.verify)),
}));

import { disconnectMeta, rotateMetaWebhookKey, saveMetaIntegration } from "./actions";
import { requirePermission } from "@/lib/auth/roles";

const OK = { appSecret: "a".repeat(32), verifyToken: "token-de-verificacion", graphToken: "EAAB" + "x".repeat(40), phoneNumberId: "123456789012345" };

beforeEach(() => {
  h.deny = false;
  h.existing = { publicIdentifiers: { ig_user_id: "17841400000000000" } };
  h.saveError = null;
  h.saved = [];
  h.disconnected = [];
  h.rotated = [];
  h.invalidated = [];
  h.verify = { ok: true };
  h.verifyCalls = [];
  h.storedToken = "EAAB-guardado-" + "y".repeat(20);
  vi.mocked(requirePermission).mockClear();
});

describe("Ajustes → Integraciones: acciones", () => {
  test("un rol que no es Presidente es rechazado antes de tocar la base", async () => {
    h.deny = true;
    await expect(saveMetaIntegration(OK)).rejects.toThrow("NEXT_REDIRECT");
    await expect(disconnectMeta()).rejects.toThrow("NEXT_REDIRECT");
    await expect(rotateMetaWebhookKey()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.saved.length + h.disconnected.length + h.rotated.length).toBe(0);
    expect(vi.mocked(requirePermission)).toHaveBeenCalledWith("integraciones");
  });

  test("el tenantId sale de la sesión y un tenantId en el input se ignora", async () => {
    const r = await saveMetaIntegration({ ...OK, tenantId: "99999999-9999-4999-8999-999999999999" } as never);
    expect(r).toEqual({ ok: true });
    expect(h.saved[0][0]).toBe(SESSION_TENANT);
    expect(h.saved[0][1]).toBe("meta");
    expect(h.invalidated).toContain(SESSION_TENANT);
  });

  test("campo secreto vacío conserva el guardado", async () => {
    const r = await saveMetaIntegration({ appSecret: "", verifyToken: undefined, graphToken: "  ", phoneNumberId: "555000111222" });
    expect(r).toEqual({ ok: true });
    const input = h.saved[0][2] as { secrets: Record<string, string>; identifierPatch: { set: Record<string, string>; delete: string[] } };
    expect(input.secrets).toEqual({});
    // solo viajan los cambios (lo que no vino no se toca; se mezcla al escribir)
    expect(input.identifierPatch).toEqual({ set: { phone_number_id: "555000111222" }, delete: [] });
  });

  test("un identificador enviado vacío se borra", async () => {
    await saveMetaIntegration({ igUserId: "" });
    expect((h.saved[0][2] as { identifierPatch: unknown }).identifierPatch).toEqual({ set: {}, delete: ["ig_user_id"] });
  });

  test("appSecret con espacios o largo fuera de rango → error es-AR", async () => {
    for (const bad of ["abc def ghi jkl", "corto", "x".repeat(600)]) {
      const r = await saveMetaIntegration({ appSecret: bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/App Secret/);
    }
    expect(h.saved.length).toBe(0);
  });

  test("tipos inválidos (null, número) → mensaje en español, no el de zod", async () => {
    const r = await saveMetaIntegration({ appSecret: null, phoneNumberId: 123 } as never);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/^Revisá los datos/) });
  });

  test("ids públicos y número de chat inválidos → error", async () => {
    expect((await saveMetaIntegration({ phoneNumberId: "12ab" })).ok).toBe(false);
    expect((await saveMetaIntegration({ chatNumber: "123" })).ok).toBe(false);
    expect((await saveMetaIntegration({ chatNumber: "+54 9 11 5555-1234" })).ok).toBe(true);
    expect((h.saved[0][2] as { identifierPatch: { set: Record<string, string> } }).identifierPatch.set.chat_number).toBe("5491155551234");
  });

  test("phoneNumberId ya registrado por otra ONG → error es-AR sin revelar cuál ONG", async () => {
    h.saveError = new Error('integrations_save_failed: duplicate key value violates unique constraint "tenant_integrations_phone_number_id_key"');
    const r = await saveMetaIntegration(OK);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/No pudimos guardar ese identificador/) });
    expect(JSON.stringify(r)).not.toMatch(/duplicate|tenant_integrations|11111111/);
  });

  test("error inesperado: mensaje genérico, sin filtrar detalles", async () => {
    h.saveError = new Error("boom con secreto abc");
    const r = await saveMetaIntegration(OK);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/No pudimos guardar/) });
    expect(JSON.stringify(r)).not.toContain("boom");
  });

  test("disconnect deja la integración desconectada y limpia la caché", async () => {
    expect(await disconnectMeta()).toEqual({ ok: true });
    expect(h.disconnected[0]).toEqual([SESSION_TENANT, "meta"]);
    expect(h.invalidated).toContain(SESSION_TENANT);
  });

  test("rotar la clave: sin integración guardada no hace nada", async () => {
    h.existing = null;
    const r = await rotateMetaWebhookKey();
    expect(r.ok).toBe(false);
    expect(h.rotated.length).toBe(0);
  });

  test("rotar la clave de la ONG de la sesión", async () => {
    expect(await rotateMetaWebhookKey()).toEqual({ ok: true });
    expect(h.rotated[0]).toEqual([SESSION_TENANT, "meta"]);
  });

  test("not_owner: no guarda, nombra el campo y no toca la integración existente", async () => {
    h.verify = { ok: false, reason: "not_owner", field: "phone_number_id" };
    const r = await saveMetaIntegration(OK);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/ID del número de WhatsApp no pertenece/) });
    expect(h.saved.length).toBe(0);
    expect(h.invalidated.length).toBe(0);
  });

  test("unavailable devuelve reintentá sin guardar; invalid_token pide token nuevo", async () => {
    h.verify = { ok: false, reason: "unavailable" };
    expect(await saveMetaIntegration(OK)).toEqual({ ok: false, error: expect.stringMatching(/Reintentá/) });
    h.verify = { ok: false, reason: "invalid_token" };
    expect(await saveMetaIntegration(OK)).toEqual({ ok: false, error: expect.stringMatching(/token de acceso/) });
    expect(h.saved.length).toBe(0);
  });

  test("usa el token nuevo si llegó, si no el guardado; solo verifica ids que cambiaron", async () => {
    await saveMetaIntegration({ phoneNumberId: "555000111222", igUserId: "17841400000000000" });
    expect(h.verifyCalls[0]).toMatchObject({ graphToken: h.storedToken, identifiers: { phone_number_id: "555000111222" } });
    expect(Object.keys((h.verifyCalls[0] as { identifiers: object }).identifiers)).toEqual(["phone_number_id"]);
    h.verifyCalls = [];
    await saveMetaIntegration(OK);
    expect(h.verifyCalls[0]).toMatchObject({ graphToken: OK.graphToken });
    h.verifyCalls = [];
    await saveMetaIntegration({ igUserId: "17841400000000000", appSecret: "a".repeat(20) });
    expect(h.verifyCalls.length).toBe(0);
  });

  test("sin token (nuevo ni guardado) no se pueden guardar ids", async () => {
    h.storedToken = null;
    const r = await saveMetaIntegration({ phoneNumberId: "555000111222" });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/token de acceso/) });
    expect(h.verifyCalls.length).toBe(0);
    expect(h.saved.length).toBe(0);
  });

  test("integrations_conflict devuelve el mensaje genérico", async () => {
    h.saveError = new Error("integrations_conflict");
    expect(await saveMetaIntegration(OK)).toEqual({ ok: false, error: expect.stringMatching(/No pudimos guardar/) });
  });

  test("falta la Página o la WABA padre: mensaje claro, sin guardar", async () => {
    h.verify = { ok: false, reason: "missing_parent", field: "ig_user_id", parent: "page_id" } as never;
    expect(await saveMetaIntegration({ ...OK, igUserId: "17841499999999999" })).toEqual({ ok: false, error: expect.stringMatching(/página de Facebook/) });
    h.verify = { ok: false, reason: "missing_parent", field: "phone_number_id", parent: "waba_id" } as never;
    expect(await saveMetaIntegration(OK)).toEqual({ ok: false, error: expect.stringMatching(/WhatsApp Business/) });
    expect(h.saved.length).toBe(0);
  });

  test("el mensaje de duplicado no revela que el id está en otra cuenta", async () => {
    h.saveError = new Error("duplicate key value violates unique constraint");
    const r = await saveMetaIntegration(OK);
    expect(JSON.stringify(r)).not.toMatch(/otra cuenta|otra ONG|registrado/);
  });
});
