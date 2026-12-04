import { beforeEach, describe, expect, test, vi } from "vitest";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

type Op = { table: string; op: string; filters: [string, unknown][]; payload?: unknown };
const h = vi.hoisted(() => ({
  deny: false,
  storageIds: [] as string[],
  uploads: [] as { bucket: string; rel: string; type?: string }[],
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
      upload: async (bucket: string, rel: string, _b: unknown, opts?: { contentType?: string }) => {
        h.uploads.push({ bucket, rel, type: opts?.contentType });
        return `${id}/${rel}`;
      },
      remove: async (_bucket: string, paths: string[]) => void h.removed.push(paths.map(own)),
      signedUrl: async (_bucket: string, p: string) => (h.signed.push(own(p)), `https://sb.test/signed/${p}`),
    };
  },
}));

import { deleteOrgDocument, getOrgDocumentUrl, uploadOrgDocument } from "./actions";

const ID = "33333333-3333-4333-8333-333333333333";
beforeEach(() => {
  h.deny = false;
  h.storageIds = [];
  h.uploads = [];
  h.removed = [];
  h.signed = [];
  h.ops = [];
  h.rows = [];
  h.count = 0;
  h.insertError = false;
});

const ops = (table: string, op: string) => (h.ops as Op[]).filter((o) => o.table === table && o.op === op);
const form = (file: File | null, key = "estatuto") => {
  const f = new FormData();
  f.set("doc_key", key);
  if (file) f.set("file", file);
  return f;
};
const pdf = (size = 10) => new File([new Uint8Array(size)], "e.pdf", { type: "application/pdf" });

describe("uploadOrgDocument", () => {
  test("sube a <A>/<doc>/<uuid>.pdf y guarda la ruta completa", async () => {
    expect(await uploadOrgDocument(form(pdf()))).toEqual({ ok: true });
    expect(h.storageIds).toEqual([A]);
    expect(h.uploads[0]).toMatchObject({ bucket: "org-documents", type: "application/pdf" });
    expect(h.uploads[0].rel).toMatch(/^estatuto\/[0-9a-f-]{36}\.pdf$/);
    expect((ops("org_documents", "insert")[0].payload as { file_path: string }).file_path).toBe(`${A}/${h.uploads[0].rel}`);
  });
  test("sin permiso: el rol se valida ANTES de tocar Storage", async () => {
    h.deny = true;
    await expect(uploadOrgDocument(form(pdf()))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.uploads).toEqual([]);
  });
  test.each([
    ["svg", new File(["<svg/>"], "x.svg", { type: "image/svg+xml" })],
    ["html", new File(["<script>"], "x.html", { type: "text/html" })],
  ])("rechaza %s", async (_n, file) => {
    expect((await uploadOrgDocument(form(file))).ok).toBe(false);
    expect(h.storageIds).toEqual([]);
  });
  test("rechaza más de 10 MB y documento desconocido", async () => {
    expect((await uploadOrgDocument(form(pdf(10 * 1024 * 1024 + 1)))).ok).toBe(false);
    expect((await uploadOrgDocument(form(pdf(), "inventado"))).ok).toBe(false);
    expect(h.storageIds).toEqual([]);
  });
  test("si falla el insert, borra el archivo recién subido", async () => {
    h.insertError = true;
    expect((await uploadOrgDocument(form(pdf()))).ok).toBe(false);
    expect(h.removed).toEqual([[`${A}/${h.uploads[0].rel}`]]);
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
