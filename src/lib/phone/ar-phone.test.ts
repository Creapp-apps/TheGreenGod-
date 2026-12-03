import { describe, expect, test } from "vitest";
import { AR_MOBILE_PREFIX, buildArPhone, digitsOnly, isValidArPhone } from "./ar-phone";

describe("ar-phone", () => {
  test("digitsOnly quita todo lo que no es número", () => {
    expect(digitsOnly("11 a-5555")).toBe("115555");
  });
  test("buildArPhone arma +549 + área + número", () => {
    expect(AR_MOBILE_PREFIX).toBe("+549");
    expect(buildArPhone("11", "55550000")).toBe("+5491155550000");
    expect(buildArPhone(" 0351 ", "4 123456")).toBe("+5493514123456");
  });
  test("vacío si falta área o número", () => {
    expect(buildArPhone("", "")).toBe("");
    expect(buildArPhone("11", "")).toBe("");
  });
  test("válido: 10 dígitos entre área y número", () => {
    expect(isValidArPhone("+5491155550000")).toBe(true);
    expect(isValidArPhone("+5493514123456")).toBe(true);
  });
  test("inválido: corto, largo, sin prefijo o con letras", () => {
    expect(isValidArPhone("+549115555000")).toBe(false);
    expect(isValidArPhone("+54911555500001")).toBe(false);
    expect(isValidArPhone("1155550000")).toBe(false);
    expect(isValidArPhone("+549115555abcd")).toBe(false);
    expect(isValidArPhone("")).toBe(false);
  });
  test("el 0 inicial del área se descarta; el 15 queda como número inválido por largo", () => {
    expect(buildArPhone("011", "55550000")).toBe("+5491155550000");
    expect(isValidArPhone(buildArPhone("11", "1555550000"))).toBe(false);
  });
});
