import { beforeEach, describe, expect, test, vi } from "vitest";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));
// URL pública falsa: valida el prefijo de la ONG como getTenantStorage (una ruta ajena lanza).
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (tenantId: string) => ({
    publicUrl: (bucket: string, path: string) => {
      if (!path.startsWith(`${tenantId}/`)) throw new Error("ruta ajena");
      return `https://cdn.test/${bucket}/${path}`;
    },
  }),
}));
const alertSpy = vi.hoisted(() => vi.fn(async (_a: unknown) => {}));
vi.mock("@/lib/platform/alerts", () => ({ raiseTenantAlert: (a: unknown) => alertSpy(a) }));
const names = vi.hoisted(() => ({ calls: [] as string[], fail: false }));
vi.mock("@/lib/platform/tenants", () => ({
  getTenantNameById: async (id: string) => {
    names.calls.push(id);
    if (names.fail) throw new Error("denegada");
    return `Nombre de ${id.slice(0, 4)}`;
  },
}));

const { brandingFromRow, getBranding, getBrandingForTenant, getBrandingForDocument, saveBranding, COLOR_COLUMNS } = await import("./branding");
const { BASE_PALETTE, MIONG_BRAND } = await import("./defaults");
const { validatePalette } = await import("./palette");

type Row = Parameters<typeof brandingFromRow>[0];
const url = (p: string) => `https://cdn.test/${p}`;
const emptyRow = (): NonNullable<Row> => ({
  display_name: null,
  tagline: null,
  logo_mark_path: null,
  logo_wordmark_path: null,
  favicon_path: null,
  og_image_path: null,
  color_primary: null,
  color_primary_dark: null,
  color_tint: null,
  color_accent: null,
  color_night: null,
  color_on_night: null,
  color_on_night_dim: null,
  color_line: null,
  color_mist: null,
  color_ink: null,
  color_muted: null,
});
const TGG_ROW: NonNullable<Row> = {
  ...emptyRow(),
  display_name: "The Green God",
  color_primary: "#2c7554",
  color_primary_dark: "#174432",
  color_tint: "#dcebe2",
  color_accent: "#b8f24a",
  color_night: "#0f2a1e",
  color_on_night: "#eaf4ec",
  color_on_night_dim: "#9fc0ab",
  color_line: "#d3e1d8",
  color_mist: "#f1f6f3",
  color_ink: "#14261e",
  color_muted: "#46594f",
};

describe("brandingFromRow (pura)", () => {
  test("sin fila: nombre de la ONG, paleta base y sin logos", () => {
    const b = brandingFromRow(null, { id: TENANT_A, name: "ONG Nueva" }, url);
    expect(b).toEqual({
      tenantId: TENANT_A,
      displayName: "ONG Nueva",
      tagline: null,
      palette: BASE_PALETTE,
      logoMarkUrl: null,
      logoWordmarkUrl: null,
      faviconUrl: null,
      ogImageUrl: null,
    });
    expect(b.palette).not.toBe(BASE_PALETTE); // copia: nadie puede mutar la base
  });

  test("colores mezclados: los nulos o inválidos caen a BASE_PALETTE y el resto sale de la fila", () => {
    const b = brandingFromRow({ ...TGG_ROW, color_night: null, color_accent: "#zzzzzz" }, { id: TENANT_A, name: "X" }, url);
    expect(b.palette.night).toBe(BASE_PALETTE.night);
    expect(b.palette.accent).toBe(BASE_PALETTE.accent);
    expect(b.palette.primary).toBe("#2c7554");
    expect(b.palette.onNight).toBe("#eaf4ec");
    expect(b.palette.muted).toBe("#46594f");
    // CSS colado en un color nunca pasa
    expect(brandingFromRow({ ...emptyRow(), color_ink: "red;}</style>" }, { id: TENANT_A, name: "X" }, url).palette.ink).toBe(BASE_PALETTE.ink);
  });

  test("display_name nulo o vacío → nombre de la ONG; con valor → ese", () => {
    expect(brandingFromRow({ ...emptyRow(), display_name: null }, { id: TENANT_A, name: "ONG A" }, url).displayName).toBe("ONG A");
    expect(brandingFromRow({ ...emptyRow(), display_name: "   " }, { id: TENANT_A, name: "ONG A" }, url).displayName).toBe("ONG A");
    expect(brandingFromRow(TGG_ROW, { id: TENANT_A, name: "ONG A" }, url).displayName).toBe("The Green God");
  });

  test("logos: URL pública de cada ruta; si publicUrl lanza (ruta ajena), ese logo queda en null", () => {
    const row = { ...emptyRow(), logo_mark_path: `${TENANT_A}/brand/m.png`, og_image_path: `${TENANT_B}/brand/og.png` };
    const b = brandingFromRow(row, { id: TENANT_A, name: "A" }, (p) => {
      if (!p.startsWith(TENANT_A)) throw new Error("ajena");
      return url(p);
    });
    expect(b.logoMarkUrl).toBe(url(`${TENANT_A}/brand/m.png`));
    expect(b.ogImageUrl).toBeNull();
    expect(b.faviconUrl).toBeNull();
  });
});

