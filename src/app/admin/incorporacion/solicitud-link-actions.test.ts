import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const perms: string[] = [];
vi.mock("@/lib/auth/roles", () => ({ requirePermission: vi.fn(async (p: string) => { perms.push(p); return { id: "u1", tenantId: T }; }) }));
let fake: FakeDb;
vi.mock("@/lib/tenant/db", () => ({ getTenantDb: () => fake.db }));
vi.mock("@/lib/platform/tenants", () => ({ getTenantSiteBase: async () => "https://ong.test" }));
vi.mock("@/lib/incorporacion/lead-draft", () => ({ datosParaDocumento: (l: { dni?: string | null }) => (l.dni ? { ok: true, datos: { nombre: "Sebastian" } } : { ok: false, faltan: ["DNI"] }) }));
const org = vi.hoisted(() => ({ ok: true }));
vi.mock("@/lib/asociacion/solicitud-alta", () => ({ buildSolicitudAlta: () => (org.ok ? { ok: true, doc: {} } : { ok: false, error: "org_incompleta" }) }));
vi.mock("@/lib/asociacion/submit", () => ({ loadOrg: async () => ({}), toPatient: (d: unknown) => d }));

import { openSolicitudLink } from "@/lib/asociacion/solicitud-link";
import { generarSolicitudOnline } from "./solicitud-link-actions";

const CARD = "11111111-1111-4111-8111-111111111111";
const LEAD = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  perms.length = 0;
  org.ok = true;
  vi.stubEnv("INTEGRATIONS_KEK_1", randomBytes(32).toString("base64"));
  vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "1");
  fake = makeFakeDb({
    member_onboarding: [{ id: CARD, lead_id: LEAD }],
    leads: [{ id: LEAD, dni: "12345678", contacts: { display_name: "Sebastian Entraiga" } }],
  });
});

describe("generarSolicitudOnline", () => {
  test("arma un enlace que abre el lead de la tarjeta, con código y mensaje listo para enviar", async () => {
    const r = await generarSolicitudOnline(CARD);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(perms).toContain("socios.editar");
    expect(r.url.startsWith("https://ong.test/asociarme/solicitud/")).toBe(true);
    expect(openSolicitudLink(T, r.url.split("/").pop()!)).toMatchObject({ leadId: LEAD, code: r.code });
    expect(r.mensaje).toContain(r.url);
    expect(r.mensaje).toContain(r.code);
  });
  test("si ya firmó, no genera enlace", async () => {
    fake.tables.lead_firmas = [{ id: "f1", lead_id: LEAD, kind: "solicitud_alta" }];
    expect(await generarSolicitudOnline(CARD)).toEqual({ ok: false, error: "ya_firmada" });
  });
  test("tarjeta inexistente, datos incompletos o ONG sin razón social/CUIT: error claro", async () => {
    expect(await generarSolicitudOnline("33333333-3333-4333-8333-333333333333")).toEqual({ ok: false, error: "no_encontrada" });
    expect(await generarSolicitudOnline("nada")).toEqual({ ok: false, error: "no_encontrada" });
    org.ok = false;
    expect(await generarSolicitudOnline(CARD)).toEqual({ ok: false, error: "org_incompleta" });
    org.ok = true;
    fake.tables.leads[0].dni = null;
    expect(await generarSolicitudOnline(CARD)).toEqual({ ok: false, error: "datos_incompletos", faltan: ["DNI"] });
  });
});
