import { beforeEach, describe, expect, test, vi } from "vitest";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

type Op = { table: string; op: string; filters: [string, unknown][]; payload?: unknown };
const h = vi.hoisted(() => ({
  deny: false,
  storageIds: [] as string[],
  uploads: [] as { bucket: string; rel: string; size: number }[],
  stat: { size: 10, contentType: null } as { size: number; contentType: string | null } | null,
  removed: [] as string[][],
  signed: [] as string[],
  ops: [] as unknown[],
  rows: [] as Record<string, unknown>[],
  count: 0,
  insertError: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => {
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "pa", role: "presidente", full_name: null, doctor_id: null, active: true, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    from: (table: string) => {
      const o: Op = { table, op: "select", filters: [] };
      const b: Record<string, unknown> = {};
      b.select = (_c?: unknown, opts?: { head?: boolean }) => ((o.op = opts?.head ? "count" : "select"), b);
      b.eq = (c: string, v: unknown) => (o.filters.push([c, v]), b);
      b.insert = (p: unknown) => ((o.op = "insert"), (o.payload = p), b);
      b.delete = () => ((o.op = "delete"), b);
      b.maybeSingle = async () => (h.ops.push(o), { data: h.rows.find((r) => o.filters.every(([c, v]) => r[c] === v)) ?? null, error: null });
      b.then = (res: (v: unknown) => unknown) => {
        h.ops.push(o);
        if (o.op === "count") return Promise.resolve({ count: h.count, error: null }).then(res);
        return Promise.resolve({ error: o.op === "insert" && h.insertError ? { code: "XX" } : null }).then(res);
      };
      return b;
    },
  }),
}));
// Fiel a getTenantStorage: toda ruta ya guardada tiene que estar dentro de la carpeta de la ONG, o lanza.
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (id: string) => {
    h.storageIds.push(id);
    const own = (p: string) => {
      if (!p.startsWith(`${id}/`)) throw new Error("getTenantStorage: la ruta no es de la ONG");
      return p;
    };
    return {
      createUploadUrl: async (bucket: string, rel: string, size: number) => {
        h.uploads.push({ bucket, rel, size });
        return { path: `${id}/${rel}`, token: "tok" };
      },
      stat: async (_bucket: string, p: string) => (own(p), h.stat),
      remove: async (_bucket: string, paths: string[]) => void h.removed.push(paths.map(own)),
      signedUrl: async (_bucket: string, p: string) => (h.signed.push(own(p)), `https://sb.test/signed/${p}`),
    };
  },
}));

import { confirmOrgDocumentUpload, deleteOrgDocument, getOrgDocumentUrl, prepareOrgDocumentUpload } from "./actions";

const ID = "33333333-3333-4333-8333-333333333333";
beforeEach(() => {
  h.deny = false;
  h.storageIds = [];
  h.uploads = [];
  h.stat = { size: 10, contentType: null };
  h.removed = [];
  h.signed = [];
  h.ops = [];
  h.rows = [];
  h.count = 0;
  h.insertError = false;
});

const ops = (table: string, op: string) => (h.ops as Op[]).filter((o) => o.table === table && o.op === op);
const PDF = "application/pdf";
const prep = (over: Record<string, unknown> = {}) => prepareOrgDocumentUpload({ doc_key: "estatuto", mime: PDF, size: 10, ...over } as never);
const PATH = `${A}/estatuto/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf`;
const conf = (over: Record<string, unknown> = {}) => confirmOrgDocumentUpload({ doc_key: "estatuto", path: PATH, name: "e.pdf", mime: PDF, ...over });

