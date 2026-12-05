import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const T = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PLAN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const h = vi.hoisted(() => ({ role: "owner" as "owner" | "support" | "readonly", tenant: null as null | { id: string; slug: string; status: string; name: string; purgeAfter?: string | null } }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/platform/capabilities", async () => {
  const { can } = await import("@/lib/platform/capability-table");
  return {
    requirePlatformCapability: vi.fn(async (cap: Parameters<typeof can>[1]) => {
      if (!can(h.role, cap)) throw new Error("NEXT_NOT_FOUND");
      return { id: "11111111-1111-4111-8111-111111111111", role: h.role };
    }),
  };
});
const getTenantDetail = vi.fn(async (_id: string) => h.tenant);
const changeTenantStatus = vi.fn(async (..._a: unknown[]) => {});
const assignPlan = vi.fn(async (..._a: unknown[]) => {});
const setTenantLimitsOverride = vi.fn(async (..._a: unknown[]) => {});
const resyncTenantBans = vi.fn(async (..._a: unknown[]) => 0);
vi.mock("@/lib/platform/admin", () => ({
  getTenantDetail: (id: string) => getTenantDetail(id),
  changeTenantStatus: (...a: unknown[]) => changeTenantStatus(...a),
  assignPlan: (...a: unknown[]) => assignPlan(...a),
  setTenantLimitsOverride: (...a: unknown[]) => setTenantLimitsOverride(...a),
  resyncTenantBans: (...a: unknown[]) => resyncTenantBans(...a),
}));
vi.mock("@/lib/platform/alerts", () => ({ raiseAlert: vi.fn(async () => {}) }));
const recordAudit = vi.fn(async (..._a: unknown[]) => {});
vi.mock("@/lib/platform/audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a) }));
const exportTenant = vi.fn(async (..._a: unknown[]) => ({ parts: [{ path: "p/1.zip", bytes: 10, signedUrl: "https://x/y.zip" }], expiresAt: "2030-01-01T00:00:00Z", tables: 3, files: 2 }));
vi.mock("@/lib/platform/export", () => ({ exportTenant: (...a: unknown[]) => exportTenant(...a) }));

import { assignPlanAction, changeStatusAction, exportTenantAction, resyncBansAction, setLimitsAction } from "./actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const OK = { tenantId: T, to: "suspended", reason: "falta de pago del mes", confirmSlug: "mi-ong" };

beforeEach(() => {
  h.role = "owner";
  h.tenant = { id: T, slug: "mi-ong", status: "active", name: "Mi ONG" };
  for (const m of [getTenantDetail, changeTenantStatus, assignPlan, setTenantLimitsOverride, resyncTenantBans, recordAudit, exportTenant]) m.mockClear();
});

describe("acciones del detalle de ONG", () => {
  test.each(["support", "readonly"] as const)("rol %s sin capacidad: notFound antes de tocar datos", async (role) => {
    h.role = role;
    await expect(changeStatusAction(undefined, form(OK))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(assignPlanAction(undefined, form({ tenantId: T, planId: PLAN }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(setLimitsAction(undefined, form({ tenantId: T }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(exportTenantAction(undefined, form({ tenantId: T }))).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(resyncBansAction(undefined, form({ tenantId: T }))).rejects.toThrow("NEXT_NOT_FOUND");
    for (const m of [getTenantDetail, changeTenantStatus, assignPlan, setTenantLimitsOverride, resyncTenantBans, exportTenant]) expect(m).not.toHaveBeenCalled();
  });

  test("tenantId inválido (no UUID): error es-AR sin leer la base", async () => {
    for (const a of [changeStatusAction, assignPlanAction, setLimitsAction, exportTenantAction, resyncBansAction]) {
      expect(await a(undefined, form({ ...OK, tenantId: "no-es-uuid", planId: PLAN }))).toEqual({ ok: false, error: "La ONG indicada no es válida." });
    }
    expect(getTenantDetail).not.toHaveBeenCalled();
  });

  test("suspender exige motivo >= 10 caracteres y el slug tipeado", async () => {
    expect(await changeStatusAction(undefined, form({ ...OK, reason: "corto" }))).toMatchObject({ ok: false, error: expect.stringContaining("motivo") });
    expect(await changeStatusAction(undefined, form({ ...OK, confirmSlug: "otra-ong" }))).toMatchObject({ ok: false, error: expect.stringContaining("dirección") });
    expect(await changeStatusAction(undefined, form({ ...OK, confirmSlug: "" }))).toMatchObject({ ok: false });
    expect(changeTenantStatus).not.toHaveBeenCalled();
    expect(await changeStatusAction(undefined, form(OK))).toMatchObject({ ok: true });
    expect(changeTenantStatus).toHaveBeenCalledWith(expect.objectContaining({ role: "owner" }), T, "suspended", "falta de pago del mes", undefined);
  });

  test("re-lee la ONG del servidor: el nombre o slug que manda el cliente no cuentan", async () => {
    h.tenant = { id: T, slug: "slug-real", status: "active", name: "Nombre real" };
    expect(await changeStatusAction(undefined, form({ ...OK, confirmSlug: "slug-falso", slug: "slug-falso", name: "Falso" }))).toMatchObject({ ok: false });
    expect(await changeStatusAction(undefined, form({ ...OK, confirmSlug: "slug-real", slug: "otro" }))).toMatchObject({ ok: true });
    expect(getTenantDetail).toHaveBeenCalledWith(T);
  });

  test("ONG inexistente y transición no permitida", async () => {
    h.tenant = null;
    expect(await changeStatusAction(undefined, form(OK))).toEqual({ ok: false, error: "No se encontró la ONG." });
    h.tenant = { id: T, slug: "mi-ong", status: "cancelled", name: "x" };
    expect(await changeStatusAction(undefined, form(OK))).toMatchObject({ ok: false });
    expect(changeTenantStatus).not.toHaveBeenCalled();
  });

  test("cancelada: se reactiva dentro del plazo y no después; cancelar valida la retención (30 a 365, 90 por defecto)", async () => {
    const back = { ...OK, to: "active" };
    h.tenant = { id: T, slug: "mi-ong", status: "cancelled", name: "x", purgeAfter: new Date(Date.now() + 86_400_000).toISOString() };
    expect(await changeStatusAction(undefined, form(back))).toMatchObject({ ok: true });
    expect(changeTenantStatus).toHaveBeenLastCalledWith(expect.anything(), T, "active", expect.any(String), undefined);
    changeTenantStatus.mockClear();
    h.tenant = { id: T, slug: "mi-ong", status: "cancelled", name: "x", purgeAfter: new Date(Date.now() - 1000).toISOString() };
    expect(await changeStatusAction(undefined, form(back))).toMatchObject({ ok: false, error: expect.stringContaining("plazo de retención") });
    h.tenant = { id: T, slug: "mi-ong", status: "cancelled", name: "x", purgeAfter: null };
    expect(await changeStatusAction(undefined, form(back))).toMatchObject({ ok: false });
    expect(changeTenantStatus).not.toHaveBeenCalled();

    h.tenant = { id: T, slug: "mi-ong", status: "active", name: "x" };
    const cancel = { ...OK, to: "cancelled" };
    for (const bad of ["29", "366", "abc", "-5", "9.5"]) expect(await changeStatusAction(undefined, form({ ...cancel, retentionDays: bad })), bad).toMatchObject({ ok: false });
    expect(changeTenantStatus).not.toHaveBeenCalled();
    await changeStatusAction(undefined, form(cancel));
    expect(changeTenantStatus).toHaveBeenLastCalledWith(expect.anything(), T, "cancelled", expect.any(String), 90);
    await changeStatusAction(undefined, form({ ...cancel, retentionDays: "30" }));
    expect(changeTenantStatus).toHaveBeenLastCalledWith(expect.anything(), T, "cancelled", expect.any(String), 30);
  });

  test("assignPlan, topes, exportar y resync (owner)", async () => {
    expect(await assignPlanAction(undefined, form({ tenantId: T, planId: "x" }))).toMatchObject({ ok: false });
    expect(await assignPlanAction(undefined, form({ tenantId: T, planId: PLAN }))).toMatchObject({ ok: true });
    expect(assignPlan).toHaveBeenCalledWith(expect.anything(), T, PLAN);
    expect(await setLimitsAction(undefined, form({ tenantId: T, messagesMonth: "abc", nluMonth: "" }))).toMatchObject({ ok: false });
    expect(await setLimitsAction(undefined, form({ tenantId: T, messagesMonth: "100", nluMonth: "", hardBlock: "on" }))).toMatchObject({ ok: true });
    expect(setTenantLimitsOverride).toHaveBeenCalledWith(expect.anything(), T, { messagesMonth: 100, nluMonth: null, staffMax: null, membersMax: null, storageMb: null, hardBlock: true });
    expect(await exportTenantAction(undefined, form({ tenantId: T }))).toMatchObject({ ok: true, urls: ["https://x/y.zip"] });
    expect(await resyncBansAction(undefined, form({ tenantId: T }))).toMatchObject({ ok: true });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "tenant.bans.resync", tenantId: T }));
  });

  test("un error del servicio no filtra detalles", async () => {
    changeTenantStatus.mockRejectedValueOnce(new Error("set_tenant_status: boom secreto"));
    const r = await changeStatusAction(undefined, form(OK));
    expect(JSON.stringify(r)).not.toContain("boom");
    exportTenant.mockRejectedValueOnce(Object.assign(new Error("Los archivos pesan más de 200 MB."), { name: "ExportError" }));
    expect(await exportTenantAction(undefined, form({ tenantId: T }))).toEqual({ ok: false, error: "Los archivos pesan más de 200 MB." });
  });
});