describe("getBranding / getBrandingForTenant (por pedido, con getTenantDb de la ONG)", () => {
  let fake: ReturnType<typeof fakeRestTenantDb>;
  let rows: Record<string, unknown[]>;

  const useTenant = (tenantId: string) => {
    fake = fakeRestTenantDb(tenantId, () => rows[tenantId] ?? []);
    resetReqCtx(fake.db, tenantId);
  };

  beforeEach(() => {
    rows = {};
    names.calls.length = 0;
    useTenant(TENANT_A);
  });

  test("host de plataforma → marca MiONG, sin ir a la base", async () => {
    reqCtx.tenantId = PLATFORM_TENANT_ID;
    const b = await getBranding();
    expect(b.displayName).toBe("MiONG");
    expect(b.palette).toEqual(MIONG_BRAND.palette);
    expect(reqCtx.dbIds).toEqual([]);
    expect(fake.requests).toEqual([]);
  });

  test("ONG sin fila → nombre del Host firmado y paleta base; lee tenant_branding con select explícito (sin *)", async () => {
    const b = await getBranding();
    expect(b).toMatchObject({ tenantId: TENANT_A, displayName: "ONG A", palette: BASE_PALETTE, logoMarkUrl: null });
    expect(reqCtx.dbIds).toEqual([TENANT_A]);
    expect(fake.requests).toHaveLength(1);
    const u = new URL(fake.requests[0].url);
    expect(u.pathname).toMatch(/\/tenant_branding$/);
    expect(u.searchParams.get("tenant_id")).toBe(`eq.${TENANT_A}`);
    const select = u.searchParams.get("select") ?? "";
    expect(select).not.toContain("*");
    for (const col of Object.values(COLOR_COLUMNS)) expect(select.split(",")).toContain(col);
  });

  test("dos pedidos de ONG distintas no se mezclan (sin caché de módulo)", async () => {
    rows[TENANT_A] = [{ ...TGG_ROW, display_name: "Marca A", logo_mark_path: `${TENANT_A}/brand/mark-a.png` }];
    rows[TENANT_B] = [{ ...emptyRow(), display_name: "Marca B", color_primary: "#123456" }];
    const a = await getBranding();
    useTenant(TENANT_B);
    const b = await getBranding();
    expect(a.displayName).toBe("Marca A");
    expect(a.logoMarkUrl).toBe(`https://cdn.test/landing-media/${TENANT_A}/brand/mark-a.png`);
    expect(b.displayName).toBe("Marca B");
    expect(b.palette.primary).toBe("#123456");
    expect(b.logoMarkUrl).toBeNull();
    expect(reqCtx.dbIds).toEqual([TENANT_B]);
  });

  test("ONG inactiva o sin ONG firmada → se relanza (no se degrada a otra marca)", async () => {
    reqCtx.noTenant = true;
    await expect(getBranding()).rejects.toMatchObject({ name: "TenantResolutionError" });
  });

  test("getBrandingForTenant: usa getTenantDb(tenantId) y el nombre de tenants solo si falta display_name", async () => {
    const b = await getBrandingForTenant(TENANT_A);
    expect(b.displayName).toBe(`Nombre de ${TENANT_A.slice(0, 4)}`);
    expect(names.calls).toEqual([TENANT_A]);
    rows[TENANT_A] = [{ ...emptyRow(), display_name: "Propia" }];
    names.calls.length = 0;
    expect((await getBrandingForTenant(TENANT_A)).displayName).toBe("Propia");
    expect(names.calls).toEqual([]);
    expect((await getBrandingForTenant(PLATFORM_TENANT_ID)).displayName).toBe("MiONG");
  });
});

describe("loadBranding con la tabla de marca ausente (0045)", () => {
  const dbWith = (message: string, code?: string) =>
    ({ tenantId: TENANT_A, from: () => ({ select: () => ({ maybeSingle: async () => ({ data: null, error: { message, code } }) }) }) }) as never;

  test("levanta alerta cuando falta la tabla de branding y sigue con la marca base", async () => {
    resetReqCtx(dbWith("Could not find the table 'public.tenant_branding' in the schema cache", "PGRST205"), TENANT_A);
    alertSpy.mockClear();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const b = await getBranding();
      expect(b.palette).toEqual(BASE_PALETTE);
      expect(alertSpy).toHaveBeenCalledWith(expect.objectContaining({ kind: "branding_table_missing", tenantId: TENANT_A, severity: "critical" }));
    } finally {
      err.mockRestore();
    }
  });

  test("otro error de lectura no levanta esa alerta", async () => {
    resetReqCtx(dbWith("timeout", "57014"), TENANT_A);
    alertSpy.mockClear();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await getBranding();
      expect(alertSpy).not.toHaveBeenCalled();
    } finally {
      err.mockRestore();
    }
  });
});

