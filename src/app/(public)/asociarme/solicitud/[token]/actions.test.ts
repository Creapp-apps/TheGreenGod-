import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { makeFakeDb, type FakeDb } from "@/lib/finanzas/testing/fake-db";

vi.mock("server-only", () => ({}));
let fake: FakeDb;
const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
vi.mock("@/lib/tenant/request-db", () => ({ requestTenantDb: async () => Object.assign(fake.db, { tenantId: T }) }));
vi.mock("@/lib/publico/client-ip", () => ({ clientIpHash: async () => "ip" }));
const waits: number[] = [];
vi.mock("@/lib/publico/rate-limit", () => ({ rateLimitWait: vi.fn(async () => waits.shift() ?? 0) }));
vi.mock("@/lib/asociacion/submit", () => ({
  loadOrg: async () => ({ legal_name: "ONG Test", cuit: "30-12345678-9" }),
  toPatient: (d: Record<string, unknown>) => d,
}));
vi.mock("@/lib/incorporacion/lead-draft", () => ({ datosParaDocumento: (l: { dni?: string | null; contacts?: { display_name?: string } }) => (l.dni ? { ok: true, datos: { dni: l.dni, nombre: (l.contacts?.display_name ?? "").split(" ")[0] } } : { ok: false, faltan: ["DNI"] }) }));
vi.mock("@/lib/asociacion/solicitud-alta", () => ({
  buildSolicitudAlta: () => ({ ok: true, doc: { title: "NOTA", version: "v1", paragraphs: ["a", "b"], signature: "x" } }),
  saPlainText: () => "TEXTO",
}));

import { createSolicitudLink } from "@/lib/asociacion/solicitud-link";
import { signSolicitud, solicitudPageData, unlockSolicitud } from "./actions";

const LEAD = "33333333-3333-4333-8333-333333333333";
const FIRMA = "data:image/png;base64," + "A".repeat(300);
let link: ReturnType<typeof createSolicitudLink>;

beforeEach(() => {
  waits.length = 0;
  vi.stubEnv("INTEGRATIONS_KEK_1", randomBytes(32).toString("base64"));
  vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "1");
  fake = makeFakeDb({
    leads: [{ id: LEAD, dni: "12345678", contacts: { display_name: "Sebastian Entraiga", phone: null, email: null } }],
  }, { lead_firmas: [["lead_id", "kind"]] });
  link = createSolicitudLink(T, LEAD);
});

describe("solicitud por enlace", () => {
  test("enlace inválido o de otra ONG: no disponible; válido: ok", async () => {
    expect(await solicitudPageData("basura")).toEqual({ state: "invalid" });
    expect(await solicitudPageData(link.token)).toEqual({ state: "ok" });
  });
  test("un código incorrecto no muestra el documento; el correcto sí", async () => {
    expect(await unlockSolicitud(link.token, "000000" === link.code ? "000001" : "000000")).toMatchObject({ ok: false, error: "codigo_incorrecto" });
    expect((await unlockSolicitud(link.token, link.code)).ok).toBe(true);
  });
  test("firmar guarda la evidencia una sola vez y después el enlace queda firmado", async () => {
    expect((await signSolicitud(link.token, link.code, FIRMA)).ok).toBe(true);
    expect(fake.tables.lead_firmas[0]).toMatchObject({ lead_id: LEAD, kind: "solicitud_alta", texto: "TEXTO", firma: FIRMA, version: "v1" });
    expect(await solicitudPageData(link.token)).toEqual({ state: "firmada" });
    expect((await signSolicitud(link.token, link.code, FIRMA)).ok).toBe(false);
    expect(fake.tables.lead_firmas).toHaveLength(1);
  });
  test("sin el código correcto o con firma inválida no se guarda nada", async () => {
    expect((await signSolicitud(link.token, "999999" === link.code ? "999998" : "999999", FIRMA)).ok).toBe(false);
    expect((await signSolicitud(link.token, link.code, "no-es-una-firma")).ok).toBe(false);
    expect(fake.tables.lead_firmas ?? []).toHaveLength(0);
  });
  test("con el límite de ráfagas activo no responde ni guarda", async () => {
    waits.push(30);
    expect(await solicitudPageData(link.token)).toEqual({ state: "limited", retryAfter: 30 });
    waits.push(0, 20);
    expect((await signSolicitud(link.token, link.code, FIRMA)).ok).toBe(false);
    expect(fake.tables.lead_firmas ?? []).toHaveLength(0);
  });
});
