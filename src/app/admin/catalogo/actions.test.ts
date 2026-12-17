import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const S1 = "33333333-3333-4333-8333-333333333333";

const h = vi.hoisted(() => ({
  deny: false,
  perms: [] as string[],
  dbIds: [] as string[],
  storageIds: [] as string[],
  calls: [] as { op: string; bucket: string; path?: string; type?: string; upsert?: boolean }[],
  db: null as unknown as TenantDb,
  exists: true,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    h.perms.push(p);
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
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (id: string) => {
    h.storageIds.push(id);
    return {
      upload: async (bucket: string, rel: string, _b: unknown, o?: { contentType?: string; upsert?: boolean }) => {
        h.calls.push({ op: "upload", bucket, path: rel, type: o?.contentType, upsert: o?.upsert });
        return `${id}/${rel}`;
      },
      remove: async (bucket: string, paths: string[]) => void h.calls.push({ op: "remove", bucket, path: paths[0] }),
      publicUrl: (bucket: string, full: string) => `https://sb.test/storage/v1/object/public/${bucket}/${full}`,
    };
  },
}));

import { deleteStrain, getStrain, planesDeGenetica, listStrains, removeStrainImage, saveStrain, setStrainPublished, uploadStrainImage } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  h.deny = false;
  h.perms = [];
  h.dbIds = [];
  h.storageIds = [];
  h.calls = [];
  h.exists = true;
  const f = fakeRestTenantDb(A, (table, method) => (table === "strains" && (h.exists || method === "POST") ? [{ id: S1, name: "x" }] : []));
  h.db = f.db;
  requests = f.requests;
});

const webp = (size = 10, type = "image/webp") => new File([new Uint8Array(size)], "x.webp", { type });
const form = (f: Blob | null) => {
  const fd = new FormData();
  if (f) fd.set("image", f, "x.webp");
  return fd;
};
const input = { name: "Cepa", type: "hibrida", description: "", lineage: "", thc_pct: "", cbd_pct: "", effects: [], uses: [], flavors: [], published: false, sort_order: "0" };

describe("catálogo: todo por getTenantDb de la ONG de la sesión", () => {
  test("cada action: assertAllScoped(requests, A) y solo getTenantDb(A)", async () => {
    await listStrains();
    await getStrain(S1);
    await saveStrain(null, { ...input, tenant_id: B, slug: "ong-b" } as never);
    await saveStrain(S1, { ...input, tenant_id: B } as never);
    await setStrainPublished(S1, true);
    await deleteStrain(S1);
    await uploadStrainImage(S1, form(webp()));
    await removeStrainImage(S1);
    assertAllScoped(requests, A);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
    expect(new Set(h.storageIds)).toEqual(new Set([A]));
    // el alta no puede elegir la ONG: la fila lleva A aunque el cuerpo traiga B
    const inserts = requests.filter((r) => r.method === "POST");
    expect(inserts.length).toBeGreaterThan(0);
    for (const r of inserts) expect(JSON.stringify(r.body)).not.toContain(B);
  });

  test("update/delete de una genética de B por id → no_encontrado, sin escrituras ni toques de storage", async () => {
    h.exists = false;
    expect(await saveStrain(S1, input as never)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await setStrainPublished(S1, true)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await deleteStrain(S1)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await uploadStrainImage(S1, form(webp()))).toEqual({ ok: false, error: "no_encontrado" });
    expect(await removeStrainImage(S1)).toEqual({ ok: false, error: "no_encontrado" });
    expect(await getStrain(S1)).toBeNull();
    expect(h.calls).toEqual([]);
    // nada de DELETE ni del PATCH de foto; el único PATCH (saveStrain/setPublished) quedó acotado a A y no afectó filas
    expect(requests.filter((r) => r.method === "DELETE")).toEqual([]);
    assertAllScoped(requests, A);
  });

  test("ids que no son uuid → no_encontrado sin consultar", async () => {
    expect(await deleteStrain("../x")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await uploadStrainImage(`${B}/x`, form(webp()))).toEqual({ ok: false, error: "no_encontrado" });
    expect(await removeStrainImage("a")).toEqual({ ok: false, error: "no_encontrado" });
    expect(requests).toEqual([]);
    expect(h.calls).toEqual([]);
  });
});

describe("catálogo: storage", () => {
  test("la foto va a <A>/<id>.webp con contentType webp y la URL es la de A", async () => {
    const r = await uploadStrainImage(S1, form(webp()));
    expect(r.ok).toBe(true);
    expect(h.calls).toEqual([{ op: "upload", bucket: "strain-images", path: `${S1}.webp`, type: "image/webp", upsert: true }]);
    expect(r.url).toContain(`/strain-images/${A}/${S1}.webp`);
    expect(r.url).not.toContain(B);
  });
  test("deleteStrain borra la foto de A después de verificar la fila", async () => {
    expect(await deleteStrain(S1)).toEqual({ ok: true });
    expect(h.calls).toEqual([{ op: "remove", bucket: "strain-images", path: `${A}/${S1}.webp` }]);
  });
  test("el rol se valida ANTES de tocar Storage o la base (subir, borrar, quitar foto)", async () => {
    h.deny = true;
    await expect(uploadStrainImage(S1, form(webp()))).rejects.toThrow("NEXT_REDIRECT");
    await expect(removeStrainImage(S1)).rejects.toThrow("NEXT_REDIRECT");
    await expect(deleteStrain(S1)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.dbIds).toEqual([]);
    expect(h.perms).toEqual(["catalogo", "catalogo", "eliminar"]);
  });
  test.each([
    ["svg", new File(["<svg onload=alert(1)/>"], "x.svg", { type: "image/svg+xml" })],
    ["html", new File(["<script>"], "x.html", { type: "text/html" })],
    ["png", new File([new Uint8Array(5)], "x.png", { type: "image/png" })],
    ["sin tipo", new File([new Uint8Array(5)], "x.webp")],
  ])("rechaza %s en el bucket público", async (_n, file) => {
    expect(await uploadStrainImage(S1, form(file))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(h.storageIds).toEqual([]);
  });
  test("rechaza vacío, ausente y mayor a 1,5 MB", async () => {
    expect(await uploadStrainImage(S1, form(null))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(await uploadStrainImage(S1, form(webp(0)))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(await uploadStrainImage(S1, form(webp(1_500_001)))).toEqual({ ok: false, error: "imagen_muy_grande" });
    expect(h.storageIds).toEqual([]);
  });
});

describe("planesDeGenetica", () => {
  test("devuelve los nombres de los planes que incluyen la genética, y [] sin plan", async () => {
    const plans = [
      { slug: "a", nombre: "Oro", gramos: 10, cuota: 5000, tono: "oro", beneficios: [], geneticas: [S1] },
      { slug: "b", nombre: "Plata", gramos: 10, cuota: 5000, tono: "plata", beneficios: [], geneticas: ["otra"] },
    ];
    const f = fakeRestTenantDb(A, (table) => (table === "business_settings" ? [{ value: plans }] : table === "strains" ? [{ id: S1, desde_plan: null }] : []));
    h.db = f.db;
    expect(await planesDeGenetica(S1)).toEqual(["Oro"]);
    expect(await planesDeGenetica("zzz")).toEqual([]);
    expect(await planesDeGenetica(null)).toEqual([]);
    expect(h.perms).toContain("catalogo");
  });
});
