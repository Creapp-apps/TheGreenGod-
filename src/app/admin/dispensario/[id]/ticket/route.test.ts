import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const D1 = "33333333-3333-4333-8333-333333333331";
const M1 = "44444444-4444-4444-8444-444444444441";

const h = vi.hoisted(() => ({
  deny: false,
  perms: [] as string[],
  dbIds: [] as string[],
  db: null as unknown as TenantDb,
  pdf: [] as { org: unknown; dispensation: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    h.perms.push(p);
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "u1", role: "presidente", active: true, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    h.dbIds.push(id);
    return h.db;
  },
}));
vi.mock("@/lib/brand/branding", () => ({
  getBrandingForDocument: async (id: string) => ({ tenantId: id, displayName: "ONG A", palette: {}, logoMarkUrl: null }),
}));
vi.mock("@/lib/brand/logo-bytes", () => ({ fetchLogoBytes: async () => null }));
vi.mock("@/lib/dispensario/ticket-pdf", () => ({
  buildTicketPdf: async (i: { org: unknown; dispensation: unknown }) => {
    h.pdf.push(i);
    return new Uint8Array([37, 80, 68, 70]);
  },
}));

import { GET } from "./route";

let requests: RecordedRequest[];
let found: boolean;
const dispensation = {
  id: D1, ticket_number: 7, member_id: M1, member_name: "Ana Paz", member_dni: "30111222", strain_id: null, strain_name: "Cepa A",
  product: "flores", quantity: "5", unit: "g", notes: null, dispensed_at: "2026-05-10T15:00:00Z", dispensed_by: null, voided_at: null, void_reason: null,
};
const call = (id: string, qs = "") => GET(new Request(`http://a.test/admin/dispensario/${id}/ticket${qs}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  h.deny = false;
  h.perms = [];
  h.dbIds = [];
  h.pdf = [];
  found = true;
  const f = fakeRestTenantDb(A, (table) => {
    if (table === "dispensations") return found ? [dispensation] : [];
    if (table === "business_settings") return [{ value: { legal_name: "Asociación A" } }];
    return [];
  });
  h.db = f.db;
  requests = f.requests;
});

describe("GET /admin/dispensario/[id]/ticket", () => {
  test("valida el permiso del dispensario y lee todo (dispensas, mes, organización, zona) por getTenantDb(A)", async () => {
    const res = await GET(new Request("http://a.test/x?descargar=1"), { params: Promise.resolve({ id: D1 }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/pdf");
    expect(res.headers.get("Content-Disposition")).toContain("attachment");
    expect(h.perms).toEqual(["dispensario"]);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
    assertAllScoped(requests, A);
    // la organización sale de la ONG de la sesión (con filtro tenant_id), no de la primera fila que aparezca
    const org = requests.find((r) => r.url.includes("/business_settings") && r.url.includes("key=eq.organization"));
    expect(org?.url).toContain(`tenant_id=eq.${A}`);
    expect(h.pdf[0].org).toMatchObject({ legal_name: "Asociación A" });
  });

  test("id de una dispensa de B (no existe en A) -> 404 sin datos de ninguna ONG", async () => {
    found = false;
    const res = await call(D1);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not found");
    expect(h.pdf).toEqual([]);
    // no se llegó a leer la organización ni los movimientos del mes
    expect(requests.every((r) => r.url.includes("/dispensations"))).toBe(true);
    assertAllScoped(requests, A);
  });

  test("id que no es uuid -> 404 sin consultar", async () => {
    expect((await call(`${B}/../x`)).status).toBe(404);
    expect((await call("x")).status).toBe(404);
    expect(requests).toEqual([]);
  });

  test("sin permiso: se corta antes de pedir datos", async () => {
    h.deny = true;
    await expect(call(D1)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.dbIds).toEqual([]);
    expect(requests).toEqual([]);
  });
});
