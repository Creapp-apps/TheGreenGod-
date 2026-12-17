import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, instrumentedTenantDb, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const h = vi.hoisted(() => ({ db: null as unknown as TenantDb }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111" })),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({ ...(await orig<object>()), getTenantDb: () => h.db }));

import { requirePermission } from "@/lib/auth/roles";
import { getGeneticasParaPlanes, guardarPermanencia, guardarPlanes } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  const i = instrumentedTenantDb(A);
  h.db = i.db;
  requests = i.requests;
});

/** Base falsa mínima: graba los upserts y responde las lecturas con las filas dadas. */
function fakeDb(tables: Record<string, unknown[]>) {
  const writes: { table: string; row: unknown }[] = [];
  const db = {
    from: (table: string) => {
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) b[m] = () => b;
      b.upsert = (row: unknown) => {
        writes.push({ table, row });
        return Promise.resolve({ error: null });
      };
      b.maybeSingle = async () => ({ data: null, error: null });
      b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(res);
      return b;
    },
  };
  return { db: db as unknown as TenantDb, writes };
}

describe("guardarPlanes", () => {
  const plan = (o: Record<string, unknown> = {}) => ({ slug: "p1", nombre: "Uno", gramos: 10, cuota: 50000, tono: "oro", beneficios: ["x"], geneticas: ["g1"], ...o });
  const strains = { strains: [{ id: "g1", name: "A", published: true }, { id: "g2", name: "B", published: false }] };

  test("guarda la lista completa con upsert en business_settings, clave planes", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    expect(await guardarPlanes([plan(), plan({ slug: "p2", nombre: "Dos", cuota: null, geneticas: [] })])).toEqual({ ok: true });
    expect(f.writes).toHaveLength(1);
    expect(f.writes[0].table).toBe("business_settings");
    expect(f.writes[0].row).toMatchObject({ tenant_id: A, key: "planes" });
    expect((f.writes[0].row as { value: unknown[] }).value).toHaveLength(2);
    expect((f.writes[0].row as { value: { geneticas: string[] }[] }).value[0].geneticas).toEqual(["g1"]);
  });
  test("guardar [] guarda [] (todos los planes borrados)", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    expect(await guardarPlanes([])).toEqual({ ok: true });
    expect((f.writes[0].row as { value: unknown[] }).value).toEqual([]);
  });
  test("con cuota y sin genéticas no guarda y marca el plan", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    const res = await guardarPlanes([plan({ geneticas: [] })]);
    expect(res.ok).toBe(false);
    expect(res.fieldErrors?.["p1.geneticas"]).toBeTruthy();
    expect(f.writes).toHaveLength(0);
  });
  test("nombres «Oro» y «oro» no se guardan", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    const res = await guardarPlanes([plan({ slug: "a", nombre: "Oro" }), plan({ slug: "b", nombre: "oro" })]);
    expect(res.ok).toBe(false);
    expect(f.writes).toHaveLength(0);
  });
  test("una genética que no existe se descarta al guardar", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    await guardarPlanes([plan({ geneticas: ["g1", "borrada"] })]);
    expect((f.writes[0].row as { value: { geneticas: string[] }[] }).value[0].geneticas).toEqual(["g1"]);
  });
  test("si el permiso falla (no es presidente) no toca la base", async () => {
    const f = fakeDb(strains);
    h.db = f.db;
    vi.mocked(requirePermission).mockRejectedValueOnce(new Error("REDIRECT:/acceso-denegado"));
    await expect(guardarPlanes([plan()])).rejects.toThrow();
    expect(f.writes).toHaveLength(0);
    expect(requirePermission).toHaveBeenCalledWith("ajustes");
  });
  test("las consultas salen acotadas a la ONG", async () => {
    await guardarPlanes([]);
    assertAllScoped(requests, A);
  });
});

describe("getGeneticasParaPlanes", () => {
  test("devuelve todas las genéticas con su estado de publicación", async () => {
    h.db = fakeDb({ strains: [{ id: "g1", name: "A", published: true }, { id: "g2", name: "B", published: false }] }).db;
    expect(await getGeneticasParaPlanes()).toEqual([{ id: "g1", nombre: "A", publicada: true }, { id: "g2", nombre: "B", publicada: false }]);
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
