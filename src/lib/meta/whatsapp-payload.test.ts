import { describe, it, expect } from "vitest";
import { buildWhatsAppPayload } from "./whatsapp-payload";
import { renderPlainText, optionIds } from "../bot/out-message";

/** Forma del payload que miran los tests (el builder devuelve `Record<string, unknown>`). */
type Payload = {
  to: string;
  type: string;
  text: { body: string };
  interactive: {
    type: string;
    action: {
      buttons?: unknown[];
      button?: string;
      sections: { rows: unknown[] }[];
      name?: string;
      parameters?: unknown;
    };
  };
};

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}`, title: `Fila ${i}` }));

describe("buildWhatsAppPayload", () => {
  it("botones", () => {
    const p = buildWhatsAppPayload("54911", {
      body: "Hola",
      buttons: [{ id: "a", title: "Uno" }, { id: "b", title: "Dos" }],
    }) as Payload;
    expect(p.to).toBe("54911");
    expect(p.interactive.type).toBe("button");
    expect(p.interactive.action.buttons).toEqual([
      { type: "reply", reply: { id: "a", title: "Uno" } },
      { type: "reply", reply: { id: "b", title: "Dos" } },
    ]);
  });
  it("lista 10 ok, 11 lanza", () => {
    const p = buildWhatsAppPayload("1", { body: "x", list: { cta: "Ver", rows: rows(10) } }) as Payload;
    expect(p.interactive.type).toBe("list");
    expect(p.interactive.action.button).toBe("Ver");
    expect(p.interactive.action.sections[0].rows).toHaveLength(10);
    expect(() => buildWhatsAppPayload("1", { body: "x", list: { cta: "Ver", rows: rows(11) } })).toThrow();
  });
  it("cta_url", () => {
    const p = buildWhatsAppPayload("1", { body: "x", link: { label: "Abrir", url: "https://a.b" } }) as Payload;
    expect(p.interactive.type).toBe("cta_url");
    expect(p.interactive.action).toEqual({
      name: "cta_url",
      parameters: { display_text: "Abrir", url: "https://a.b" },
    });
  });
  it("texto plano sin opciones", () => {
    const p = buildWhatsAppPayload("1", { body: "hola" }) as Payload;
    expect(p.type).toBe("text");
    expect(p.text.body).toBe("hola");
  });
  it("lanza por límites", () => {
    const t = (s: string) => ({ body: "x", buttons: [{ id: "a", title: s }] });
    expect(() => buildWhatsAppPayload("1", t("a".repeat(21)))).toThrow();
    expect(() => buildWhatsAppPayload("1", t("a".repeat(20)))).not.toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", buttons: [1, 2, 3, 4].map((i) => ({ id: `${i}`, title: "t" })) })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "a".repeat(4097) })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", list: { cta: "a".repeat(21), rows: rows(1) } })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", list: { cta: "v", rows: [{ id: "a", title: "a".repeat(25) }] } })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", list: { cta: "v", rows: [{ id: "a", title: "a", description: "d".repeat(73) }] } })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", link: { label: "a".repeat(21), url: "https://a.b" } })).toThrow();
  });
  it("lanza si se mezclan buttons/list/link", () => {
    expect(() => buildWhatsAppPayload("1", { body: "x", buttons: [{ id: "a", title: "a" }], link: { label: "l", url: "https://a.b" } })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "x", buttons: [{ id: "a", title: "a" }], list: { cta: "v", rows: rows(1) } })).toThrow();
  });
});

describe("límite de body", () => {
  it("texto 3000 ok, interactivo 1025 lanza", () => {
    expect(() => buildWhatsAppPayload("1", { body: "a".repeat(3000) })).not.toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "a".repeat(4097) })).toThrow();
    expect(() => buildWhatsAppPayload("1", { body: "a".repeat(1025), buttons: [{ id: "a", title: "t" }] })).toThrow();
  });
});

describe("renderPlainText / optionIds", () => {
  it("numera igual que la lista", () => {
    const m = { body: "Elegí", list: { cta: "Ver", rows: rows(2) } };
    expect(renderPlainText(m)).toBe("Elegí\n\n1. Fila 0\n2. Fila 1");
    expect(optionIds(m)).toEqual(["r0", "r1"]);
  });
  it("enlace", () => {
    expect(renderPlainText({ body: "b", link: { label: "Abrir", url: "https://a.b" } })).toBe("b\n\nAbrir: https://a.b");
  });
});
