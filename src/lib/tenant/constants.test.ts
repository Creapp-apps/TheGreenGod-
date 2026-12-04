import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { assertTenantPath, DEFAULT_TENANT_ID, DEFAULT_TENANT_SLUG, isTenantPath, PLATFORM_TENANT_ID, tenantPath } from "./constants";

const TGG = "00000000-0000-4000-8000-000000000001";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("constantes de tenant", () => {
  test("The Green God es la ONG n.º 1", () => {
    expect(DEFAULT_TENANT_ID).toBe(TGG);
    expect(DEFAULT_TENANT_SLUG).toBe("the-green-god");
  });

  test("PLATFORM_TENANT_ID es el uuid del tenant técnico `_platform` de la migración 0035", () => {
    const sql = readFileSync(new URL("../../../supabase/migrations/0035_identity.sql", import.meta.url), "utf8");
    const m = sql.match(/values \('([0-9a-f-]{36})', '_platform'/);
    expect(m?.[1]).toBe("00000000-0000-4000-8000-0000000000ff");
    expect(PLATFORM_TENANT_ID).toBe(m?.[1]);
  });
});

describe("tenantPath", () => {
  test("antepone la ONG con una sola barra", () => {
    expect(tenantPath(TGG, "a/b.png")).toBe(`${TGG}/a/b.png`);
    expect(tenantPath(B, "x.webp")).toBe(`${B}/x.webp`);
  });

  test("no duplica el prefijo de la misma ONG", () => {
    expect(tenantPath(TGG, `${TGG}/a/b.png`)).toBe(`${TGG}/a/b.png`);
  });

  test.each([
    ["vacía", ""],
    ["barra inicial", "/a.png"],
    ["segmento vacío", "a//b.png"],
    ["barra final", "a/"],
    ["..", "../b/x.png"],
    [".. en el medio", "a/../b.png"],
    [".", "./a.png"],
    ["barra invertida", "a\\b.png"],
    ["%2e%2e codificado", "%2e%2e/x.png"],
    ["% en el nombre", "a%2fb.png"],
    ["espacio", "a b.png"],
  ])("rechaza ruta inválida: %s", (_n, path) => {
    expect(() => tenantPath(TGG, path)).toThrow();
  });

  test.each([["vacío", ""], ["no uuid", "the-green-god"], ["con barra", `${TGG}/`], ["mayúsculas raras", "zzzzzzzz-0000-4000-8000-000000000001"]])(
    "rechaza tenant inválido: %s",
    (_n, tenant) => {
      expect(() => tenantPath(tenant, "a.png")).toThrow();
    },
  );
});

describe("isTenantPath / assertTenantPath (rutas guardadas antes de firmar o borrar con service_role)", () => {
  test("acepta una ruta dentro de la carpeta de la ONG", () => {
    expect(isTenantPath(TGG, `${TGG}/estatuto/a.pdf`)).toBe(true);
    expect(assertTenantPath(TGG, `${TGG}/2026-11/c.pdf`)).toBe(`${TGG}/2026-11/c.pdf`);
  });

  test.each([
    ["de otra ONG", `${B}/estatuto/a.pdf`],
    ["sin prefijo", "estatuto/a.pdf"],
    ["solo la carpeta", TGG],
    ["solo la carpeta con barra", `${TGG}/`],
    ["con ..", `${TGG}/../${B}/a.pdf`],
    ["con %2e%2e", `${TGG}/%2e%2e/${B}/a.pdf`],
    ["vacía", ""],
  ])("rechaza: %s", (_n, path) => {
    expect(isTenantPath(TGG, path)).toBe(false);
    expect(() => assertTenantPath(TGG, path)).toThrow();
  });

  test("rechaza si el tenant no es un uuid", () => {
    expect(isTenantPath("the-green-god", "the-green-god/a.pdf")).toBe(false);
  });
});
