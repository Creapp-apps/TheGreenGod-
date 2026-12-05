import { describe, expect, test } from "vitest";
import { readBodyCapped } from "./body";

const req = (body: string | ReadableStream, headers: Record<string, string> = {}) =>
  new Request("http://x/", { method: "POST", body, headers, ...(typeof body === "string" ? {} : { duplex: "half" }) } as RequestInit);

describe("readBodyCapped", () => {
  test("lee un cuerpo dentro del tope (UTF-8 intacto), también vacío", async () => {
    expect(await readBodyCapped(req("ñandú ✓"), 100)).toEqual({ ok: true, text: "ñandú ✓" });
    expect(await readBodyCapped(new Request("http://x/", { method: "POST" }), 100)).toEqual({ ok: true, text: "" });
  });
  test("el borde: exactamente el tope pasa, un byte más no", async () => {
    expect(await readBodyCapped(req("a".repeat(10)), 10)).toMatchObject({ ok: true });
    expect(await readBodyCapped(req("a".repeat(11)), 10)).toEqual({ ok: false });
  });
  test("content-length mentiroso: se cuenta lo leído y se corta apenas se pasa", async () => {
    let pulls = 0;
    const stream = new ReadableStream({ pull(c) { pulls++; c.enqueue(new Uint8Array(1000)); if (pulls > 1000) c.close(); } });
    expect(await readBodyCapped(req(stream, { "content-length": "5" }), 2500)).toEqual({ ok: false });
    expect(pulls).toBeLessThan(10); // no bajó todo
  });
  test("content-length declarado mayor al tope: rechazo sin leer", async () => {
    expect(await readBodyCapped(req("x", { "content-length": "999999999" }), 100)).toEqual({ ok: false });
  });
});
