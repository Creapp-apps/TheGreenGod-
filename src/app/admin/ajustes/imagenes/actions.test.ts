import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, instrumentedTenantDb, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const SB = "https://sb.test";

const h = vi.hoisted(() => ({
  deny: false,
  dbIds: [] as string[],
  storageIds: [] as string[],
  uploads: [] as { bucket: string; rel: string; type?: string }[],
  listed: [] as { name: string }[],
  listPrefixes: [] as string[],
  db: null as unknown as TenantDb,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => {
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    storage: {
      from: () => ({
        list: async (prefix: string) => (h.listPrefixes.push(prefix), { data: h.listed, error: null }),
      }),
    },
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
      upload: async (bucket: string, rel: string, _body: unknown, opts?: { contentType?: string }) => {
        h.uploads.push({ bucket, rel, type: opts?.contentType });
        return `${id}/${rel}`;
      },
      publicUrl: (bucket: string, full: string) => `https://sb.test/storage/v1/object/public/${bucket}/${full}`,
    };
  },
}));

import { listLandingImages, resetLandingSlot, saveLandingSlot, uploadLandingImage } from "./actions";

let requests: RecordedRequest[];
beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = SB;
  const i = instrumentedTenantDb(A);
  h.db = i.db;
  requests = i.requests;
  h.dbIds = [];
  h.storageIds = [];
  h.uploads = [];
  h.listed = [];
  h.listPrefixes = [];
  h.deny = false;
});

const form = (file: Blob | null) => {
  const f = new FormData();
  if (file) f.set("image", file, "x.webp");
  return f;
};
const webp = (size = 10) => new File([new Uint8Array(size)], "x.webp", { type: "image/webp" });
const slot = (src: string) => ({ src, overlay: 0.4, blur: 0, zoom: 1, fx: 50, fy: 50 });

describe("uploadLandingImage", () => {
  test("sube a <A>/… con contentType webp y devuelve la URL pública de A", async () => {
    const r = await uploadLandingImage(form(webp()));
    expect(r.ok).toBe(true);
    expect(h.storageIds).toEqual([A]);
    expect(h.uploads).toHaveLength(1);
    expect(h.uploads[0]).toMatchObject({ bucket: "landing-media", type: "image/webp" });
    expect(h.uploads[0].rel).toMatch(/^\d+-[0-9a-f]{8}\.webp$/);
    expect(r.url).toContain(`/landing-media/${A}/`);
    expect(r.url).not.toContain(B);
  });
  test("sin permiso: el rol se valida ANTES de tocar Storage", async () => {
    h.deny = true;
    await expect(uploadLandingImage(form(webp()))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.uploads).toEqual([]);
  });
  test.each([
    ["svg", new File(["<svg onload=alert(1)/>"], "x.svg", { type: "image/svg+xml" })],
    ["html", new File(["<script>"], "x.html", { type: "text/html" })],
    ["png", new File([new Uint8Array(5)], "x.png", { type: "image/png" })],
  ])("rechaza %s en el bucket público", async (_n, file) => {
    expect(await uploadLandingImage(form(file))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(h.storageIds).toEqual([]);
  });
  test("rechaza vacío, ausente y mayor a 1 MB", async () => {
    expect(await uploadLandingImage(form(null))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(await uploadLandingImage(form(webp(0)))).toEqual({ ok: false, error: "imagen_invalida" });
    expect(await uploadLandingImage(form(webp(1_000_001)))).toEqual({ ok: false, error: "imagen_muy_grande" });
    expect(h.storageIds).toEqual([]);
  });
});

describe("saveLandingSlot / resetLandingSlot", () => {
  test("guarda con tenant_id A y solo acepta fotos de la carpeta de A", async () => {
    const ok = await saveLandingSlot("hero", slot(`${SB}/storage/v1/object/public/landing-media/${A}/a.webp`));
    expect(ok).toEqual({ ok: true });
    const post = requests.filter((r) => r.method === "POST");
    expect(post[0].body).toMatchObject({ tenant_id: A, key: "landing_media" });
    assertAllScoped(requests, A);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
  });
  test("una foto de la carpeta de B no se acepta y no se escribe nada", async () => {
    const r = await saveLandingSlot("hero", slot(`${SB}/storage/v1/object/public/landing-media/${B}/b.webp`));
    expect(r).toEqual({ ok: false, error: "imagen_no_permitida" });
    expect(requests).toEqual([]);
  });
  test("reset escribe solo en A; sin permiso no toca la base", async () => {
    expect(await resetLandingSlot("hero")).toEqual({ ok: true });
    assertAllScoped(requests, A);
    h.deny = true;
    h.dbIds = [];
    await expect(resetLandingSlot("hero")).rejects.toThrow("NEXT_REDIRECT");
    expect(h.dbIds).toEqual([]);
  });
});

describe("listLandingImages", () => {
  test("lista solo la carpeta de A y arma URLs de A; ignora nombres raros", async () => {
    h.listed = [{ name: "1-a.webp" }, { name: "../x.webp" }, { name: "doc.svg" }];
    const out = await listLandingImages();
    expect(h.listPrefixes).toEqual([A]);
    const uploaded = out.filter((i) => i.label === "Subida por el equipo");
    expect(uploaded.map((i) => i.src)).toEqual([`${SB}/storage/v1/object/public/landing-media/${A}/1-a.webp`]);
  });
});
