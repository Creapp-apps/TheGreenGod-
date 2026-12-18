import { describe, expect, test } from "vitest";
import { SA_AT_KEY, SA_KEY, enlaceVencido, firmaAltaAtWeb, solicitudFromDraft, volverADocumentos } from "./solicitud-borrador";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const AT = "2026-12-18T15:00:00.000Z";

describe("solicitudFromDraft", () => {
  test("con firma PNG y fecha válidas devuelve ambas", () => {
    expect(solicitudFromDraft({ [SA_KEY]: PNG, [SA_AT_KEY]: AT })).toEqual({ firma: PNG, firmadaAt: new Date(AT) });
  });
  test("sin firma, o con firma que no es un PNG, es null", () => {
    expect(solicitudFromDraft({ [SA_AT_KEY]: AT })).toBeNull();
    expect(solicitudFromDraft({ [SA_KEY]: "basura", [SA_AT_KEY]: AT })).toBeNull();
    expect(solicitudFromDraft({ [SA_KEY]: "", [SA_AT_KEY]: AT })).toBeNull();
  });
  test("con fecha inválida o ausente es null", () => {
    expect(solicitudFromDraft({ [SA_KEY]: PNG, [SA_AT_KEY]: "ayer" })).toBeNull();
    expect(solicitudFromDraft({ [SA_KEY]: PNG })).toBeNull();
  });
});

describe("volverADocumentos", () => {
  test("solo cuando el servidor dice que falta la solicitud: la persona vuelve al paso Documentos en vez de quedar sin salida", () => {
    expect(volverADocumentos("solicitud_pendiente")).toBe(true);
    expect(volverADocumentos("datos_invalidos")).toBe(false);
    expect(volverADocumentos("error")).toBe(false);
    expect(volverADocumentos(undefined)).toBe(false);
  });
});

describe("enlaceVencido", () => {
  test("sin código de error es un enlace inválido o vencido; con código es otro problema", () => {
    expect(enlaceVencido({ ok: false })).toBe(true);
    expect(enlaceVencido({ ok: false, error: "datos_invalidos" })).toBe(false);
    expect(enlaceVencido({ ok: true })).toBe(false);
  });
});

describe("firmaAltaAtWeb (momento de firma que informa el navegador)", () => {
  const now = new Date("2026-12-18T15:00:00Z");
  test("acepta un momento reciente (hasta 48 h atrás, hasta 5 min a futuro)", () => {
    expect(firmaAltaAtWeb("2026-12-17T20:00:00.000Z", now)).toEqual(new Date("2026-12-17T20:00:00.000Z"));
    expect(firmaAltaAtWeb("2026-12-18T15:03:00.000Z", now)).toEqual(new Date("2026-12-18T15:03:00.000Z"));
  });
  test("si falta, es ilegible, muy viejo o del futuro lejano, usa la hora del servidor", () => {
    for (const raw of [undefined, null, "ayer", "2020-01-01T00:00:00Z", "2026-12-16T14:00:00Z", "2027-01-01T00:00:00Z"]) expect(firmaAltaAtWeb(raw, now)).toEqual(now);
  });
});
