import { beforeEach, describe, expect, test, vi } from "vitest";
import sharp from "sharp";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { derivePalette, validatePalette } from "@/lib/brand/palette";
import { BRAND_NAME_MAX, BRAND_TAGLINE_MAX } from "@/lib/brand/limits";

const h = vi.hoisted(() => ({
  deny: false,
  storageIds: [] as string[],
  uploads: [] as { rel: string; type?: string }[],
  removed: [] as string[][],
  logos: {} as Record<string, string | null>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111", asked: p };
  }),
}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));
vi.mock("@/lib/platform/tenants", () => ({ getTenantNameById: async () => "ONG A" }));
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (id: string) => {
    h.storageIds.push(id);
    return {
      upload: async (_bucket: string, rel: string, _body: unknown, opts?: { contentType?: string }) => {
        h.uploads.push({ rel, type: opts?.contentType });
        return `${id}/${rel}`;
      },
      remove: async (_bucket: string, paths: string[]) => void h.removed.push(paths),
      publicUrl: (bucket: string, full: string) => `https://sb.test/storage/v1/object/public/${bucket}/${full}`,
    };
  },
}));

import { removeBrandLogo, saveBranding, uploadBrandLogo } from "./actions";
import { requirePermission } from "@/lib/auth/roles";

const PALETTE = derivePalette("#336699");
const OK = { displayName: "Mi ONG", tagline: "Cuidamos", palette: PALETTE };
const OLD_MARK = `${TENANT_A}/brand/mark-12345678-1234-4234-8234-123456789abc.png`;

let fake: ReturnType<typeof fakeRestTenantDb>;
const writes = () => fake.requests.filter((r) => r.method !== "GET");

beforeEach(() => {
  h.deny = false;
  h.storageIds = [];
  h.uploads = [];
  h.removed = [];
  h.logos = { logo_mark_path: OLD_MARK };
  fake = fakeRestTenantDb(TENANT_A, (table, method) => (table === "tenant_branding" && method === "GET" ? [h.logos] : []));
  resetReqCtx(fake.db, TENANT_A);
  vi.mocked(requirePermission).mockClear();
});

// PNG real de 64x64 (la subida ahora decodifica el archivo con sharp); los tamaños raros usan cabeceras falsas que se rechazan antes.
const REAL_PNG = new Uint8Array(await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 40, g: 120, b: 80 } } }).png().toBuffer());
const png = (type = "image/png", w = 64, hgt = 64, size = 128) => {
  if (w === 64 && hgt === 64 && size === 128) return new File([REAL_PNG], "logo.png", { type });
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, hgt);
  return new File([b], "logo.png", { type });
};
const form = (file: File | null, extra: Record<string, string> = {}) => {
  const f = new FormData();
  if (file) f.set("file", file);
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  return f;
};

describe("saveBranding", () => {
  test("pide el permiso `marca` antes que nada; sin permiso no hay lectura ni escritura", async () => {
    h.deny = true;
    await expect(saveBranding(OK)).rejects.toThrow("NEXT_REDIRECT");
    expect(requirePermission).toHaveBeenCalledWith("marca");
    expect(fake.requests).toEqual([]);
    expect(reqCtx.dbIds).toEqual([]);
  });

  test("un color que no es #rrggbb → invalido y sin escribir", async () => {
    for (const bad of ["#zz0000", "red;}</style>", "#abc", "#ABCDEFG"]) {
      expect(await saveBranding({ ...OK, palette: { ...PALETTE, night: bad } }), bad).toEqual({ ok: false, error: "invalido" });
    }
    expect(await saveBranding({ ...OK, palette: { ...PALETTE, night: undefined } as never })).toEqual({ ok: false, error: "invalido" });
    expect(await saveBranding({ ...OK, palette: null } as never)).toEqual({ ok: false, error: "invalido" });
    expect(writes()).toEqual([]);
  });

  test("onNight casi igual a night → contraste, con los pares malos y una sugerencia que pasa validatePalette; sin escribir", async () => {
    const r = await saveBranding({ ...OK, palette: { ...PALETTE, night: "#102030", onNight: "#112131" } });
    expect(r).toMatchObject({ ok: false, error: "contraste" });
    const { issues, suggestion } = r as { issues: { pair: string }[]; suggestion: typeof PALETTE };
    expect(issues.map((i) => i.pair)).toContain("onNight/night");
    expect(validatePalette(suggestion)).toEqual([]);
    expect(suggestion.night).toBe("#102030"); // se corrige el primer plano, no el fondo
    expect(writes()).toEqual([]);
  });

  test("paleta válida → upsert sobre tenant_branding de A; tenant_id y logos del input se ignoran", async () => {
    const spoof = { ...OK, tenant_id: TENANT_B, tenantId: TENANT_B, logos: { mark: `${TENANT_B}/brand/mark-12345678-1234-4234-8234-123456789abc.png` } };
    expect(await saveBranding(spoof as never)).toEqual({ ok: true });
    expect(reqCtx.dbIds.every((id) => id === TENANT_A)).toBe(true);
    const w = writes();
    expect(w).toHaveLength(1);
    expect(w[0].method).toBe("POST");
    expect(new URL(w[0].url).pathname).toMatch(/\/tenant_branding$/);
    const body = w[0].body as Record<string, unknown>;
    expect(body).toMatchObject({ tenant_id: TENANT_A, display_name: "Mi ONG", tagline: "Cuidamos", color_primary: PALETTE.primary });
    expect(JSON.stringify(w)).not.toContain(TENANT_B);
    expect(Object.keys(body).some((k) => k.includes("logo"))).toBe(false);
  });

  test("límites compartidos (los mismos que muestra la UI y valida la capa de datos): el tope entra, uno más → invalido", async () => {
    expect(await saveBranding({ ...OK, displayName: "x".repeat(BRAND_NAME_MAX), tagline: "y".repeat(BRAND_TAGLINE_MAX) })).toEqual({ ok: true });
    fake.requests.length = 0;
    for (const bad of [{ displayName: "x".repeat(BRAND_NAME_MAX + 1) }, { tagline: "x".repeat(BRAND_TAGLINE_MAX + 1) }, { displayName: "   " }, { displayName: "‮​" }]) {
      expect(await saveBranding({ ...OK, ...bad }), JSON.stringify(bad)).toEqual({ ok: false, error: "invalido" });
    }
    expect(writes()).toEqual([]);
  });

  test("nombre y lema se sanean (control, bidi, espacios) y un lema vacío queda en null", async () => {
    expect(await saveBranding({ ...OK, displayName: "Mi‮  ONG\n", tagline: " ​ " })).toEqual({ ok: true });
    expect(writes()[0].body).toMatchObject({ display_name: "Mi ONG", tagline: null });
  });
});

