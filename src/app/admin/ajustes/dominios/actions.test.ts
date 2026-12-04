import { beforeEach, describe, expect, test, vi } from "vitest";

const ONG = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTRA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const h = vi.hoisted(() => ({ role: "presidente", perms: [] as string[], db: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/roles", async () => {
  const { can } = await import("@/lib/auth/permissions");
  return {
    requirePermission: vi.fn(async (p: string) => {
      h.perms.push(p);
      if (!can(h.role as never, p as never)) throw new Error("REDIRECT:/acceso-denegado");
      return { id: "u1", role: h.role, tenantId: ONG, active: true };
    }),
  };
});
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => h.db }));

import { FakeDnsVerifier } from "@/lib/domains/dns";
import { FakeDomainProvider } from "@/lib/domains/fake";
import { memDb } from "@/lib/domains/testing/mem-db";
import { addCustomDomain, defaultDomainDeps } from "@/lib/domains/service";
import { addDomainAction, checkDomainAction, removeDomainAction, setPrimaryDomainAction } from "./actions";
import { domainErrorMessage } from "./messages";

let mem: ReturnType<typeof memDb>;
let provider: FakeDomainProvider;

beforeEach(() => {
  process.env.MIONG_ROOT_DOMAIN = "miong.com.ar";
  process.env.PLATFORM_HOST = "app.miong.com.ar";
  h.role = "presidente";
  h.perms = [];
  mem = memDb();
  h.db = mem.db;
  // en test defaultDomainDeps devuelve el fake de proceso: se le mira el estado a ese mismo objeto
  provider = defaultDomainDeps({ NODE_ENV: "test" }).provider as FakeDomainProvider;
  provider.domains.clear();
  provider.calls.length = 0;
});

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("permiso", () => {
  test.each(["administracion", "tesoreria", "medico", "paciente"])("%s → /acceso-denegado y no se toca nada", async (role) => {
    h.role = role;
    await expect(addDomainAction(form({ hostname: "ong.org" }))).rejects.toThrow("REDIRECT:/acceso-denegado");
    await expect(checkDomainAction(OTRA)).rejects.toThrow("REDIRECT:/acceso-denegado");
    await expect(setPrimaryDomainAction(OTRA)).rejects.toThrow("REDIRECT:/acceso-denegado");
    await expect(removeDomainAction(OTRA)).rejects.toThrow("REDIRECT:/acceso-denegado");
    expect(mem.rows).toEqual([]);
    expect(provider.calls).toEqual([]);
  });

  test("el Presidente pasa y cada action pide 'dominios' antes de todo", async () => {
    expect((await addDomainAction(form({ hostname: "ong.org" }))).ok).toBe(true);
    await checkDomainAction(OTRA);
    await setPrimaryDomainAction(OTRA);
    await removeDomainAction(OTRA);
    expect(h.perms).toEqual(["dominios", "dominios", "dominios", "dominios"]);
  });
});

describe("tenantId solo de la sesión", () => {
  test("tenant_id / tenantId / slug en el form → ignorados; el dominio queda en la ONG de la sesión", async () => {
    const r = await addDomainAction(form({ hostname: "ong.org", tenant_id: OTRA, tenantId: OTRA, slug: "ong-b" }));
    expect(r.ok).toBe(true);
    expect(mem.rows).toHaveLength(1);
    expect(mem.rows[0].tenant_id).toBe(ONG);
  });

  test("alta: devuelve los registros (con el TXT propio una sola vez) y errores con códigos fijos", async () => {
    const r = await addDomainAction(form({ hostname: "ong.org" }));
    expect(r.records?.some((x) => x.type === "TXT" && x.name === "_miong-verify.ong.org" && x.value.startsWith("miong-verify="))).toBe(true);
    expect(await addDomainAction(form({ hostname: "x.miong.com.ar" }))).toEqual({ ok: false, error: "invalido" });
    expect(await addDomainAction(form({}))).toEqual({ ok: false, error: "invalido" });
    await addCustomDomain(OTRA, "ong-b.org", { provider, dns: new FakeDnsVerifier(), db: mem.db });
    mem.rows.find((r) => r.hostname === "ong-b.org")!.status = "verified"; // un pending ajeno se reclama; un verificado no
    expect(await addDomainAction(form({ hostname: "ong-b.org" }))).toEqual({ ok: false, error: "ya_existe" });
  });
});

describe("domainId de otra ONG", () => {
  test("cada action → no_encontrado y la otra ONG queda intacta", async () => {
    // fila de OTRA, cargada con el servicio y el mismo fake
    const added = await addCustomDomain(OTRA, "ong-b.org", { provider, dns: new FakeDnsVerifier(), db: mem.db });
    if (!added.ok) throw new Error();
    mem.rows[0].status = "verified";
    mem.rows[0].verified_at = "2026-01-01T00:00:00Z";
    const before = JSON.stringify(mem.rows);
    provider.calls.length = 0;
    for (const res of [await checkDomainAction(added.domainId), await setPrimaryDomainAction(added.domainId), await removeDomainAction(added.domainId)]) {
      expect(res).toEqual({ ok: false, error: "no_encontrado" });
    }
    expect(mem.rpcCalls).toEqual([]);
    expect(provider.calls).toEqual([]);
    expect(JSON.stringify(mem.rows)).toBe(before);
  });

  test("un id que no es UUID → no_encontrado sin llegar a la base", async () => {
    expect(await checkDomainAction("x' or 1=1")).toEqual({ ok: false, error: "no_encontrado" });
    expect(await removeDomainAction("")).toEqual({ ok: false, error: "no_encontrado" });
  });
});

describe("copy es-AR", () => {
  test("mensajes claros y genéricos", () => {
    expect(domainErrorMessage("ya_existe")).toMatch(/no está disponible/);
    expect(domainErrorMessage("ya_existe")).not.toMatch(/otra ONG/i);
    expect(domainErrorMessage("loquesea")).toBe("No pudimos completar la acción. Probá de nuevo.");
  });
});
