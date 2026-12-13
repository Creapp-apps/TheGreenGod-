import { describe, expect, test } from "vitest";
import { canAccept, canAuthorize } from "./connect-gate";

describe("connect-gate", () => {
  test("«Acepto» solo se habilita después de abrir las consideraciones", () => {
    expect(canAccept({ opened: false })).toBe(false);
    expect(canAccept({ opened: true })).toBe(true);
  });
  test("«Autorizar conexión» exige haber abierto, aceptado y no estar enviando", () => {
    expect(canAuthorize({ opened: true, accepted: true, busy: false })).toBe(true);
    expect(canAuthorize({ opened: false, accepted: true, busy: false })).toBe(false);
    expect(canAuthorize({ opened: true, accepted: false, busy: false })).toBe(false);
    expect(canAuthorize({ opened: true, accepted: true, busy: true })).toBe(false);
  });
});
