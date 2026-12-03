import { describe, expect, test } from "vitest";
import { DEFAULT_TENANT_ID, DEFAULT_TENANT_SLUG, tenantPath } from "./constants";

const TGG = "00000000-0000-4000-8000-000000000001";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("constantes de tenant", () => {
  test("The Green God es la ONG n.º 1", () => {
    expect(DEFAULT_TENANT_ID).toBe(TGG);
    expect(DEFAULT_TENANT_SLUG).toBe("the-green-god");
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