describe("prepareOrgDocumentUpload", () => {
  test("da un permiso de subida a <A>/<doc>/<uuid>.pdf, sin que el archivo pase por la función", async () => {
    const r = await prep();
    expect(r).toMatchObject({ ok: true, token: "tok" });
    expect(h.storageIds).toEqual([A]);
    expect(h.uploads[0]).toMatchObject({ bucket: "org-documents", size: 10 });
    expect(h.uploads[0].rel).toMatch(/^estatuto\/[0-9a-f-]{36}\.pdf$/);
  });
  test("sin permiso: el rol se valida ANTES de tocar Storage", async () => {
    h.deny = true;
    await expect(prep()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
  });
  test.each([["svg", "image/svg+xml"], ["html", "text/html"]])("rechaza %s", async (_n, mime) => {
    expect((await prep({ mime })).ok).toBe(false);
    expect(h.uploads).toEqual([]);
  });
  test("rechaza más de 10 MB, vacío y documento desconocido", async () => {
    expect((await prep({ size: 10 * 1024 * 1024 + 1 })).ok).toBe(false);
    expect((await prep({ size: 0 })).ok).toBe(false);
    expect((await prep({ doc_key: "inventado" })).ok).toBe(false);
    expect(h.uploads).toEqual([]);
  });
  test("con 6 archivos ya cargados no da permiso", async () => {
    h.count = 6;
    expect((await prep()).ok).toBe(false);
    expect(h.uploads).toEqual([]);
  });
});

describe("confirmOrgDocumentUpload", () => {
  test("verifica el objeto y guarda la ruta completa con el tamaño REAL", async () => {
    h.stat = { size: 4321, contentType: PDF };
    expect(await conf()).toEqual({ ok: true });
    expect(ops("org_documents", "insert")[0].payload).toMatchObject({ file_path: PATH, size_bytes: 4321, mime: PDF });
  });
  test("rechaza rutas que no armó el servidor: otra ONG, otro documento, otra extensión", async () => {
    expect((await conf({ path: `${B}/estatuto/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf` })).ok).toBe(false);
    expect((await conf({ path: `${A}/cuit/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.pdf` })).ok).toBe(false);
    expect((await conf({ path: `${A}/estatuto/../x.pdf` })).ok).toBe(false);
    expect((await conf({ mime: "image/png" })).ok).toBe(false);
    expect(ops("org_documents", "insert")).toHaveLength(0);
  });
  test("si el archivo no está en Storage, no registra nada", async () => {
    h.stat = null;
    expect((await conf()).ok).toBe(false);
    expect(ops("org_documents", "insert")).toHaveLength(0);
  });
  test("si pesa más de 10 MB en realidad, lo borra y no lo registra", async () => {
    h.stat = { size: 11 * 1024 * 1024, contentType: PDF };
    expect((await conf()).ok).toBe(false);
    expect(h.removed).toEqual([[PATH]]);
    expect(ops("org_documents", "insert")).toHaveLength(0);
  });
  test("si falla el insert, borra el archivo ya subido", async () => {
    h.insertError = true;
    expect((await conf()).ok).toBe(false);
    expect(h.removed).toEqual([[PATH]]);
  });
  test("sin permiso: no se toca Storage", async () => {
    h.deny = true;
    await expect(conf()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
  });
});

describe("deleteOrgDocument / getOrgDocumentUrl", () => {
  test("una ruta guardada de B: no_encontrado, no se borra el registro ni el archivo", async () => {
    h.rows = [{ id: ID, file_path: `${B}/estatuto/x.pdf` }];
    expect(await deleteOrgDocument(ID)).toEqual({ ok: false, error: "No se encontró el archivo." });
    expect(ops("org_documents", "delete")).toHaveLength(0);
    expect(h.removed).toEqual([]);
  });
  test("una ruta de A: borra el registro y el archivo", async () => {
    h.rows = [{ id: ID, file_path: `${A}/estatuto/x.pdf` }];
    expect(await deleteOrgDocument(ID)).toEqual({ ok: true });
    expect(h.removed).toEqual([[`${A}/estatuto/x.pdf`]]);
  });
  test("firmar una ruta de B: error, no se firma nada", async () => {
    h.rows = [{ id: ID, file_path: `${B}/estatuto/x.pdf` }];
    expect((await getOrgDocumentUrl(ID)).ok).toBe(false);
    expect(h.signed).toEqual([]);
  });
  test("firmar una ruta de A: devuelve la URL", async () => {
    h.rows = [{ id: ID, file_path: `${A}/estatuto/x.pdf` }];
    expect(await getOrgDocumentUrl(ID)).toMatchObject({ ok: true });
  });
  test("sin permiso: no se toca Storage", async () => {
    h.deny = true;
    await expect(deleteOrgDocument(ID)).rejects.toThrow("NEXT_REDIRECT");
    await expect(getOrgDocumentUrl(ID)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
  });
});
