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
});
