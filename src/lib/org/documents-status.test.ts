import { describe, expect, it } from "vitest";
import { countMissingOrgDocs } from "./documents-status";
import { ORG_DOCS } from "./documents";

const db = (res: { data?: unknown; error?: { code?: string } | null }) => ({ from: () => ({ select: async () => ({ data: res.data ?? null, error: res.error ?? null }) }) });

describe("countMissingOrgDocs", () => {
  it("un no-admin nunca ve alerta", async () => expect(await countMissingOrgDocs(db({ data: [] }), false)).toBe(0));
  it("sin archivos faltan todos", async () => expect(await countMissingOrgDocs(db({ data: [] }), true)).toBe(ORG_DOCS.length));
  it("descuenta los cargados", async () => expect(await countMissingOrgDocs(db({ data: [{ doc_key: "estatuto" }, { doc_key: "cuit" }] }), true)).toBe(ORG_DOCS.length - 2));
  it("completo = 0", async () => expect(await countMissingOrgDocs(db({ data: ORG_DOCS.map((d) => ({ doc_key: d.key })) }), true)).toBe(0));
  it("tabla inexistente (migración pendiente) alerta", async () => {
    expect(await countMissingOrgDocs(db({ error: { code: "42P01" } }), true)).toBe(ORG_DOCS.length);
    expect(await countMissingOrgDocs(db({ error: { code: "PGRST205" } }), true)).toBe(ORG_DOCS.length);
  });
  it("otro error no alerta", async () => expect(await countMissingOrgDocs(db({ error: { code: "XX000" } }), true)).toBe(0));
});
