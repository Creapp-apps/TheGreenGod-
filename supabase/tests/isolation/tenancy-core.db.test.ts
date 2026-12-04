import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { restAs } from "./rest";
import { asUser, cleanupTenants, onlyTgg, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";

const TGG = "00000000-0000-4000-8000-000000000001";
const PLATFORM = ["tenants", "tenant_domains", "tenant_counters"];

let db: Client;
let seeded: Seeded;

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
}, 120_000);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

/** Ejecuta `select current_tenant_id()` dentro de una transacción con los claims simulados. */
async function tenantFor(claims: object | null): Promise<string | null> {
  await db.query("begin");
  try {
    if (claims !== null) await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const { rows } = await db.query("select public.current_tenant_id() as t");
    return rows[0].t;
  } finally {
    await db.query("rollback");
  }
}

describe("tenants", () => {
  test("existe la ONG de TGG con UUID fijo y activa", async () => {
    const { rows } = await db.query("select slug, name, status from public.tenants where id = $1", [TGG]);
    expect(rows).toEqual([{ slug: "the-green-god", name: "The Green God", status: "active" }]);
  });

  test.each(["AB", "-x-", "a", "UPPER-case", "a b c", "x".repeat(41)])("slug inválido %j viola el check", async (slug) => {
    await expect(db.query("insert into public.tenants (slug, name) values ($1, 'x')", [slug])).rejects.toThrow(/check|violates/i);
  });

  test("status por defecto es provisioning", async () => {
    await db.query("begin");
    try {
      const { rows } = await db.query("insert into public.tenants (slug, name) values ('zz-prov', 'x') returning status");
      expect(rows[0].status).toBe("provisioning");
    } finally {
      await db.query("rollback");
    }
  });

  test("hostname debe estar en minúsculas y solo un dominio primario por ONG", async () => {
    await db.query("begin");
    try {
      await expect(
        db.query("insert into public.tenant_domains (tenant_id, hostname, kind) values ($1, 'Foo.com', 'custom')", [TENANTS.A.id]),
      ).rejects.toThrow(/check|violates/i);
    } finally {
      await db.query("rollback");
    }
    // desde 0038 un primario tiene que estar verificado (tenant_domains_primary_verified_ck)
    await db.query("begin");
    try {
      await db.query("insert into public.tenant_domains (tenant_id, hostname, kind, is_primary, status, verified_at) values ($1, 'a1.test', 'custom', true, 'verified', now())", [TENANTS.A.id]);
      await expect(
        db.query("insert into public.tenant_domains (tenant_id, hostname, kind, is_primary, status, verified_at) values ($1, 'a2.test', 'custom', true, 'verified', now())", [TENANTS.A.id]),
      ).rejects.toThrow(/duplicate|unique/i);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("current_tenant_id()", () => {
  test("app_metadata.tenant_id de ONG activa", async () => {
    expect(await tenantFor({ role: "authenticated", app_metadata: { tenant_id: TENANTS.A.id } })).toBe(TENANTS.A.id);
  });
  test("user_metadata.tenant_id nunca se usa", async () => {
    expect(await tenantFor({ role: "authenticated", user_metadata: { tenant_id: TENANTS.A.id } })).toBeNull();
  });
  test("claim de primer nivel con role authenticated se ignora", async () => {
    expect(await tenantFor({ role: "authenticated", tenant_id: TENANTS.A.id })).toBeNull();
  });
  test("tenant_service usa el claim de primer nivel", async () => {
    expect(await tenantFor({ role: "tenant_service", tenant_id: TENANTS.A.id })).toBe(TENANTS.A.id);
  });
  test("tenant_service ignora app_metadata", async () => {
    expect(await tenantFor({ role: "tenant_service", app_metadata: { tenant_id: TENANTS.A.id } })).toBeNull();
  });
  test("ONG suspendida devuelve null", async () => {
    expect(await tenantFor({ role: "authenticated", app_metadata: { tenant_id: TENANTS.C.id } })).toBeNull();
    expect(await tenantFor({ role: "tenant_service", tenant_id: TENANTS.C.id })).toBeNull();
  });
  test("ONG inexistente, valor no uuid o sin claims devuelve null", async () => {
    expect(await tenantFor({ role: "authenticated", app_metadata: { tenant_id: "99999999-9999-4999-8999-999999999999" } })).toBeNull();
    expect(await tenantFor({ role: "authenticated", app_metadata: { tenant_id: "no-es-uuid" } })).toBeNull();
    expect(await tenantFor({ role: "authenticated", app_metadata: {} })).toBeNull();
    expect(await tenantFor(null)).toBeNull();
  });

  test("vía API real: usuario de ONG activa ve su tenant, el de ONG suspendida null", async () => {
    const a = await asUser(seeded, "A", "presidente").rpc("current_tenant_id", {});
    expect(a.status).toBe(200);
    expect(a.rows).toEqual([TENANTS.A.id]);
    const c = await asUser(seeded, "C", "presidente").rpc("current_tenant_id", {});
    expect(c.rows).toEqual([]); // PostgREST: escalar null = cuerpo vacío
  });
});

describe("tablas de plataforma", () => {
  test.each(PLATFORM)("anon y authenticated no pueden leer %s", async (table) => {
    for (const role of ["anon", "authenticated"]) {
      await db.query("begin");
      try {
        await db.query(`set local role ${role}`);
        await expect(db.query(`select * from public.${table}`)).rejects.toThrow(/permission denied/i);
      } finally {
        await db.query("rollback");
      }
    }
  });

  test("por la API REST tampoco", async () => {
    const r = await asUser(seeded, "A", "presidente").select("tenants");
    expect([401, 403]).toContain(r.status);
  });

  test("RLS habilitada y forzada", async () => {
    const { rows } = await db.query(
      "select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname = any($1)",
      [PLATFORM],
    );
    expect(rows).toHaveLength(3);
    for (const r of rows) expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]);
  });

  test("la guardia no reporta las tres tablas", async () => {
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    for (const t of PLATFORM) expect(keys.filter((k) => k.endsWith(`public.${t}`))).toEqual([]);
  });

  test("las funciones nuevas no son ejecutables por anon", async () => {
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    for (const f of ["tenant_is_active", "current_tenant_id", "forbid_tenant_change", "tenant_default_fallback", "next_tenant_counter"]) {
      expect(keys).not.toContain(`anon_privilege:public.${f}`);
    }
  });
});

describe("next_tenant_counter", () => {
  async function counter(tenant: string, key: string): Promise<number> {
    const c = await getDb();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", app_metadata: { tenant_id: tenant } })]);
      const { rows } = await c.query("select public.next_tenant_counter($1) as v", [key]);
      await c.query("commit");
      return Number(rows[0].v);
    } finally {
      await c.end();
    }
  }

  test("10 llamadas concurrentes por ONG devuelven 1..10 sin repetir", async () => {
    const [a, b] = await Promise.all([
      Promise.all(Array.from({ length: 10 }, () => counter(TENANTS.A.id, "k"))),
      Promise.all(Array.from({ length: 10 }, () => counter(TENANTS.B.id, "k"))),
    ]);
    const seq = Array.from({ length: 10 }, (_, i) => i + 1);
    expect([...a].sort((x, y) => x - y)).toEqual(seq);
    expect([...b].sort((x, y) => x - y)).toEqual(seq);
  });

  test("sin tenant da error", async () => {
    await expect(db.query("select public.next_tenant_counter('k')")).rejects.toThrow(/tenant/i);
  });

  // Desde 0034 la API no la expone: authenticated no tiene EXECUTE (la app no la usa; los tickets salen del trigger).
  test("vía API real: un usuario autenticado no puede llamarla (0034) y no consume el contador", async () => {
    const r = await asUser(seeded, "A", "presidente").rpc("next_tenant_counter", { p_key: "api" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.error ?? r.rows)).toMatch(/permission denied/i);
    const { rows } = await db.query("select tenant_id, value from public.tenant_counters where key = 'api'");
    expect(rows).toEqual([]);
  });

  test("anon no puede ejecutarla", async () => {
    const r = await restAs(null).rpc("next_tenant_counter", { p_key: "x" });
    expect([401, 403]).toContain(r.status);
  });
});

describe("triggers auxiliares", () => {
  test("forbid_tenant_change y tenant_default_fallback", async () => {
    await db.query("begin");
    try {
      await db.query("create temp table zz_t (id int, tenant_id uuid) on commit drop");
      await db.query("create trigger a before update on zz_t for each row execute function public.forbid_tenant_change()");
      await db.query("create trigger b before insert on zz_t for each row execute function public.tenant_default_fallback()");
      // varias ONG activas y sin claim: debe exigir tenant
      await db.query("savepoint s1");
      await expect(db.query("insert into zz_t (id) values (1)")).rejects.toThrow(/tenant_id requerido/);
      await db.query("rollback to savepoint s1");
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", app_metadata: { tenant_id: TENANTS.A.id } })]);
      await db.query("insert into zz_t (id) values (2)");
      const { rows } = await db.query("select tenant_id from zz_t where id = 2");
      expect(rows[0].tenant_id).toBe(TENANTS.A.id);
      await expect(db.query("update zz_t set tenant_id = $1 where id = 2", [TENANTS.B.id])).rejects.toThrow(/no se puede modificar/);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("fallback bajo roles reales", () => {
  const claims = JSON.stringify({ role: "authenticated" }); // sin app_metadata

  /**
   * one: TGG es la única ONG no cancelada. two: A y B activas. provisioning / suspended: TGG activa + una
   * segunda ONG en ese estado (desde 0034 cuenta como segunda ONG: el fallback ya no elige TGG).
   */
  async function insertAs(role: "authenticated" | "anon", activeCount: "one" | "two" | "provisioning" | "suspended"): Promise<string | Error> {
    await db.query("begin");
    try {
      await db.query("create temp table zz_f (id int, tenant_id uuid) on commit drop");
      await db.query("grant all on zz_f to anon, authenticated");
      await db.query("create trigger b before insert on zz_f for each row execute function public.tenant_default_fallback()");
      if (activeCount !== "two") await onlyTgg(db);
      if (activeCount === "provisioning" || activeCount === "suspended") {
        await db.query("update public.tenants set status = $2 where id = $1", [TENANTS.C.id, activeCount]);
      }
      await db.query("select set_config('request.jwt.claims', $1, true)", [claims]);
      await db.query(`set local role ${role}`);
      try {
        const { rows } = await db.query("insert into zz_f (id) values (1) returning tenant_id");
        return rows[0].tenant_id;
      } catch (e) {
        return e as Error;
      }
    } finally {
      await db.query("rollback");
    }
  }

  test.each(["authenticated", "anon"] as const)("%s con una sola ONG activa: usa la única", async (role) => {
    expect(await insertAs(role, "one")).toBe(TGG);
  });

  test.each(["authenticated", "anon"] as const)("%s con dos ONG activas: tenant_id requerido", async (role) => {
    const r = await insertAs(role, "two");
    expect(r).toBeInstanceOf(Error);
    expect((r as Error).message).toMatch(/tenant_id requerido/);
  });

  // 0034: una segunda ONG en provisioning o suspendida ya no deja a TGG como "única": falla cerrado.
  test.each([
    ["authenticated", "provisioning"],
    ["anon", "provisioning"],
    ["authenticated", "suspended"],
    ["anon", "suspended"],
  ] as const)("%s con TGG activa y otra ONG en %s: tenant_id requerido (no cae en TGG)", async (role, state) => {
    const r = await insertAs(role, state);
    expect(r).toBeInstanceOf(Error);
    expect((r as Error).message).toMatch(/tenant_id requerido/);
  });

  test("sole_active_tenant: TGG solo si es la única ONG no cancelada", async () => {
    await db.query("begin");
    try {
      const sole = async () => (await db.query("select public.sole_active_tenant() as t")).rows[0].t;
      expect(await sole()).toBeNull(); // A y B activas, C suspendida
      await onlyTgg(db);
      expect(await sole()).toBe(TGG);
      await db.query("update public.tenants set status = 'provisioning' where id = $1", [TENANTS.C.id]);
      expect(await sole()).toBeNull();
      await db.query("update public.tenants set status = 'suspended' where id = $1", [TENANTS.C.id]);
      expect(await sole()).toBeNull();
      await db.query("update public.tenants set status = 'cancelled' where id = $1", [TENANTS.C.id]);
      expect(await sole()).toBe(TGG);
      await db.query("update public.tenants set status = 'suspended' where id = $1", [TGG]);
      expect(await sole()).toBeNull(); // TGG suspendida: no hay a quién asignar
    } finally {
      await db.query("rollback");
    }
  });
});

describe("privilegios de ejecución", () => {
  async function canExecute(role: string, sig: string): Promise<boolean> {
    const { rows } = await db.query("select has_function_privilege($1, $2, 'execute') as ok", [role, sig]);
    return rows[0].ok;
  }
  test.each(["forbid_tenant_change()", "tenant_default_fallback()"])("authenticated no ejecuta %s", async (sig) => {
    expect(await canExecute("authenticated", `public.${sig}`)).toBe(false);
  });
  test.each(["current_tenant_id()", "tenant_is_active(uuid)", "next_tenant_counter(text)", "sole_active_tenant()"])("anon no ejecuta %s", async (sig) => {
    expect(await canExecute("anon", `public.${sig}`)).toBe(false);
  });
  test("sole_active_tenant(): desde 0036 solo service_role (authenticated no; la llama el trigger definer)", async () => {
    expect(await canExecute("authenticated", "public.sole_active_tenant()")).toBe(false);
    expect(await canExecute("service_role", "public.sole_active_tenant()")).toBe(true);
  });
  test("next_tenant_counter(text): desde 0034 solo service_role (authenticated no)", async () => {
    expect(await canExecute("authenticated", "public.next_tenant_counter(text)")).toBe(false);
    expect(await canExecute("service_role", "public.next_tenant_counter(text)")).toBe(true);
  });
  test("0034: una función nueva de postgres en public no queda ejecutable por authenticated por defecto", async () => {
    await db.query("begin");
    try {
      await db.query("create function public.zz_default_priv() returns int language sql as $$ select 1 $$");
      expect(await canExecute("authenticated", "public.zz_default_priv()")).toBe(false);
      expect(await canExecute("anon", "public.zz_default_priv()")).toBe(false);
      expect(await canExecute("service_role", "public.zz_default_priv()")).toBe(true);
    } finally {
      await db.query("rollback");
    }
  });
  test("authenticated no escribe tenant_counters", async () => {
    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await expect(db.query("insert into public.tenant_counters (tenant_id, key) values ($1, 'x')", [TENANTS.A.id])).rejects.toThrow(/permission denied/i);
    } finally {
      await db.query("rollback");
    }
  });
});
