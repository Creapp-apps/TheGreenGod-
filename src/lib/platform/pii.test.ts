import { describe, expect, test } from "vitest";
import { findPiiInText } from "./pii";

describe("findPiiInText", () => {
  test.each(["escribió ana@example.com", "llamar al +54 9 11 5555-1234", "tel 1155551234", "DNI 30123456", "dni 30.123.456", "token eyJhbGciOiJIUzI1NiJ9", "sk_abcdef123456", "bearer abc", "ana @ example.com", "ana@ example.com", "ｔｅｌ ２２２２３３３３４４", "ana＠example.com", "11/5555/1234", "11_5555_1234", "11 5555 1234"])(
    "detecta: %s",
    (t) => expect(findPiiInText(t)).toBe(true),
  );
  test.each(["pedido de la ONG por ticket 123", "falta de pago", "ayuda con la integración", "ticket 4567", "2026-12-05", "pedido del 05/12/2026", "cobro de $1.500.000", "$ 25.000,50 por ticket 9", "grant 11111111-1111-4111-8111-111111111111"])(
    "acepta: %s",
    (t) => expect(findPiiInText(t)).toBe(false),
  );
});
