import { describe, expect, test } from "vitest";
import { SA_AT_KEY, SA_KEY, solicitudFromDraft, volverADocumentos } from "./solicitud-borrador";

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
