import { createClient } from "@supabase/supabase-js";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createHostCache } from "@/lib/tenant/host-cache";
import type { HostConfig } from "@/lib/tenant/host";
import { resolveHost } from "@/lib/tenant/lookup";
import type { Database } from "@/types/database.types";
import { RESERVED_SLUGS } from "@/lib/tenant/slugs";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey, PLATFORM_TABLES } from "./guard";
import { localEnv, restAs, signTenantServiceJwt, type RestResult } from "./rest";

vi.mock("server-only", () => ({})); // lookup.ts es server-only; acá corre en Node

// Task 2 de la Fase 3 (migración 0038): slugs válidos, redirecciones de slug (12 meses) y estado de dominios.

const T = 240_000;
const TGG = "00000000-0000-4000-8000-000000000001";
const PLATFORM_TENANT = "00000000-0000-4000-8000-0000000000ff";
let db: Client;
let seeded: Seeded;

/** Corre `fn` dentro de una transacción que siempre se revierte. */
async function inTx<T>(fn: () => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    return await fn();
  } finally {
    await db.query("rollback");
  }
}

const setSlug = (slug: string, id: string) => db.query("update public.tenants set slug = $1 where id = $2", [slug, id]);
const redirectOf = async (slug: string) =>
  (await db.query("select tenant_id from public.tenant_slug_redirects where old_slug = $1", [slug])).rows[0]?.tenant_id ?? null;

async function addDomain(tenantId: string, hostname: string, verified: boolean): Promise<string> {
  const { rows } = await db.query(
    "insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at) values ($1, $2, 'custom', $3, $4) returning id",
    [tenantId, hostname, verified ? "verified" : "pending", verified ? new Date() : null],
  );
  return rows[0].id;
}
const primaries = async (tenantId: string) =>
  (await db.query("select hostname from public.tenant_domains where tenant_id = $1 and is_primary order by 1", [tenantId])).rows.map((r) => r.hostname);

/** Sin acceso: 401/403, o 0 filas sin error de datos. */
const noAccess = (r: RestResult) => r.status === 401 || r.status === 403 || (r.status === 404 && r.rows.length === 0);

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
}, T);

afterAll(async () => {
  await db?.end();
  await cleanupTenants();
}, T);

describe("is_reserved_slug", () => {
  test("misma lista que RESERVED_SLUGS y nada más", async () => {
    for (const s of RESERVED_SLUGS) expect((await db.query("select public.is_reserved_slug($1) as r", [s])).rows[0].r, s).toBe(true);
    for (const s of ["ong-a", "the-green-god", "administracion"]) {
      expect((await db.query("select public.is_reserved_slug($1) as r", [s])).rows[0].r, s).toBe(false);
    }
  });

  test("immutable, invoker y con search_path fijo", async () => {
    const { rows } = await db.query(
      "select provolatile, prosecdef, proconfig from pg_proc where oid = 'public.is_reserved_slug(text)'::regprocedure",
    );
    expect(rows[0]).toEqual({ provolatile: "i", prosecdef: false, proconfig: ["search_path=public, pg_temp"] });
  });
});

describe("tenants_slug_ck", () => {
  test("rechaza reservado, doble guion y mayúsculas", async () => {
    for (const s of ["admin", "a--b", "Abc", "plataforma", "-ab", "ab"]) {
      await inTx(async () => {
        await expect(setSlug(s, TENANTS.A.id), s).rejects.toThrow(/tenants_slug_ck/);
      });
    }
  });

  test("acepta slugs válidos y el de TGG", async () => {
    await inTx(async () => {
      await setSlug("ong-a-2", TENANTS.A.id);
    });
    const { rows } = await db.query("select slug from public.tenants where id = $1", [TGG]);
    expect(rows[0].slug).toBe("the-green-god");
  });

  test("`_platform` sigue siendo la única excepción (solo su fila)", async () => {
    const { rows } = await db.query("select slug from public.tenants where id = $1", [PLATFORM_TENANT]);
    expect(rows[0].slug).toBe("_platform");
    await inTx(async () => {
      await expect(setSlug("_otra", TENANTS.A.id)).rejects.toThrow(/tenants_slug_ck/);
    });
    await inTx(async () => {
      await expect(
        db.query("insert into public.tenants (id, slug, name) values (gen_random_uuid(), '_platform', 'x')"),
      ).rejects.toThrow(/tenants_slug_ck/);
    });
  });
});