describe("getBrandingForDocument", () => {
  test("si la lectura de marca falla: marca neutra MiONG (con el tenantId pedido), sin lanzar", async () => {
    names.fail = true;
    resetReqCtx(fakeRestTenantDb(TENANT_A, () => []).db, TENANT_A);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const b = await getBrandingForDocument(TENANT_A);
      expect(b.displayName).toBe("MiONG");
      expect(b.tenantId).toBe(TENANT_A);
      expect(b.logoMarkUrl).toBeNull();
      expect(JSON.stringify(err.mock.calls)).not.toContain(TENANT_A);
      // se loguea solo el tipo de error (nunca su mensaje)
      expect(err.mock.calls[0][1]).toEqual({ name: "Error" });
      expect(JSON.stringify(err.mock.calls)).not.toContain("denegada");
    } finally {
      names.fail = false;
      err.mockRestore();
    }
  });
});

describe("saveBranding (colores validados y corregidos, rutas solo de la ONG)", () => {
  let fake: ReturnType<typeof fakeRestTenantDb>;
  beforeEach(() => {
    fake = fakeRestTenantDb(TENANT_A, () => []);
    resetReqCtx(fake.db, TENANT_A);
  });
  const writes = () => fake.requests.filter((r) => r.method !== "GET");

  test("color inválido, clave desconocida, nombre largo o logo de otra ONG → invalido y sin escribir", async () => {
    for (const input of [
      { palette: { night: "#zz0000" } },
      { palette: { ink: "red;}</style>" } },
      { palette: { primary: "#abc" } },
      { palette: { evil: "#000000" } as never },
      { displayName: "x".repeat(81) },
      { tagline: "x".repeat(161) },
      { logos: { mark: `${TENANT_B}/brand/mark-12345678-1234-4234-8234-123456789abc.png` } },
      { logos: { mark: `${TENANT_A}/brand/../x.png` } },
      { logos: { mark: `${TENANT_A}/brand/og-12345678-1234-4234-8234-123456789abc.png` } },
    ]) {
      expect(await saveBranding(TENANT_A, input), JSON.stringify(input)).toEqual({ ok: false, error: "invalido" });
    }
    expect(writes()).toEqual([]);
  });

  test("display_name y tagline se guardan sin caracteres de control ni bidi", async () => {
    const r = await saveBranding(TENANT_A, { displayName: "ONG\u202E A\u200B\u0007", tagline: "\u2066Cuidamos\u2069 el\u0000 monte" });
    expect(r.ok).toBe(true);
    const body = writes()[0].body as Record<string, string>;
    expect(body.display_name).toBe("ONG A");
    expect(body.tagline).toBe("Cuidamos el monte");
    // solo caracteres invisibles → queda vacío (null)
    expect(await saveBranding(TENANT_A, { displayName: "\u202E\u200B" })).toMatchObject({ ok: true });
    expect((writes()[1].body as Record<string, unknown>).display_name).toBeNull();
  });

  test("paleta válida → upsert sobre tenant_branding (on_conflict=tenant_id) con la paleta corregida por fixPalette", async () => {
    // onNight casi igual a night: fixPalette lo corrige antes de guardar
    const r = await saveBranding(TENANT_A, { displayName: " ONG A ", palette: { night: "#102030", onNight: "#112131", primary: "#ABCDEF" } });
    expect(r.ok).toBe(true);
    const palette = (r as { palette: Record<string, string> }).palette;
    expect(validatePalette(palette as never)).toEqual([]);
    const w = writes();
    expect(w).toHaveLength(1);
    expect(w[0].method).toBe("POST");
    const u = new URL(w[0].url);
    expect(u.pathname).toMatch(/\/tenant_branding$/);
    expect(u.searchParams.get("on_conflict")).toBe("tenant_id");
    const body = w[0].body as Record<string, string>;
    expect(body.tenant_id).toBe(TENANT_A); // lo pone getTenantDb, no quien llama
    expect(body.display_name).toBe("ONG A");
    for (const [k, col] of Object.entries(COLOR_COLUMNS)) {
      expect(body[col]).toMatch(/^#[0-9a-f]{6}$/);
      expect(body[col]).toBe(palette[k]);
    }
    expect(body.color_night).toBe("#102030");
    expect(body.color_on_night).not.toBe("#112131");
  });

  test("logo propio generado por uploadBrandAsset → se guarda; null lo quita", async () => {
    const path = `${TENANT_A}/brand/mark-12345678-1234-4234-8234-123456789abc.png`;
    expect(await saveBranding(TENANT_A, { logos: { mark: path, og: null } })).toEqual({ ok: true, palette: null });
    expect(writes()[0].body).toMatchObject({ tenant_id: TENANT_A, logo_mark_path: path, og_image_path: null });
  });
});
