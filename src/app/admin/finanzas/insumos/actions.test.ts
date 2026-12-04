import { beforeEach, describe, expect, test, vi } from "vitest";
import { assertAllScoped, type RecordedRequest } from "@/lib/tenant/testing/instrumented";
import { fakeRestTenantDb } from "@/lib/tenant/testing/fake-rest";
import type { TenantDb } from "@/lib/tenant/db";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const S1 = "33333333-3333-4333-8333-333333333331";
const SUP = "44444444-4444-4444-8444-444444444441";
const ACC = "55555555-5555-4555-8555-555555555551";
const P1 = "66666666-6666-4666-8666-666666666661";

const h = vi.hoisted(() => ({
  deny: false,
  perms: [] as string[],
  dbIds: [] as string[],
  storageIds: [] as string[],
  calls: [] as { op: string; bucket: string; path?: string; type?: string; upsert?: boolean; ttl?: number }[],
  rpc: [] as { fn: string; args: Record<string, unknown> }[],
  rpcError: null as { code: string } | null,
  db: null as unknown as TenantDb,
  order: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async (p: string) => {
    h.perms.push(p);
    h.order.push("perm");
    if (h.deny) throw new Error("NEXT_REDIRECT");
    return { id: "u1", role: "presidente", active: true, tenantId: "11111111-1111-4111-8111-111111111111" };
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerClient: async () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      h.rpc.push({ fn, args });
      return { data: null, error: h.rpcError };
    },
  }),
}));
vi.mock("@/lib/tenant/db", async (orig) => ({
  ...(await orig<object>()),
  getTenantDb: (id: string) => {
    h.dbIds.push(id);
    return h.db;
  },
}));
vi.mock("@/lib/tenant/storage", () => ({
  getTenantStorage: (id: string) => {
    h.storageIds.push(id);
    h.order.push("storage");
    return {
      upload: async (bucket: string, rel: string, _b: unknown, o?: { contentType?: string; upsert?: boolean }) => {
        h.calls.push({ op: "upload", bucket, path: rel, type: o?.contentType, upsert: o?.upsert });
        return `${id}/${rel}`;
      },
      remove: async (bucket: string, paths: string[]) => void h.calls.push({ op: "remove", bucket, path: paths[0] }),
      signedUrl: async (bucket: string, full: string, ttl: number) => {
        if (!full.startsWith(`${id}/`)) throw new Error("getTenantStorage: la ruta no es de la ONG");
        h.calls.push({ op: "sign", bucket, path: full, ttl });
        return `https://sb.test/sign/${full}`;
      },
    };
  },
}));

import {
  adjustStock,
  createPurchase,
  createSupplier,
  createSupply,
  getReceiptUrl,
  listPurchases,
  listSuppliers,
  listSupplies,
  setSupplyActive,
  updateSupplyMin,
} from "./actions";

let requests: RecordedRequest[];
let rows: Record<string, unknown[]>;
beforeEach(() => {
  h.deny = false;
  h.perms = [];
  h.dbIds = [];
  h.storageIds = [];
  h.calls = [];
  h.rpc = [];
  h.rpcError = null;
  h.order = [];
  rows = {
    supplies: [{ id: S1, name: "Sustrato", unit: "kg", stock_min: "5", active: true, movs: [{ quantity: "3" }, { quantity: "4" }] }],
    suppliers: [{ id: SUP, name: "Prov", contact: null }],
    finance_accounts: [{ id: ACC }],
    purchases: [{ id: P1, receipt_path: `${A}/2026-05/x.pdf` }],
  };
  const f = fakeRestTenantDb(A, (table, method) => (method === "GET" || method === "PATCH" || method === "DELETE" ? (rows[table] ?? []) : []));
  h.db = f.db;
  requests = f.requests;
});

const pdf = (size = 10, type = "application/pdf") => new File([new Uint8Array(size)], "c.pdf", { type });
const purchaseForm = (file: File | null, over: Record<string, string> = {}) => {
  const fd = new FormData();
  fd.set("supplier_id", SUP);
  fd.set("account_id", ACC);
  fd.set("purchased_on", "2026-05-10");
  fd.set("items", JSON.stringify([{ supply_id: S1, quantity: "2", unit_price: "100" }]));
  for (const [k, v] of Object.entries(over)) fd.set(k, v);
  if (file) fd.set("receipt", file);
  return fd;
};

describe("insumos: cada action queda acotada a la ONG de la sesión", () => {
  test("assertAllScoped(requests, A) y solo getTenantDb(A)/getTenantStorage(A)", async () => {
    await listSupplies();
    await listSuppliers();
    await createSupply({ name: "Nuevo", unit: "kg", stock_min: "1" });
    await updateSupplyMin(S1, "2");
    await setSupplyActive(S1, false);
    await adjustStock({ supply_id: S1, reason: "ajuste", direction: "sumar", quantity: "1", note: "n", occurred_on: "2026-05-10" });
    await createSupplier({ name: "Otro" });
    await listPurchases();
    await getReceiptUrl(P1);
    await createPurchase(purchaseForm(pdf()));
    assertAllScoped(requests, A);
    expect(new Set(h.dbIds)).toEqual(new Set([A]));
    expect(new Set(h.storageIds)).toEqual(new Set([A]));
    for (const r of requests.filter((x) => x.method === "POST" || x.method === "PATCH")) expect(JSON.stringify(r.body)).not.toContain(B);
  });
});