describe("redirecciones de slug", () => {
  test("cambio de slug deja redirección y bloquea el viejo 12 meses para otra ONG", async () => {
    await inTx(async () => {
      await setSlug("ong-a-nueva", TENANTS.A.id);
      expect(await redirectOf(TENANTS.A.slug)).toBe(TENANTS.A.id);
      await db.query("savepoint s");
      await expect(setSlug(TENANTS.A.slug, TENANTS.B.id)).rejects.toThrow(/slug_reservado/);
      await db.query("rollback to savepoint s");
      // tampoco una ONG nueva
      await expect(
        db.query("insert into public.tenants (id, slug, name) values (gen_random_uuid(), $1, 'Nueva')", [TENANTS.A.slug]),
      ).rejects.toThrow(/slug_reservado/);
    });
  });

  test("la misma ONG puede volver a su slug viejo", async () => {
    await inTx(async () => {
      await setSlug("ong-a-nueva", TENANTS.A.id);
      await setSlug(TENANTS.A.slug, TENANTS.A.id);
      const { rows } = await db.query("select slug from public.tenants where id = $1", [TENANTS.A.id]);
      expect(rows[0].slug).toBe(TENANTS.A.slug);
      // el slug vivo no queda como redirección; el que dejó sí
      expect(await redirectOf(TENANTS.A.slug)).toBeNull();
      expect(await redirectOf("ong-a-nueva")).toBe(TENANTS.A.id);
    });
  });

  test("pasados 12 meses otra ONG puede tomarlo y la redirección se borra", async () => {
    await inTx(async () => {
      await setSlug("ong-a-nueva", TENANTS.A.id);
      await db.query("update public.tenant_slug_redirects set created_at = now() - interval '12 months 1 day' where old_slug = $1", [TENANTS.A.slug]);
      await setSlug(TENANTS.A.slug, TENANTS.B.id);
      expect(await redirectOf(TENANTS.A.slug)).toBeNull();
      expect(await redirectOf(TENANTS.B.slug)).toBe(TENANTS.B.id);
    });
  });

  test("un update que no cambia el slug no deja redirección", async () => {
    await inTx(async () => {
      await db.query("update public.tenants set name = name || ' x', slug = slug where id = $1", [TENANTS.A.id]);
      expect(await redirectOf(TENANTS.A.slug)).toBeNull();
    });
  });
});

describe("tenant_domains: estado", () => {
  test("columnas nuevas con sus defaults", async () => {
    await inTx(async () => {
      const { rows } = await db.query(
        "insert into public.tenant_domains (tenant_id, hostname, kind) values ($1, 'a.example.test', 'custom') returning status, verify_token_hash, dns_records, last_checked_at, updated_at",
        [TENANTS.A.id],
      );
      expect(rows[0]).toMatchObject({ status: "pending", verify_token_hash: null, dns_records: [], last_checked_at: null });
      expect(rows[0].updated_at).toBeInstanceOf(Date);
    });
  });

  test("status fuera de la lista se rechaza", async () => {
    await inTx(async () => {
      await expect(
        db.query("insert into public.tenant_domains (tenant_id, hostname, kind, status) values ($1, 'b.example.test', 'custom', 'ok')", [TENANTS.A.id]),
      ).rejects.toThrow(/check/);
    });
  });

  test("verified_at no nulo ⇔ status verified o misconfigured", async () => {
    const bad: [string, boolean][] = [["pending", true], ["error", true], ["verified", false], ["misconfigured", false]];
    for (const [status, verified] of bad) {
      await inTx(async () => {
        await expect(
          db.query("insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at) values ($1, 'c.example.test', 'custom', $2, $3)", [
            TENANTS.A.id,
            status,
            verified ? new Date() : null,
          ]),
          `${status}/${verified}`,
        ).rejects.toThrow(/tenant_domains_verified_status_ck/);
      });
    }
    const good: [string, boolean][] = [["pending", false], ["error", false], ["verified", true], ["misconfigured", true]];
    for (const [status, verified] of good) {
      await inTx(async () => {
        await db.query("insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at) values ($1, 'c.example.test', 'custom', $2, $3)", [
          TENANTS.A.id,
          status,
          verified ? new Date() : null,
        ]);
      });
    }
  });
});

