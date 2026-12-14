import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { RESERVED_SLUGS, isValidSlug } from "./slugs";

describe("slugs", () => {
  test("isValidSlug", () => {
    expect(isValidSlug("the-green-god")).toBe(true);
    for (const s of ["a", "ab-", "-ab", "a--b", "Ab", "a_b", "a".repeat(41), "admin", "www", "plataforma", "_next"]) expect(isValidSlug(s)).toBe(false);
  });
  test("RESERVED_SLUGS incluye los de §8.4", () => {
    for (const s of ["admin", "api", "app", "www", "login", "plataforma", "_next", "static", "public", "assets", "auth", "webhooks", "cron", "status", "soporte", "miong", "recuperar", "invitacion", "consola", "acceso-denegado"])
      expect(RESERVED_SLUGS).toContain(s);
  });
  test("RESERVED_SLUGS cubre cada segmento de primer nivel de src/app (route groups incluidos)", () => {
    const segs = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) =>
        /^\(.+\)$/.test(e.name) ? segs(join(dir, e.name)) : /^\[.+\]$/.test(e.name) || e.name.startsWith(".") ? [] : [e.name]); // `.well-known` no puede ser un slug (el punto no es válido)
    const found = segs(join(process.cwd(), "src/app"));
    expect(found.length).toBeGreaterThan(5);
    for (const s of found) expect(RESERVED_SLUGS, s).toContain(s);
  });
  test("reserva slugs de infraestructura", () => {
    for (const s of ["mail", "smtp", "ftp", "ns1", "ns2", "cdn", "docs", "blog", "help", "support", "dev", "staging", "test", "billing", "status"])
      expect(isValidSlug(s)).toBe(false);
  });
});
