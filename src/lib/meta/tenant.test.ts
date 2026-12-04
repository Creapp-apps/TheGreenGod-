import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { resolveInboundTenant } from "./tenant";

const wa = (...phones: (string | undefined)[]) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: phones.map((p) => ({ field: "messages", value: { metadata: p === undefined ? undefined : { phone_number_id: p }, messages: [] } })) }],
});
const ig = (...ids: string[]) => ({ object: "instagram", entry: ids.map((id) => ({ id, messaging: [] })) });

describe("resolveInboundTenant", () => {
  beforeEach(() => {
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "1111");
    vi.stubEnv("IG_USER_ID", "2222");
    vi.stubEnv("PAGE_ID", "3333");
  });
  afterEach(() => vi.unstubAllEnvs());

  test("phone_number_id de las variables de entorno -> la ONG legada", () => {
    expect(resolveInboundTenant(wa("1111"))).toBe(LEGACY_INTEGRATION_TENANT_ID);
    expect(resolveInboundTenant(wa("1111", "1111"))).toBe(LEGACY_INTEGRATION_TENANT_ID);
  });

  test("phone_number_id desconocido -> null (se descarta)", () => {
    expect(resolveInboundTenant(wa("9999"))).toBeNull();
  });

  test("un payload mezclado (un número propio y uno ajeno) -> null", () => {
    expect(resolveInboundTenant(wa("1111", "9999"))).toBeNull();
  });

  test("WhatsApp sin metadata o sin cambios de mensajes -> null", () => {
    expect(resolveInboundTenant(wa(undefined))).toBeNull();
    expect(resolveInboundTenant({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "account_update", value: {} }] }] })).toBeNull();
  });

  test("Instagram: entry.id igual a IG_USER_ID o PAGE_ID -> la ONG legada; otro -> null", () => {
    expect(resolveInboundTenant(ig("2222"))).toBe(LEGACY_INTEGRATION_TENANT_ID);
    expect(resolveInboundTenant(ig("3333"))).toBe(LEGACY_INTEGRATION_TENANT_ID);
    expect(resolveInboundTenant(ig("2222", "7777"))).toBeNull();
    expect(resolveInboundTenant(ig("7777"))).toBeNull();
  });

  test("sin variables de entorno (o vacías) nada coincide: null, incluso con ids vacíos o undefined", () => {
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "");
    vi.stubEnv("IG_USER_ID", "");
    vi.stubEnv("PAGE_ID", "");
    expect(resolveInboundTenant(wa(""))).toBeNull();
    expect(resolveInboundTenant(ig(""))).toBeNull();
    vi.unstubAllEnvs();
    expect(resolveInboundTenant(wa("1111"))).toBeNull();
  });

  test("la ONG no sale del payload: un tenant_id adentro no cambia el resultado", () => {
    const p = { ...wa("9999"), tenant_id: "22222222-2222-4222-8222-222222222222" };
    expect(resolveInboundTenant(p)).toBeNull();
    const q = { ...wa("1111"), tenant_id: "22222222-2222-4222-8222-222222222222" };
    expect(resolveInboundTenant(q)).toBe(LEGACY_INTEGRATION_TENANT_ID);
  });

  test("objetos desconocidos, payloads vacíos o con otra forma -> null", () => {
    for (const p of [null, undefined, 1, "x", {}, { object: "page", entry: [{ id: "2222" }] }, { object: "instagram" }, { object: "instagram", entry: [] }, { object: "instagram", entry: [null] }]) {
      expect(resolveInboundTenant(p)).toBeNull();
    }
  });
});
