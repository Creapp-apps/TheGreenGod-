import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

type UploadCall = { tenantId: string; bucket: string; relPath: string; size: number; opts: unknown };
const st = vi.hoisted(() => ({ calls: [] as UploadCall[], tenants: [] as string[] }));

// Storage falso: graba cada subida y devuelve `<tenant>/<relPath>`, como getTenantStorage.
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (tenantId: string) => {
    st.tenants.push(tenantId);
    return {
      upload: async (bucket: string, relPath: string, body: ArrayBuffer, opts: unknown) => {
        st.calls.push({ tenantId, bucket, relPath, size: body.byteLength, opts });
        return `${tenantId}/${relPath}`;
      },
    };
  },
}));

const { uploadBrandAsset, sniffImageType, isBrandAssetPath, BRAND_ASSET_MAX_BYTES, BrandAssetError } = await import("./assets");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const bytes = (head: number[], size = 64): ArrayBuffer => {
  const b = new Uint8Array(size);
  b.set(head.slice(0, size));
  return b.buffer;
};
const IHDR = (w: number, h: number) => [
  ...PNG_SIG, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
  (w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, (h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, 8, 6, 0, 0, 0,
];
const png = (size = 64, w = 512, h = 512) => bytes(IHDR(w, h), Math.max(size, 33));
const jpeg = () => bytes([0xff, 0xd8, 0xff, 0xe0]);
const webp = () => bytes([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const ascii = (s: string) => [...Buffer.from(s)];

beforeEach(() => {
  st.calls.length = 0;
  st.tenants.length = 0;
});

describe("uploadBrandAsset — rechazos (sin llamar a Storage)", () => {
  test("rechaza image/svg+xml", async () => {
    const svg = bytes(ascii('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 80);
    await expect(uploadBrandAsset(A, "mark", { bytes: svg, type: "image/svg+xml" })).rejects.toMatchObject({ code: "tipo" });
    expect(st.calls).toEqual([]);
  });

  test("rechaza HTML disfrazado de PNG (los primeros bytes no son PNG, WebP ni JPEG)", async () => {
    const html = bytes(ascii("<!doctype html><script>alert(1)</script>"), 64);
    await expect(uploadBrandAsset(A, "mark", { bytes: html, type: "image/png" })).rejects.toBeInstanceOf(BrandAssetError);
    // SVG con tipo PNG: tampoco
    await expect(uploadBrandAsset(A, "mark", { bytes: bytes(ascii("<svg>")), type: "image/png" })).rejects.toMatchObject({ code: "tipo" });
    expect(st.calls).toEqual([]);
  });

  test("rechaza 512_001 bytes y un archivo vacío", async () => {
    await expect(uploadBrandAsset(A, "mark", { bytes: png(BRAND_ASSET_MAX_BYTES + 1), type: "image/png" })).rejects.toMatchObject({ code: "tamano" });
    await expect(uploadBrandAsset(A, "mark", { bytes: new ArrayBuffer(0), type: "image/png" })).rejects.toMatchObject({ code: "tamano" });
    expect(st.calls).toEqual([]);
  });

  test("rechaza tipo declarado distinto de la firma, tipos fuera de la lista y kind desconocido", async () => {
    await expect(uploadBrandAsset(A, "mark", { bytes: png(), type: "image/jpeg" })).rejects.toMatchObject({ code: "tipo" });
    await expect(uploadBrandAsset(A, "mark", { bytes: png(), type: "image/gif" })).rejects.toMatchObject({ code: "tipo" });
    await expect(uploadBrandAsset(A, "mark", { bytes: png(), type: "" })).rejects.toMatchObject({ code: "tipo" });
    await expect(uploadBrandAsset(A, "../x" as never, { bytes: png(), type: "image/png" })).rejects.toMatchObject({ code: "kind" });
    await expect(uploadBrandAsset(A, "mark", { bytes: "x" as unknown as ArrayBuffer, type: "image/png" })).rejects.toMatchObject({ code: "tipo" });
    expect(st.calls).toEqual([]);
  });
});

describe("uploadBrandAsset — dimensiones", () => {
  test("PNG 30000x30000 de 100 bytes (cabecera falsa): rechazo con mensaje es-AR y sin llamar a Storage", async () => {
    const p = uploadBrandAsset(A, "mark", { bytes: png(100, 30000, 30000), type: "image/png" });
    await expect(p).rejects.toMatchObject({ code: "dimensiones" });
    await expect(p).rejects.toThrow(/demasiado grande/);
    expect(st.calls).toEqual([]);
  });
  test("lado de 4097 o más de 4 M píxeles: rechazo; 512x512 y 2000x2000 pasan", async () => {
    await expect(uploadBrandAsset(A, "mark", { bytes: png(100, 4097, 10), type: "image/png" })).rejects.toMatchObject({ code: "dimensiones" });
    await expect(uploadBrandAsset(A, "mark", { bytes: png(100, 4096, 4096), type: "image/png" })).rejects.toMatchObject({ code: "dimensiones" });
    await expect(uploadBrandAsset(A, "mark", { bytes: png(100, 512, 512), type: "image/png" })).resolves.toMatch(/\.png$/);
    await expect(uploadBrandAsset(A, "mark", { bytes: png(100, 2000, 2000), type: "image/png" })).resolves.toMatch(/\.png$/);
  });
  test("PNG con IHDR truncado o sin chunk IHDR primero: rechazo", async () => {
    await expect(uploadBrandAsset(A, "mark", { bytes: bytes(PNG_SIG, 20), type: "image/png" })).rejects.toMatchObject({ code: "dimensiones" });
    await expect(uploadBrandAsset(A, "mark", { bytes: bytes(IHDR(10, 10).slice(0, 25), 25), type: "image/png" })).rejects.toMatchObject({ code: "dimensiones" });
  });
  test("JPEG con SOF gigante: rechazo", async () => {
    const j = bytes([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0x75, 0x30, 0x75, 0x30, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1], 32);
    await expect(uploadBrandAsset(A, "mark", { bytes: j, type: "image/jpeg" })).rejects.toMatchObject({ code: "dimensiones" });
  });
});

describe("uploadBrandAsset — subidas válidas", () => {
  test("acepta un PNG chico: ruta <tenantId>/brand/mark-<uuid>.png, en landing-media y con cacheControl 31536000", async () => {
    const path = await uploadBrandAsset(A, "mark", { bytes: png(), type: "image/png" });
    expect(path).toMatch(new RegExp(`^${A}/brand/mark-[0-9a-f-]{36}\\.png$`));
    expect(st.tenants).toEqual([A]);
    expect(st.calls).toHaveLength(1);
    expect(st.calls[0]).toMatchObject({ tenantId: A, bucket: "landing-media", size: 64 });
    expect(st.calls[0].relPath).toMatch(/^brand\/mark-[0-9a-f-]{36}\.png$/);
    expect(st.calls[0].opts).toEqual({ contentType: "image/png", upsert: false, cacheControl: "31536000" });
  });

  test("la extensión sale del tipo verificado; cada subida es un nombre nuevo", async () => {
    const j = await uploadBrandAsset(A, "og", { bytes: jpeg(), type: "image/jpeg" });
    const w = await uploadBrandAsset(A, "favicon", { bytes: webp(), type: "image/webp" });
    const w2 = await uploadBrandAsset(A, "favicon", { bytes: webp(), type: "image/webp" });
    expect(j).toMatch(new RegExp(`^${A}/brand/og-[0-9a-f-]{36}\\.jpg$`));
    expect(w).toMatch(new RegExp(`^${A}/brand/favicon-[0-9a-f-]{36}\\.webp$`));
    expect(w2).not.toBe(w);
  });

  test("exactamente 512_000 bytes se acepta", async () => {
    await expect(uploadBrandAsset(A, "wordmark", { bytes: png(BRAND_ASSET_MAX_BYTES), type: "image/png" })).resolves.toMatch(/\.png$/);
  });
});

describe("firma y rutas", () => {
  test("sniffImageType reconoce PNG, JPEG y WebP; nada más", () => {
    expect(sniffImageType(new Uint8Array(png()))).toBe("image/png");
    expect(sniffImageType(new Uint8Array(jpeg()))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array(webp()))).toBe("image/webp");
    expect(sniffImageType(new Uint8Array(bytes(ascii("GIF89a"))))).toBeNull();
    expect(sniffImageType(new Uint8Array(bytes(ascii("RIFF0000WAVE"))))).toBeNull();
    expect(sniffImageType(new Uint8Array([0x89, 0x50]))).toBeNull();
  });

  test("isBrandAssetPath: solo rutas de logo de la propia ONG y del kind pedido", () => {
    const ok = `${A}/brand/mark-12345678-1234-4234-8234-123456789abc.png`;
    expect(isBrandAssetPath(A, "mark", ok)).toBe(true);
    expect(isBrandAssetPath(B, "mark", ok)).toBe(false);
    expect(isBrandAssetPath(A, "og", ok)).toBe(false);
    for (const bad of [
      `${B}/brand/mark-12345678-1234-4234-8234-123456789abc.png`,
      `${A}/brand/../${B}/brand/mark-12345678-1234-4234-8234-123456789abc.png`,
      `${A}/brand/mark-12345678-1234-4234-8234-123456789abc.svg`,
      `${A}/mark-12345678-1234-4234-8234-123456789abc.png`,
      `https://evil.test/${A}/brand/mark-12345678-1234-4234-8234-123456789abc.png`,
      `${A}/brand/mark-x.png`,
    ]) {
      expect(isBrandAssetPath(A, "mark", bad), bad).toBe(false);
    }
  });
});
