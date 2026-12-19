import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/current", async () => (await import("@/lib/tenant/testing/request-ctx")).currentMock);
vi.mock("@/lib/tenant/db", async (orig) => (await import("@/lib/tenant/testing/request-ctx")).dbMock(await orig()));

import { assertAllScoped, instrumentedTenantDb } from "@/lib/tenant/testing/instrumented";
import { reqCtx, resetReqCtx, TENANT_A, TENANT_B } from "@/lib/tenant/testing/request-ctx";
import { RATE, rateLimitWait } from "./rate-limit";

// Tabla public_submissions compartida por las dos ONG; el cliente de cada una solo ve y escribe lo suyo,
// como hace getTenantDb (filtro tenant_id en select, tenant_id en cada fila insertada).
const store: { tenant_id: string; kind: string; ip_hash: string | null; identity_hash: string | null; created_at: string }[] = [];

function tenantDb(tenantId: string) {
  return {
    tenantId,
    mode: "filter",
    from: (table: string) => {
      if (table !== "public_submissions") throw new Error(`tabla inesperada ${table}`);
      return {
        select: () => {
          const f: Record<string, unknown> = {};
          let since = "";
          const b: Record<string, unknown> = {};
          b.eq = (k: string, v: unknown) => ((f[k] = v), b);
          b.gte = (_k: string, v: string) => ((since = v), b);
          b.order = () => b;
          b.then = (res: (v: unknown) => unknown) =>
            Promise.resolve({
              data: store
                .filter((r) => r.tenant_id === tenantId && r.created_at >= since && Object.entries(f).every(([k, v]) => (r as Record<string, unknown>)[k] === v))
                .sort((a, c) => a.created_at.localeCompare(c.created_at)),
              error: null,
            }).then(res);
          return b;
        },
        insert: async (row: Record<string, string | null>) => {
          store.push({ tenant_id: tenantId, created_at: new Date().toISOString(), ...row } as (typeof store)[number]);
          return { error: null };
        },
      };
    },
  };
}

beforeEach(() => {
  store.length = 0;
});

const seed = (tenant: string, kind: string, ip: string, agoMs: number[]) =>
  agoMs.forEach((ago) => store.push({ tenant_id: tenant, kind, ip_hash: ip, identity_hash: null, created_at: new Date(Date.now() - ago).toISOString() }));

describe("rateLimitWait por ONG", () => {
  test("los envíos en B no bloquean a A", async () => {
    resetReqCtx(tenantDb(TENANT_B) as never, TENANT_B);
    for (let i = 0; i < RATE.lead.ip.limit; i++) expect(await rateLimitWait("lead", "ip-1")).toBe(0);
    expect(await rateLimitWait("lead", "ip-1")).toBeGreaterThan(0); // B ya está al límite
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    expect(await rateLimitWait("lead", "ip-1")).toBe(0); // A, misma IP: sin bloqueo
    expect(store.filter((r) => r.tenant_id === TENANT_A)).toHaveLength(1);
  });

  test("el límite por identidad tampoco cruza ONG", async () => {
    resetReqCtx(tenantDb(TENANT_B) as never, TENANT_B);
    for (let i = 0; i < RATE.booking.identity.limit; i++) await rateLimitWait("booking", null, "persona-x");
    expect(await rateLimitWait("booking", null, "persona-x")).toBeGreaterThan(0);
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    expect(await rateLimitWait("booking", null, "persona-x")).toBe(0);
  });

  test("consultas e insert reales de getTenantDb: todo lleva la ONG del Host", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    expect(await rateLimitWait("lead", "ip-1", "id-1")).toBe(0);
    expect(reqCtx.dbIds.every((id) => id === TENANT_A)).toBe(true);
    expect(requests.filter((r) => r.method === "HEAD" || r.method === "GET").length).toBe(2);
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(1);
    assertAllScoped(requests, TENANT_A);
  });

  test("sin ONG firmada → lanza (no cae a un contador global)", async () => {
    const { db, requests } = instrumentedTenantDb(TENANT_A);
    resetReqCtx(db);
    reqCtx.noTenant = true;
    await expect(rateLimitWait("lead", "ip-1", "id-1")).rejects.toMatchObject({ name: "TenantResolutionError" });
    expect(requests).toHaveLength(0);
  });
});

describe("rateLimitWait: cuánto hay que esperar", () => {
  test("permite hasta el tope y registra cada intento", async () => {
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    for (let i = 0; i < RATE.doc_web.ip.limit; i++) expect(await rateLimitWait("doc_web", "ip")).toBe(0);
    expect(store).toHaveLength(RATE.doc_web.ip.limit);
  });

  test("al pasarse devuelve los segundos hasta que el intento más viejo salga de la ventana", async () => {
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    const { limit, windowMs } = RATE.doc_web.ip;
    // El más viejo tiene 4 min dentro de una ventana de 5: falta ~1 min.
    seed(TENANT_A, "doc_web", "ip", [4 * 60_000, ...Array(limit - 1).fill(10_000)]);
    const wait = await rateLimitWait("doc_web", "ip");
    expect(windowMs).toBe(5 * 60_000);
    expect(wait).toBeGreaterThan(55);
    expect(wait).toBeLessThanOrEqual(61);
    expect(store).toHaveLength(limit); // el intento bloqueado no se registra: esperar no alarga la espera
  });

  test("la espera máxima de cualquier acción pública es de minutos, no de horas", () => {
    // Única excepción: el tope diario de códigos por WhatsApp (cuesta plata), que es de un día a propósito.
    for (const [kind, cfg] of Object.entries(RATE) as [string, { ip?: { windowMs: number }; identity?: { windowMs: number } }][]) {
      if (kind === "paciente_codigo_dia") continue;
      for (const w of [cfg.ip, cfg.identity]) if (w) expect(w.windowMs).toBeLessThanOrEqual(10 * 60_000);
    }
  });

  test("tope diario de códigos: el 6.º pedido del mismo DNI se frena con espera de horas", async () => {
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    for (let i = 0; i < RATE.paciente_codigo_dia.identity.limit; i++) expect(await rateLimitWait("paciente_codigo_dia", `ip${i}`, "dni")).toBe(0);
    expect(await rateLimitWait("paciente_codigo_dia", "ipX", "dni")).toBeGreaterThan(3600);
  });

  test("otra IP no se ve afectada", async () => {
    resetReqCtx(tenantDb(TENANT_A) as never, TENANT_A);
    for (let i = 0; i < RATE.doc_web.ip.limit; i++) await rateLimitWait("doc_web", "ip");
    expect(await rateLimitWait("doc_web", "otra")).toBe(0);
  });
});
