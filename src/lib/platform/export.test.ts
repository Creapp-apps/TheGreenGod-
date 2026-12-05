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
        maybeSingle: () => Promise.resolve({ data: tenantRow, error: null }),
      };
      return b;
    },
  }),
}));

let tenantRow: Record<string, unknown> = { id: A, status: "suspended", purge_after: null, purged_at: null };
let bigSize = 10;
let uploaded: Uint8Array | null = null;
const uploads: { name: string; size: number; isBlob: boolean; entries: string[] }[] = [];
const events: string[] = [];
let fileCount = 1;
let fileSize = 10;
let dlFill = 0;
let failDownloadAt = 0; // n-ésima descarga que falla (0 = ninguna)
let dlCount = 0;
const removed: string[][] = [];
vi.mock("./storage-admin", () => ({
  TENANT_BUCKETS: ["landing-media", "org-documents"],
  listObjects: async (bucket: string) =>
    bucket === "org-documents" ? Array.from({ length: fileCount }, (_, i) => ({ path: `${A}/dir/a${i}.pdf`, size: fileCount === 1 ? bigSize : fileSize })) : [],
  downloadObject: async (_b: string, _t: string, path: string) => {
    events.push(`dl:${path.split("/").pop()}`);
    if (failDownloadAt && ++dlCount === failDownloadAt) throw new Error("storage-admin: download falló");
    return fileCount === 1 ? new Uint8Array([1, 2, 3]) : new Uint8Array(fileSize).fill(++dlFill % 250);
  },
  uploadExport: async (_t: string, name: string, body: Uint8Array | Blob) => {
    events.push(`up:${name}`);
    uploaded = body instanceof Blob ? new Uint8Array(await body.arrayBuffer()) : body;
    const entries: string[] = [];
    unzipSync(uploaded, { filter: (f) => (entries.push(f.name), false) }); // solo nombres, sin descomprimir
    uploads.push({ name, size: uploaded.length, isBlob: body instanceof Blob, entries });
    return `${A}/${name}`;
  },
  removeExportObjects: async (_t: string, paths: string[]) => void removed.push(paths),
  signExport: async (_t: string, p: string, ttl: number) => `https://signed/${p}?ttl=${ttl}`,
}));
const recordAudit = vi.fn(async (..._a: unknown[]) => {});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a) }));

import { exportTenant, toCsv } from "./export";

beforeEach(() => {
  uploaded = null;
  uploads.length = 0;
  events.length = 0;
  fileCount = 1;
  fileSize = 10;
  dlFill = 0;
  failDownloadAt = 0;
  dlCount = 0;
  removed.length = 0;
  tenantRow = { id: A, status: "suspended", purge_after: null, purged_at: null };
  bigSize = 10;
  filter.length = 0;
  recordAudit.mockClear();
});

