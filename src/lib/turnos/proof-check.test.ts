import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { checkProof, decideProof } from "./proof-check";

const exp = { holder: "Suárez Bárbara", cuit: "27351694047", bank: undefined, account_type: undefined, account_number: "197-027509/9", cbu: "0720197088000002750990", alias: "bar.emma", note: undefined } as never;
const base = { esComprobante: true };

describe("decideProof", () => {
  it("rechaza lo que no es un comprobante", () => {
    expect(decideProof({ esComprobante: false }, exp)).toEqual({ ok: false, reason: "no_es_comprobante" });
  });
  it("verifica por CBU, alias, CUIT o titular", () => {
    expect(decideProof({ ...base, destinoCbu: "0720197088000002750990" }, exp)).toMatchObject({ ok: true, check: { status: "verificado" } });
    expect(decideProof({ ...base, destinoAlias: "BAR.EMMA" }, exp)).toMatchObject({ ok: true, check: { status: "verificado" } });
    expect(decideProof({ ...base, destinoCuit: "27-35169404-7" }, exp)).toMatchObject({ ok: true, check: { status: "verificado" } });
    expect(decideProof({ ...base, destinoTitular: "BARBARA SUAREZ" }, exp)).toMatchObject({ ok: true, check: { status: "verificado" } });
  });
  it("rechaza si el destino leído es otro", () => {
    expect(decideProof({ ...base, destinoCbu: "0170000040000001234567", destinoAlias: "otro.alias" }, exp)).toEqual({ ok: false, reason: "destino_distinto" });
  });
  it("un dato coincide y otro no: pasa (cada banco muestra campos distintos)", () => {
    expect(decideProof({ ...base, destinoAlias: "bar.emma", destinoTitular: "Juan Pérez" }, exp)).toMatchObject({ ok: true, check: { status: "verificado" } });
  });
  it("sin destino legible pasa marcado sin verificar", () => {
    expect(decideProof({ ...base, monto: "$60.000" }, exp)).toMatchObject({ ok: true, check: { status: "sin_verificar", monto: "$60.000" } });
  });
});

describe("checkProof", () => {
  const b = new Uint8Array([1]);
  it("si la IA falla queda sin verificar, no bloquea", async () => {
    const r = await checkProof(b, "image/png", exp, { extract: async () => { throw new Error("x"); } });
    expect(r).toMatchObject({ ok: true, check: { status: "sin_verificar" } });
  });
  it("respuesta con forma inválida queda sin verificar", async () => {
    expect(await checkProof(b, "image/png", exp, { extract: async () => ({ foo: 1 }) })).toMatchObject({ ok: true, check: { status: "sin_verificar" } });
  });
  it("usa lo extraído", async () => {
    expect(await checkProof(b, "image/png", exp, { extract: async () => ({ esComprobante: false }) })).toEqual({ ok: false, reason: "no_es_comprobante" });
  });
});
