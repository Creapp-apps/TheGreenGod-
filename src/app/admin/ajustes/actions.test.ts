import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, instrumentedTenantDb, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const h = vi.hoisted(() => ({ deny: false, dbIds: [] as string[], db: null as unknown as TenantDb }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => {
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => { throw new Error("sin cliente de sesión en este test"); } }));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    h.dbIds.push(id);
    return h.db;
  },
}));

import { saveOrgSettings } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  const i = instrumentedTenantDb(A);
  h.db = i.db;
  requests = i.requests;
  h.dbIds = [];
  h.deny = false;
});

const org = { legal_name: "Asociación A", cuit: "20-12345678-6", reprocann_registration: "REG-123", cultivo_address: "Calle 123, Ciudad" };

describe("saveOrgSettings", () => {
  test("upsert de business_settings lleva tenant_id A (y no B aunque venga en el form)", async () => {
    const res = await saveOrgSettings({ ...org, tenant_id: B, tenantId: B } as never, "legal");
    expect(res).toEqual({ ok: true });
    expect(h.dbIds).toEqual([A]);
    const post = requests.filter((r) => r.method === "POST");
    expect(post).toHaveLength(1);
    expect(post[0].url).toContain("on_conflict=tenant_id%2Ckey");
    expect(post[0].body).toMatchObject({ tenant_id: A, key: "organization" });
    expect(JSON.stringify(requests)).not.toContain(B);
    assertAllScoped(requests, A);
  });
  test("sin permiso de Ajustes: no se toca la base", async () => {
    h.deny = true;
    await expect(saveOrgSettings(org as never, "legal")).rejects.toThrow("NEXT_REDIRECT");
    expect(h.dbIds).toEqual([]);
    expect(requests).toEqual([]);
  });
  test("cada sección exige solo sus obligatorios", async () => {
    // Contacto sin razón social ni CUIT guarda; legal sin REPROCANN no.
    const contacto = { legal_address: "Calle 1", city: "CABA", province: "Buenos Aires", contact_email: "a@b.com", contact_phone: "1122334455" };
    expect((await saveOrgSettings(contacto as never, "contacto")).ok).toBe(true);
    const sinReprocann = await saveOrgSettings({ legal_name: "X", cuit: "20-12345678-6" } as never, "legal");
    expect(sinReprocann.ok).toBe(false);
    expect(sinReprocann.fieldErrors?.reprocann_registration).toBeTruthy();
  });
  test("datos inválidos: no se toca la base", async () => {
    expect((await saveOrgSettings({ legal_name: "" } as never, "legal")).ok).toBe(false);
    expect(h.dbIds).toEqual([]);
  });
});
