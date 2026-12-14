import { describe, expect, test } from "vitest";
import { isRealMember, MEMBER_STATUSES_VISIBLE } from "./types";

describe("estado en_legajo", () => {
  test("en_legajo no es socio real", () => expect(isRealMember("en_legajo")).toBe(false));
  test.each(["activo", "inactivo", "en_alta"] as const)("%s es socio real", (s) => expect(isRealMember(s)).toBe(true));
  test("la lista visible no incluye en_legajo", () => expect(MEMBER_STATUSES_VISIBLE).not.toContain("en_legajo"));
});
