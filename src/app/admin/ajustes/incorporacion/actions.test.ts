import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, instrumentedTenantDb, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import type { TenantDb } from "@/lib/tenant/db";
import { DEFAULT_PLAN, type IncorporacionPlan } from "@/lib/incorporacion/plan";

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
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    h.dbIds.push(id);
    return h.db;
  },
}));

import { getPlan, savePlan } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  const i = instrumentedTenantDb(A);
  h.db = i.db;
  requests = i.requests;
  h.dbIds = [];
  h.deny = false;
});

const valid: IncorporacionPlan = { ...DEFAULT_PLAN, alta_monto: 40000, expensa_monto: 60000, alta_descontable: true };

describe("savePlan", () => {
  test("guarda con upsert en business_settings, key incorporacion_plan y tenant A (no B)", async () => {
    const res = await savePlan({ ...valid, tenant_id: B } as never);
    expect(res).toEqual({ ok: true });
    expect(h.dbIds).toEqual([A]);
    const post = requests.filter((r) => r.method === "POST");
    expect(post).toHaveLength(1);
    expect(post[0].url).toContain("on_conflict=tenant_id%2Ckey");
    expect(post[0].body).toMatchObject({ tenant_id: A, key: "incorporacion_plan", value: { alta_monto: 40000, expensa_monto: 60000, alta_descontable: true } });
    expect(JSON.stringify(requests)).not.toContain(B);
    assertAllScoped(requests, A);
  });

  test("monto negativo: error de campo y no toca la base", async () => {
    const res = await savePlan({ ...valid, alta_monto: -1 });
    expect(res.ok).toBe(false);
    expect(res.error).toBe("datos_invalidos");
    expect(res.fieldErrors).toHaveProperty("alta_monto");
    expect(requests).toEqual([]);
  });

  test("mensaje de más de 600 caracteres: error de campo", async () => {
    const res = await savePlan({ ...valid, mensaje: "a".repeat(601) });
    expect(res.fieldErrors).toHaveProperty("mensaje");
    expect(requests).toEqual([]);
  });

  test("vencimiento fuera de 1–30 días: error de campo", async () => {
    const res = await savePlan({ ...valid, vencimientos_dias: { ...valid.vencimientos_dias, contactada: 45 } });
    expect(res.fieldErrors).toHaveProperty("vencimientos_dias.contactada");
    expect(requests).toEqual([]);
  });

  test("sin permiso de Ajustes: no se toca la base", async () => {
    h.deny = true;
    await expect(savePlan(valid)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.dbIds).toEqual([]);
    expect(requests).toEqual([]);
  });
});

describe("getPlan", () => {
  test("sin fila guardada devuelve el plan por defecto, leyendo solo la ONG A", async () => {
    const plan = await getPlan();
    expect(plan).toEqual(DEFAULT_PLAN);
    expect(h.dbIds).toEqual([A]);
    assertAllScoped(requests, A);
  });
});
