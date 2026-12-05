import { unzipSync, strFromU8 } from "fflate";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";
const owner = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };

const SECRET_ROW = {
  id: "1",
  tenant_id: A,
  provider: "meta",
  secrets_encrypted: "\\xdeadbeef",
  token_hash: "abc123hash",
  dj_hash: "zzhash",
  ip_hash: "iphash",
  webhook_key: "wk",
  password: "pw",
  nombre: 'Ana "la" García, 1\ny 2',
  extra: { a: 1 },
};
const filter: { table: string; col: string; val: string }[] = [];
vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    from: (table: string) => {
      const st = { col: "", val: "" };
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: string) => ((st.col = c), (st.val = v), filter.push({ table, col: c, val: v }), b),
        order: () => b,
        range: () => Promise.resolve({ data: table === "leads" || table === "tenant_users" || table === "tenants" ? [SECRET_ROW] : [], error: null }),
        maybeSingle: () => Promise.resolve({ data: { id: A }, error: null }),
      };
      return b;
    },
  }),
}));

let uploaded: Uint8Array | null = null;
vi.mock("./storage-admin", () => ({
  TENANT_BUCKETS: ["landing-media", "org-documents"],
  listPrefix: async (bucket: string) => (bucket === "org-documents" ? [`${A}/dir/a.pdf`] : []),
  downloadObject: async () => new Uint8Array([1, 2, 3]),
  uploadExport: async (_t: string, name: string, body: Uint8Array) => ((uploaded = body), `${A}/${name}`),
  signExport: async (_t: string, p: string, ttl: number) => `https://signed/${p}?ttl=${ttl}`,
}));
const recordAudit = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a) }));

import { exportTenant, toCsv } from "./export";

beforeEach(() => {
  uploaded = null;
  filter.length = 0;
  recordAudit.mockClear();
});

describe("exportTenant", () => {
  test("no incluye secretos ni hashes en ningún CSV, y sí los datos y los archivos", async () => {
    const out = await exportTenant(owner, A, () => new Date("2026-12-05T10:00:00Z"));
    expect(out.url).toBe(`https://signed/${A}/2026-12-05T10-00-00Z.zip?ttl=86400`);
    expect(out.expiresAt).toBe("2026-12-06T10:00:00.000Z");
    expect(out.files).toBe(1);
    const entries = unzipSync(uploaded as Uint8Array);
    const csvs = Object.entries(entries).filter(([n]) => n.endsWith(".csv"));
    expect(csvs.length).toBe(out.tables);
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(["tablas/tenants.csv", "tablas/tenant_users.csv", "tablas/leads.csv", "archivos/org-documents/dir/a.pdf"]));
    for (const [name, bytes] of csvs) {
      const text = strFromU8(bytes);
      for (const banned of ["secrets_encrypted", "token_hash", "deadbeef", "abc123hash", "dj_hash", "ip_hash", "webhook_key", "password"]) {
        expect(text, `${name} contiene ${banned}`).not.toContain(banned);
      }
    }
    const leads = strFromU8(entries["tablas/leads.csv"]);
    expect(leads).toContain('"Ana ""la"" García, 1\ny 2"'); // escapado correcto
    expect(leads).toContain('"{""a"":1}"');
    expect(recordAudit).toHaveBeenCalledWith({ actor: owner, tenantId: A, action: "tenant.export", meta: { tables: out.tables, files: 1 } });
    // lee solo la ONG pedida
    expect(filter.every((f) => f.val === A)).toBe(true);
  });

  test("solo el owner, y nunca _platform ni un id inválido", async () => {
    await expect(exportTenant({ ...owner, role: "support" }, A)).rejects.toThrow("forbidden");
    await expect(exportTenant({ ...owner, role: "readonly" }, A)).rejects.toThrow("forbidden");
    await expect(exportTenant(owner, PLATFORM)).rejects.toThrow("platform_tenant");
    await expect(exportTenant(owner, "../x")).rejects.toThrow("tenant_not_found");
    expect(uploaded).toBeNull();
  });
});

describe("toCsv", () => {
  test("descarta columnas sensibles por nombre y deja BOM", () => {
    const csv = toCsv([{ a: 1, secrets_encrypted: "x", some_token_hash: "y", b: null }]);
    expect(csv).toBe("﻿a,b\r\n1,\r\n");
  });
});
