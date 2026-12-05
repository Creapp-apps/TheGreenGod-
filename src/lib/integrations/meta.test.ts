import { describe, expect, test, vi } from "vitest";
import { matchesIdentifiers } from "./meta";

vi.mock("server-only", () => ({}));

const wa = (...phones: (string | undefined)[]) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "waba", changes: phones.map((p) => ({ field: "messages", value: { metadata: p === undefined ? undefined : { phone_number_id: p }, messages: [] } })) }],
});
const ig = (...ids: string[]) => ({ object: "instagram", entry: ids.map((id) => ({ id, messaging: [] })) });
const IDS = { phone_number_id: "1111", ig_user_id: "2222", page_id: "3333" };

describe("matchesIdentifiers", () => {
  test("phone_number_id configurado -> true", () => {
    expect(matchesIdentifiers(wa("1111"), IDS)).toBe(true);
    expect(matchesIdentifiers(wa("1111", "1111"), IDS)).toBe(true);
  });

  test("phone_number_id desconocido -> false", () => {
    expect(matchesIdentifiers(wa("9999"), IDS)).toBe(false);
  });

  test("payload mezclado (un número propio y uno ajeno) -> false", () => {
    expect(matchesIdentifiers(wa("1111", "9999"), IDS)).toBe(false);
  });

  test("WhatsApp sin metadata o sin cambios de mensajes -> false", () => {
    expect(matchesIdentifiers(wa(undefined), IDS)).toBe(false);
    expect(matchesIdentifiers({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "account_update", value: {} }] }] }, IDS)).toBe(false);
  });

  test("Instagram: entry.id igual a ig_user_id o page_id -> true; otro -> false", () => {
    expect(matchesIdentifiers(ig("2222"), IDS)).toBe(true);
    expect(matchesIdentifiers(ig("3333"), IDS)).toBe(true);
    expect(matchesIdentifiers(ig("2222", "7777"), IDS)).toBe(false);
    expect(matchesIdentifiers(ig("7777"), IDS)).toBe(false);
  });

  test("payload con dos entry, uno ajeno -> false", () => {
    expect(matchesIdentifiers({ object: "page", entry: [{ id: "3333" }, { id: "8888" }] }, IDS)).toBe(false);
    expect(matchesIdentifiers({ object: "page", entry: [{ id: "3333" }, { id: "2222" }] }, IDS)).toBe(true);
  });

  test("sin identificadores configurados (o vacíos) -> false", () => {
    expect(matchesIdentifiers(wa("1111"), {})).toBe(false);
    expect(matchesIdentifiers(wa(""), { phone_number_id: "" })).toBe(false);
    expect(matchesIdentifiers(ig(""), { ig_user_id: "", page_id: "" })).toBe(false);
    expect(matchesIdentifiers(ig("2222"), { phone_number_id: "1111" })).toBe(false);
  });

  test("sin phone_number_id configurado -> false aunque haya ig_user_id", () => {
    expect(matchesIdentifiers(wa("2222"), { ig_user_id: "2222" })).toBe(false);
  });

  test("la ONG no sale del payload: un tenant_id adentro no cambia el resultado", () => {
    expect(matchesIdentifiers({ ...wa("9999"), tenant_id: "x" }, IDS)).toBe(false);
    expect(matchesIdentifiers({ ...wa("1111"), tenant_id: "x" }, IDS)).toBe(true);
  });

  test("objetos desconocidos, payloads vacíos o con otra forma -> false", () => {
    for (const p of [null, undefined, 1, "x", {}, { object: "instagram" }, { object: "instagram", entry: [] }, { object: "instagram", entry: [null] }, { object: "otro", entry: [{ id: "2222" }] }]) {
      expect(matchesIdentifiers(p, IDS)).toBe(false);
    }
  });
});
