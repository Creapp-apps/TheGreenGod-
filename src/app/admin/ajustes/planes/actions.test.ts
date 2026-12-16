import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, instrumentedTenantDb, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import type { TenantDb } from "@/lib/tenant/db";
import { parsePlans } from "@/lib/paciente/plans";

const A = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({ db: null as unknown as TenantDb }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111" })),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({ ...(await orig<object>()), getTenantDb: () => h.db }));

import { guardarPermanencia, guardarPlanes } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  const i = instrumentedTenantDb(A);
  h.db = i.db;
  requests = i.requests;
});

describe("guardarPlanes", () => {
  test("guarda con upsert en business_settings, clave planes, del tenant", async () => {
    const planes = parsePlans([{ slug: "bronce", cuota: 50000 }]);
    expect(await guardarPlanes(planes)).toEqual({ ok: true });
    const post = requests.filter((r) => r.method === "POST");
    expect(post).toHaveLength(1);
    expect(post[0].body).toMatchObject({ tenant_id: A, key: "planes" });
    expect((post[0].body as { value: { slug: string; cuota: number | null }[] }).value[0]).toMatchObject({ slug: "bronce", cuota: 50000 });
    assertAllScoped(requests, A);
  });
  test("rechaza gramos fuera de rango o cuota negativa y no guarda", async () => {
    const planes = parsePlans(null);
    planes[0] = { ...planes[0], gramos: 0 };
    planes[1] = { ...planes[1], cuota: -5 };
    const res = await guardarPlanes(planes);
    expect(res.ok).toBe(false);
    expect(Object.keys(res.fieldErrors ?? {})).toEqual(["bronce.gramos", "plata.cuota"]);
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
  });
});

describe("guardarPermanencia", () => {
  test("guarda los escalones ordenados en la clave planes_permanencia", async () => {
    expect(await guardarPermanencia([{ desde: 6, pct: 5 }, { desde: 3, pct: 3 }])).toEqual({ ok: true });
    const post = requests.filter((r) => r.method === "POST");
    expect(post[0].body).toMatchObject({ tenant_id: A, key: "planes_permanencia", value: [{ desde: 3, pct: 3 }, { desde: 6, pct: 5 }] });
  });
  test("un escalón inválido (0 meses o más de 50 %) no guarda nada", async () => {
    expect((await guardarPermanencia([{ desde: 0, pct: 3 }])).ok).toBe(false);
    expect((await guardarPermanencia([{ desde: 3, pct: 80 }])).ok).toBe(false);
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
  });
});