describe("uploadBrandLogo", () => {
  test("sin permiso: no se lee ni se sube nada", async () => {
    h.deny = true;
    await expect(uploadBrandLogo("mark", form(png()))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.uploads).toEqual([]);
    expect(fake.requests).toEqual([]);
  });

  test("sube a la carpeta de A, guarda la ruta nueva y recién después borra la anterior; ignora tenant_id del form", async () => {
    const r = await uploadBrandLogo("mark", form(png(), { tenant_id: TENANT_B, tenantId: TENANT_B }));
    expect(r.ok).toBe(true);
    expect(h.uploads).toHaveLength(1);
    expect(h.uploads[0].rel).toMatch(/^brand\/mark-[0-9a-f-]{36}\.png$/);
    expect(new Set(h.storageIds)).toEqual(new Set([TENANT_A]));
    const w = writes();
    expect(w).toHaveLength(1);
    expect((w[0].body as { logo_mark_path: string }).logo_mark_path).toMatch(new RegExp(`^${TENANT_A}/brand/mark-`));
    expect(h.removed).toEqual([[OLD_MARK]]);
    expect(r.ok && r.url).toContain(`/landing-media/${TENANT_A}/brand/mark-`);
  });

  test("errores de archivo con mensaje es-AR: tipo, tamaño (sin leer bytes), dimensiones, vacío y kind inválido", async () => {
    const svg = new File(["<svg/>"], "x.svg", { type: "image/svg+xml" });
    expect(await uploadBrandLogo("mark", form(svg))).toMatchObject({ ok: false, error: "archivo", message: expect.stringContaining("PNG, JPG o WebP") });
    const big = png("image/png", 64, 64, 600_000);
    const spy = vi.spyOn(big, "arrayBuffer");
    expect(await uploadBrandLogo("mark", form(big))).toMatchObject({ ok: false, message: expect.stringContaining("500 KB") });
    expect(spy).not.toHaveBeenCalled();
    expect(await uploadBrandLogo("mark", form(png("image/png", 30000, 30000)))).toMatchObject({ ok: false, message: expect.stringContaining("4096") });
    expect(await uploadBrandLogo("mark", form(png("image/jpeg")))).toMatchObject({ ok: false, error: "archivo" }); // tipo declarado ≠ firma
    expect(await uploadBrandLogo("mark", form(null))).toMatchObject({ ok: false, message: expect.stringContaining("Elegí") });
    expect(await uploadBrandLogo("hack" as never, form(png()))).toMatchObject({ ok: false, error: "archivo" });
    expect(h.uploads).toEqual([]);
    expect(writes()).toEqual([]);
    expect(h.removed).toEqual([]);
  });

  test("si no se puede guardar la ruta, se borra el archivo recién subido y el anterior queda", async () => {
    const { filterTenantDbOverFetch } = await import("@/lib/tenant/db");
    const json = { "Content-Type": "application/json" };
    const failing = filterTenantDbOverFetch(TENANT_A, async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname.endsWith("/rpc/tenant_is_active")) return new Response("true", { status: 200, headers: json });
      if ((init?.method ?? "GET").toUpperCase() === "POST") return new Response(JSON.stringify({ message: "boom" }), { status: 500, headers: json });
      return new Response(JSON.stringify([h.logos]), { status: 200, headers: json });
    });
    resetReqCtx(failing, TENANT_A);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await uploadBrandLogo("mark", form(png()));
    expect(r.ok).toBe(false);
    expect(h.removed).toHaveLength(1);
    expect(h.removed[0][0]).toMatch(/\/brand\/mark-[0-9a-f-]{36}\.png$/);
    expect(h.removed[0][0]).not.toBe(OLD_MARK);
  });
});

describe("removeBrandLogo", () => {
  test("sin permiso: nada", async () => {
    h.deny = true;
    await expect(removeBrandLogo("mark")).rejects.toThrow("NEXT_REDIRECT");
    expect(fake.requests).toEqual([]);
    expect(h.removed).toEqual([]);
  });

  test("pone el logo en null para A y borra el archivo anterior", async () => {
    expect(await removeBrandLogo("mark")).toEqual({ ok: true });
    expect(writes()[0].body).toMatchObject({ tenant_id: TENANT_A, logo_mark_path: null });
    expect(h.removed).toEqual([[OLD_MARK]]);
  });

  test("una ruta guardada que no es de A (fila corrupta) nunca se borra", async () => {
    h.logos = { logo_mark_path: `${TENANT_B}/brand/mark-12345678-1234-4234-8234-123456789abc.png` };
    expect(await removeBrandLogo("mark")).toEqual({ ok: true });
    expect(h.removed).toEqual([]);
  });
});