describe("tenant_domains: primario verificado y hostname", () => {
  const ins = (hostname: string, isPrimary: boolean, verified: boolean) =>
    db.query(
      "insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at, is_primary) values ($1, $2, 'custom', $3, $4, $5) returning id",
      [TENANTS.A.id, hostname, verified ? "verified" : "pending", verified ? new Date() : null, isPrimary],
    );

  test("insert de un primario sin verificar → error", async () => {
    await inTx(async () => {
      await expect(ins("p1.example.test", true, false)).rejects.toThrow(/tenant_domains_primary_verified_ck/);
    });
  });

  test("update a primario de un dominio sin verificar → error", async () => {
    await inTx(async () => {
      const id = (await ins("p2.example.test", false, false)).rows[0].id;
      await expect(db.query("update public.tenant_domains set is_primary = true where id = $1", [id])).rejects.toThrow(
        /tenant_domains_primary_verified_ck/,
      );
    });
  });

  test("quitarle la verificación a un primario sin sacarle is_primary → error", async () => {
    await inTx(async () => {
      const id = (await ins("p3.example.test", true, true)).rows[0].id;
      await expect(
        db.query("update public.tenant_domains set verified_at = null, status = 'pending' where id = $1", [id]),
      ).rejects.toThrow(/tenant_domains_primary_verified_ck/);
    });
  });

  test("caso feliz: primario verificado; y se le puede quitar la verificación si deja de ser primario", async () => {
    await inTx(async () => {
      const id = (await ins("p4.example.test", true, true)).rows[0].id;
      expect(await primaries(TENANTS.A.id)).toEqual(["p4.example.test"]);
      await db.query("update public.tenant_domains set verified_at = null, status = 'pending', is_primary = false where id = $1", [id]);
    });
  });

  test.each(["a.example.test:3000", "a.example.test/x", "a .example.test", "a.example.test.", "a.example.test\t"])(
    "hostname inválido %j → error",
    async (h) => {
      await inTx(async () => {
        await expect(ins(h, false, false)).rejects.toThrow(/tenant_domains_hostname_ck/);
      });
    },
  );
});

describe("set_primary_domain", () => {
  test("un solo primario y no acepta dominios sin verificar", async () => {
    await inTx(async () => {
      const d1 = await addDomain(TENANTS.A.id, "uno.example.test", true);
      const d2 = await addDomain(TENANTS.A.id, "dos.example.test", true);
      const pending = await addDomain(TENANTS.A.id, "tres.example.test", false);
      const b1 = await addDomain(TENANTS.B.id, "b.example.test", true);
      await db.query("select public.set_primary_domain($1)", [b1]);

      await db.query("select public.set_primary_domain($1)", [d1]);
      expect(await primaries(TENANTS.A.id)).toEqual(["uno.example.test"]);
      await db.query("select public.set_primary_domain($1)", [d2]);
      expect(await primaries(TENANTS.A.id)).toEqual(["dos.example.test"]);
      await db.query("select public.set_primary_domain($1)", [d2]); // idempotente
      expect(await primaries(TENANTS.A.id)).toEqual(["dos.example.test"]);
      // la otra ONG no se toca
      expect(await primaries(TENANTS.B.id)).toEqual(["b.example.test"]);

      await db.query("savepoint s");
      await expect(db.query("select public.set_primary_domain($1)", [pending])).rejects.toThrow(/dominio_no_verificado/);
      await db.query("rollback to savepoint s");
      expect(await primaries(TENANTS.A.id)).toEqual(["dos.example.test"]);
      await expect(db.query("select public.set_primary_domain(gen_random_uuid())")).rejects.toThrow(/dominio_no_encontrado/);
    });
  });

  test("security definer con search_path fijo", async () => {
    const { rows } = await db.query(
      "select prosecdef, proconfig from pg_proc where oid = 'public.set_primary_domain(uuid)'::regprocedure",
    );
    expect(rows[0]).toEqual({ prosecdef: true, proconfig: ["search_path=public, pg_temp"] });
  });
});

describe("permisos", () => {
  test("tenant_slug_redirects y set_primary_domain: sin acceso para authenticated, anon y tenant_service", async () => {
    const clients = {
      authenticated: asUser(seeded, "A", "presidente"),
      anon: restAs(null),
      tenant_service: restAs(signTenantServiceJwt(TENANTS.A.id)),
    };
    const { rows } = await db.query(
      "insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at) values ($1, 'perm.example.test', 'custom', 'verified', now()) returning id",
      [TENANTS.A.id],
    );
    const domainId = rows[0].id;
    try {
      for (const [name, api] of Object.entries(clients)) {
        expect(noAccess(await api.select("tenant_slug_redirects")), `${name} select`).toBe(true);
        expect(noAccess(await api.insert("tenant_slug_redirects", { old_slug: "robado", tenant_id: TENANTS.A.id })), `${name} insert`).toBe(true);
        expect(noAccess(await api.rpc("set_primary_domain", { p_domain_id: domainId })), `${name} rpc`).toBe(true);
        expect(noAccess(await api.rpc("is_reserved_slug", { p: "admin" })), `${name} is_reserved_slug`).toBe(true);
      }
      expect(await primaries(TENANTS.A.id)).toEqual([]);
      expect(await redirectOf("robado")).toBeNull();
    } finally {
      await db.query("delete from public.tenant_domains where id = $1", [domainId]);
    }
  });

  test("privilegios en el catálogo: solo service_role", async () => {
    const { rows } = await db.query(`
      select r as role,
             has_table_privilege(r, 'public.tenant_slug_redirects', 'select,insert,update,delete,truncate,references,trigger') as tbl,
             has_function_privilege(r, 'public.set_primary_domain(uuid)', 'execute') as spd,
             has_function_privilege(r, 'public.is_reserved_slug(text)', 'execute') as irs,
             has_function_privilege(r, 'public.tenants_slug_change()', 'execute') as trg
      from unnest(array['anon', 'authenticated', 'tenant_service', 'service_role']) r order by 1`);
    expect(rows).toEqual([
      { role: "anon", tbl: false, spd: false, irs: false, trg: false },
      { role: "authenticated", tbl: false, spd: false, irs: false, trg: false },
      { role: "service_role", tbl: true, spd: true, irs: true, trg: false },
      { role: "tenant_service", tbl: false, spd: false, irs: false, trg: false },
    ]);
  });

  test("tenant_slug_redirects es tabla de plataforma con RLS forzada y la guardia no reporta nada de 0038", async () => {
    expect(PLATFORM_TABLES).toContain("tenant_slug_redirects");
    const { rows } = await db.query(
      "select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.tenant_slug_redirects'::regclass",
    );
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    expect(keys.filter((k) => /tenant_slug_redirects|set_primary_domain|is_reserved_slug|tenants_slug_change/.test(k))).toEqual([]);
  });
});