describe("stock sin la vista supply_stock", () => {
  test("listSupplies suma los movimientos y marca low", async () => {
    const [s] = await listSupplies();
    expect(s).toMatchObject({ id: S1, stock: 7, stock_min: 5, low: false });
    rows.supplies = [{ id: S1, name: "S", unit: "kg", stock_min: "9", active: true, movs: [{ quantity: "3" }] }];
    expect((await listSupplies())[0]).toMatchObject({ stock: 3, low: true });
  });
  test("consumo que deja el stock negativo se rechaza; el insumo ajeno no existe", async () => {
    const base = { supply_id: S1, reason: "consumo" as const, quantity: "8", occurred_on: "2026-05-10" };
    expect(await adjustStock(base)).toEqual({ ok: false, error: "No hay stock suficiente para descontar esa cantidad." });
    expect(requests.some((r) => r.method === "POST")).toBe(false);
    rows.supplies = [];
    expect(await adjustStock({ ...base, quantity: "1" })).toEqual({ ok: false, error: "Insumo inexistente." });
    expect(await adjustStock({ ...base, reason: "ajuste", direction: "sumar", note: "n" })).toEqual({ ok: false, error: "Insumo inexistente." });
    expect(requests.some((r) => r.method === "POST")).toBe(false);
  });
  test("updateSupplyMin/setSupplyActive de un insumo de B -> sin efecto y error", async () => {
    rows.supplies = [];
    expect((await updateSupplyMin(S1, "2")).ok).toBe(false);
    expect((await setSupplyActive(S1, false)).ok).toBe(false);
    assertAllScoped(requests, A);
  });
});

describe("createPurchase: comprobante", () => {
  test("el rol se valida antes de tocar Storage; sin permiso no se sube nada", async () => {
    h.deny = true;
    await expect(createPurchase(purchaseForm(pdf()))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
    expect(h.calls).toEqual([]);
    expect(h.rpc).toEqual([]);
    h.deny = false;
    await createPurchase(purchaseForm(pdf()));
    expect(h.order.indexOf("perm")).toBeLessThan(h.order.indexOf("storage"));
  });

  test("sube bajo <A>/AAAA-MM/<uuid>.pdf con su contentType y la RPC recibe la ruta completa de A", async () => {
    expect(await createPurchase(purchaseForm(pdf()))).toEqual({ ok: true });
    const up = h.calls.find((c) => c.op === "upload")!;
    expect(up.bucket).toBe("finance-receipts");
    expect(up.path).toMatch(/^2026-05\/[0-9a-f-]{36}\.pdf$/);
    expect(up.type).toBe("application/pdf");
    expect(up.upsert).toBe(false);
    expect(h.rpc).toHaveLength(1);
    expect(h.rpc[0].fn).toBe("finance_register_purchase");
    expect(String(h.rpc[0].args.p_receipt_path).startsWith(`${A}/2026-05/`)).toBe(true);
  });

  test.each([
    ["svg", pdf(10, "image/svg+xml")],
    ["html", pdf(10, "text/html")],
    ["sin tipo", pdf(10, "")],
  ])("tipo %s -> rechazado sin subir", async (_n, file) => {
    expect((await createPurchase(purchaseForm(file))).ok).toBe(false);
    expect(h.calls).toEqual([]);
    expect(h.rpc).toEqual([]);
  });

  test("más de 8 MB -> rechazado sin subir", async () => {
    expect(await createPurchase(purchaseForm(pdf(8 * 1024 * 1024 + 1)))).toEqual({ ok: false, error: "El comprobante pesa más de 8 MB." });
    expect(h.calls).toEqual([]);
  });

  test("proveedor, caja o insumo de otra ONG -> error antes de subir y sin RPC", async () => {
    rows.suppliers = [];
    expect(await createPurchase(purchaseForm(pdf()))).toEqual({ ok: false, error: "Proveedor inválido." });
    rows.suppliers = [{ id: SUP }];
    rows.finance_accounts = [];
    expect((await createPurchase(purchaseForm(pdf()))).ok).toBe(false);
    rows.finance_accounts = [{ id: ACC }];
    rows.supplies = [];
    expect((await createPurchase(purchaseForm(pdf()))).ok).toBe(false);
    expect(h.calls).toEqual([]);
    expect(h.rpc).toEqual([]);
  });

  test("si la RPC falla se borra el comprobante subido (de A)", async () => {
    h.rpcError = { code: "42501" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await createPurchase(purchaseForm(pdf()))).ok).toBe(false);
    const rm = h.calls.find((c) => c.op === "remove")!;
    expect(rm.path?.startsWith(`${A}/2026-05/`)).toBe(true);
  });
});

describe("getReceiptUrl", () => {
  test("firma la ruta de A con ttl 300", async () => {
    const r = await getReceiptUrl(P1);
    expect(r).toEqual({ ok: true, url: `https://sb.test/sign/${A}/2026-05/x.pdf` });
    expect(h.calls).toEqual([{ op: "sign", bucket: "finance-receipts", path: `${A}/2026-05/x.pdf`, ttl: 300 }]);
  });
  test("compra de B (no existe para A) -> sin firmar", async () => {
    rows.purchases = [];
    expect(await getReceiptUrl(P1)).toEqual({ ok: false, error: "Compra no encontrada." });
    expect(h.storageIds).toEqual([]);
  });
  test("ruta guardada de otra ONG -> lanza en Storage y la action responde error sin URL", async () => {
    rows.purchases = [{ id: P1, receipt_path: `${B}/2026-05/x.pdf` }];
    expect(await getReceiptUrl(P1)).toEqual({ ok: false, error: "No se pudo abrir el comprobante." });
    expect(h.calls.some((c) => c.op === "sign")).toBe(false);
  });
  test("id no uuid o sin permiso -> no toca Storage", async () => {
    expect((await getReceiptUrl("../x")).ok).toBe(false);
    h.deny = true;
    await expect(getReceiptUrl(P1)).rejects.toThrow("NEXT_REDIRECT");
    expect(h.storageIds).toEqual([]);
  });
});