describe("exportTenant", () => {
  test("no incluye secretos ni hashes en ningún CSV, y sí los datos y los archivos", async () => {
    const out = await exportTenant(owner, A, () => new Date("2026-12-05T10:00:00Z"));
    expect(out.parts).toEqual([{ path: `${A}/2026-12-05T10-00-00Z-parte-01.zip`, bytes: uploads[0].size, signedUrl: `https://signed/${A}/2026-12-05T10-00-00Z-parte-01.zip?ttl=86400` }]);
    expect(out.expiresAt).toBe("2026-12-06T10:00:00.000Z");
    expect(out.files).toBe(1);
    const entries = unzipSync(uploaded as Uint8Array);
    const csvs = Object.entries(entries).filter(([n]) => n.endsWith(".csv"));
    expect(csvs.length).toBe(out.tables);
    expect(Object.keys(entries)).toEqual(expect.arrayContaining(["tablas/tenants.csv", "tablas/tenant_users.csv", "tablas/leads.csv", "archivos/org-documents/dir/a0.pdf"]));
    for (const [name, bytes] of csvs) {
      const text = strFromU8(bytes);
      for (const banned of ["secrets_encrypted", "token_hash", "deadbeef", "abc123hash", "dj_hash", "ip_hash", "webhook_key", "password"]) {
        expect(text, `${name} contiene ${banned}`).not.toContain(banned);
      }
    }
    const leads = strFromU8(entries["tablas/leads.csv"]);
    expect(leads).toContain('"Ana ""la"" García, 1\ny 2"'); // escapado correcto
    expect(leads).toContain('"{""a"":1}"');
    expect(recordAudit).toHaveBeenCalledWith({ actor: owner, tenantId: A, action: "tenant.export", meta: { part: 1, bytes: uploads[0].size, tables: out.tables, files: 1 } });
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

describe("límites", () => {
  test("rechaza con un mensaje es-AR si los archivos superan el tope total (1 GB por defecto, configurable), sin bajar ni subir nada", async () => {
    bigSize = 1024 * 1024 * 1024 + 1;
    await expect(exportTenant(owner, A)).rejects.toMatchObject({ code: "export_too_large", message: expect.stringContaining("1 GB") });
    bigSize = 150 * 1024 * 1024;
    await expect(exportTenant(owner, A)).rejects.toMatchObject({ code: "export_too_large" }); // un solo archivo no entra en una parte de 100 MB
    bigSize = 3 * 1024 * 1024;
    await expect(exportTenant(owner, A, undefined, { maxTotalBytes: 1024 * 1024 })).rejects.toMatchObject({ code: "export_too_large" });
    expect(uploaded).toBeNull();
    expect(events).toEqual([]);
  });

  test("exportación de 250 MB simulados genera 3 partes y ninguna supera 100 MB; ningún CSV queda partido", async () => {
    fileCount = 25;
    fileSize = 10 * 1024 * 1024;
    const out = await exportTenant(owner, A, () => new Date("2026-12-05T10:00:00Z"));
    expect(out.parts).toHaveLength(3);
    expect(out.files).toBe(25);
    for (const p of out.parts) expect(p.bytes).toBeLessThanOrEqual(100 * 1024 * 1024);
    expect(uploads.map((u) => u.name)).toEqual(["2026-12-05T10-00-00Z-parte-01.zip", "2026-12-05T10-00-00Z-parte-02.zip", "2026-12-05T10-00-00Z-parte-03.zip"]);
    expect(uploads[0].entries.filter((n) => n.endsWith(".csv")).length).toBe(out.tables); // todos los CSV, enteros, en la primera parte
    expect(uploads[2].entries.some((n) => n.endsWith(".csv"))).toBe(false);
    // un audit por parte
    expect(recordAudit).toHaveBeenCalledTimes(3);
  });

  test("las tablas no se parten: cada CSV aparece en una sola parte", async () => {
    fileCount = 4;
    fileSize = 1024 * 1024;
    const out = await exportTenant(owner, A, undefined, { partBytes: 3 * 1024 * 1024 + 1024 * 1024 }); // ~3 MB útiles por parte
    expect(out.parts.length).toBeGreaterThan(1);
    const csvs = uploads.flatMap((u) => u.entries.filter((n) => n.endsWith(".csv")));
    expect(csvs).toHaveLength(out.tables);
    expect(new Set(csvs).size).toBe(csvs.length); // ninguno repetido ni partido
    expect(uploads.flatMap((u) => u.entries.filter((n) => n.startsWith("archivos/")))).toHaveLength(4);
  });

  test("si falla después de subir la primera parte: se borran las partes subidas y se audita la falla", async () => {
    fileCount = 25;
    fileSize = 10 * 1024 * 1024;
    failDownloadAt = 15; // la parte 1 (9 archivos) ya subió; falla en la parte 2
    await expect(exportTenant(owner, A, () => new Date("2026-12-05T10:00:00Z"))).rejects.toThrow("download");
    expect(uploads).toHaveLength(1);
    expect(removed).toEqual([[`${A}/2026-12-05T10-00-00Z-parte-01.zip`]]);
    const failed = recordAudit.mock.calls.map((c) => c[0] as { action: string; meta: Record<string, unknown> }).find((c) => c.action === "tenant.export.failed");
    expect(failed?.meta).toMatchObject({ parts_uploaded: 1, cleaned: true });
  });

  test("falla sin partes subidas: no hay nada que borrar, igual se audita", async () => {
    fileCount = 3;
    failDownloadAt = 1;
    await expect(exportTenant(owner, A)).rejects.toThrow();
    expect(removed).toEqual([]);
    expect(recordAudit.mock.calls.some((c) => (c[0] as { action: string }).action === "tenant.export.failed")).toBe(true);
  });

  test("la memoria no crece con el tamaño: cada parte se sube (como Blob de trozos) antes de bajar los archivos siguientes", async () => {
    fileCount = 25;
    fileSize = 10 * 1024 * 1024;
    await exportTenant(owner, A);
    expect(uploads.every((u) => u.isBlob)).toBe(true);
    const firstUp = events.findIndex((e) => e.startsWith("up:"));
    const lastDl = events.map((e) => e.startsWith("dl:")).lastIndexOf(true);
    expect(firstUp).toBeGreaterThan(-1);
    expect(firstUp).toBeLessThan(lastDl); // se sube la parte 1 antes de terminar de bajar
  });

  test("rechaza una ONG purgada o con la purga habilitada; acepta una cancelada que todavía está en retención", async () => {
    tenantRow = { id: A, status: "cancelled", purge_after: "2020-01-01T00:00:00Z", purged_at: null };
    await expect(exportTenant(owner, A)).rejects.toMatchObject({ code: "tenant_purged" });
    tenantRow = { id: A, status: "cancelled", purge_after: "2020-01-01T00:00:00Z", purged_at: "2020-02-01T00:00:00Z" };
    await expect(exportTenant(owner, A)).rejects.toMatchObject({ code: "tenant_purged" });
    expect(uploaded).toBeNull();
    tenantRow = { id: A, status: "cancelled", purge_after: "2999-01-01T00:00:00Z", purged_at: null };
    await expect(exportTenant(owner, A)).resolves.toMatchObject({ files: 1 });
  });

  test("un id en mayúsculas se normaliza", async () => {
    await expect(exportTenant(owner, A.toUpperCase())).resolves.toMatchObject({ files: 1 });
  });
});

describe("toCsv", () => {
  test("descarta columnas sensibles por nombre y deja BOM", () => {
    const csv = toCsv([{ a: 1, secrets_encrypted: "x", some_token_hash: "y", b: null }]);
    expect(csv).toBe("﻿a,b\r\n1,\r\n");
  });

  test("neutraliza fórmulas con apóstrofo inicial y no rompe números ni texto es-AR", () => {
    const csv = toCsv([
      { a: '=HYPERLINK("http://x")', b: "+54 11 5555", c: "@SUMA(A1)", d: "\tx", e: "\rx", f: "-cmd|' /C calc'!A0", g: -12.5, h: "-12.50", i: "Ñandú, Córdoba", j: "- guion", k: "ok=1" },
    ]);
    const row = csv.split("\r\n")[1];
    expect(row).toBe(
      `"'=HYPERLINK(""http://x"")",'+54 11 5555,'@SUMA(A1),'\tx,"'\rx",'-cmd|' /C calc'!A0,-12.5,-12.50,"Ñandú, Córdoba",'- guion,ok=1`,
    );
  });
});