describe("resolveHost (Task 3)", () => {
  const cfg: HostConfig = { rootDomain: "miong.com.ar", platformHost: "app.miong.com.ar", devTenantSlug: null, production: true };
  const resolve = (host: string) => {
    const env = localEnv();
    const client = createClient<Database>(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    // caché propia por llamada: cada caso consulta la base de verdad
    return resolveHost(host, cfg, { cache: createHostCache({ ttlMs: 30_000, negativeTtlMs: 5_000, maxEntries: 10 }), client });
  };
  const hosts = ["b-propio.resolve.test", "b-pendiente.resolve.test", "c-propio.resolve.test"];

  beforeAll(async () => {
    await addDomain(TENANTS.B.id, hosts[0], true);
    await addDomain(TENANTS.B.id, hosts[1], false);
    await addDomain(TENANTS.C.id, hosts[2], true);
  }, T);
  afterAll(async () => {
    await db.query("delete from public.tenant_domains where hostname = any($1)", [hosts]);
    await db.query("delete from public.tenant_slug_redirects where old_slug = 'ong-vieja'");
  }, T);

  test("subdominio de A → A; dominio propio verificado de B → B", async () => {
    await expect(resolve("ong-a.miong.com.ar")).resolves.toMatchObject({ kind: "tenant", tenant: { id: TENANTS.A.id, slug: "ong-a" } });
    await expect(resolve(hosts[0])).resolves.toMatchObject({ kind: "tenant", tenant: { id: TENANTS.B.id, host: hosts[0] } });
  });

  test("dominio propio sin verificar → not_found", async () => {
    await expect(resolve(hosts[1])).resolves.toEqual({ kind: "not_found" });
  });

  test("ONG C (suspendida) → inactive (página de servicio no disponible) por subdominio y por dominio, nunca tenant", async () => {
    await expect(resolve("ong-c.miong.com.ar")).resolves.toMatchObject({ kind: "inactive", tenant: { id: TENANTS.C.id, slug: "ong-c" } });
    await expect(resolve(hosts[2])).resolves.toMatchObject({ kind: "inactive", tenant: { id: TENANTS.C.id, host: hosts[2] } });
  });

  test("slug viejo → redirect al slug actual (sin path: lo agrega el proxy)", async () => {
    await db.query("insert into public.tenant_slug_redirects (old_slug, tenant_id) values ('ong-vieja', $1)", [TENANTS.A.id]);
    await expect(resolve("ong-vieja.miong.com.ar")).resolves.toEqual({ kind: "redirect", location: "https://ong-a.miong.com.ar" });
  });

  test("dominio propio VERIFICADO del tenant _platform → not_found", async () => {
    const h = "plataforma-propio.resolve.test";
    await addDomain(PLATFORM_TENANT, h, true);
    try {
      await expect(resolve(h)).resolves.toEqual({ kind: "not_found" });
    } finally {
      await db.query("delete from public.tenant_domains where hostname = $1", [h]);
    }
  });

  test("host del tenant _platform por subdominio → not_found", async () => {
    const { rows } = await db.query("select slug from public.tenants where id = $1", [PLATFORM_TENANT]);
    await expect(resolve(`${rows[0].slug}.miong.com.ar`)).resolves.toEqual({ kind: "not_found" });
  });
});
