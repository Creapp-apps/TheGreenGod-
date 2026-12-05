import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey, PLATFORM_TABLES } from "./guard";
import { localEnv, restAs, signTenantServiceJwt, type RestResult } from "./rest";

// Task 2 de la Fase 5 (migración 0046): tenant_integrations es tabla de plataforma (solo service_role).

const T = 240_000;
let db: Client;
let seeded: Seeded;

const noAccess = (r: RestResult) => r.status === 401 || r.status === 403 || (r.status === 404 && r.rows.length === 0);

async function inTx<R>(fn: () => Promise<R>): Promise<R> {
  await db.query("begin");
  try {
    return await fn();
  } finally {
    await db.query("rollback");
  }
}
const ins = (tenant: string, provider: string, ids: object = {}) =>
  db.query(
    "insert into public.tenant_integrations (tenant_id, provider, public_identifiers) values ($1, $2, $3::jsonb) returning *",
    [tenant, provider, JSON.stringify(ids)],
  );

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
}, T);

afterAll(async () => {
  await db?.query("delete from public.tenant_integrations where tenant_id = any($1::uuid[])", [[TENANTS.A.id, TENANTS.B.id, TENANTS.C.id]]).catch(() => {});
  await db?.end();
  await cleanupTenants();
}, T);

describe("tenant_integrations: permisos", () => {
  test("anon, authenticated y tenant_service no pueden select/insert/update/delete", async () => {
    const { rows } = await db.query(
      "insert into public.tenant_integrations (tenant_id, provider) values ($1, 'meta') returning id",
      [TENANTS.A.id],
    );
    try {
      const clients = {
        authenticated: asUser(seeded, "A", "presidente"),
        anon: restAs(null),
        tenant_service: restAs(signTenantServiceJwt(TENANTS.A.id)),
      };
      for (const [name, api] of Object.entries(clients)) {
        expect(noAccess(await api.select("tenant_integrations")), `${name} select`).toBe(true);
        expect(noAccess(await api.insert("tenant_integrations", { tenant_id: TENANTS.A.id, provider: "whatsapp" })), `${name} insert`).toBe(true);
        expect(noAccess(await api.update("tenant_integrations", `id=eq.${rows[0].id}`, { status: "connected" })), `${name} update`).toBe(true);
        expect(noAccess(await api.remove("tenant_integrations", `id=eq.${rows[0].id}`)), `${name} delete`).toBe(true);
      }
      expect((await db.query("select status from public.tenant_integrations where id = $1", [rows[0].id])).rows[0].status).toBe("disconnected");
    } finally {
      await db.query("delete from public.tenant_integrations where id = $1", [rows[0].id]);
    }
  });

  test("privilegios en el catálogo: solo service_role", async () => {
    const { rows } = await db.query(`
      select r as role, has_table_privilege(r, 'public.tenant_integrations', 'select,insert,update,delete,truncate,references,trigger') as tbl
      from unnest(array['anon', 'authenticated', 'tenant_service', 'service_role']) r order by 1`);
    expect(rows).toEqual([
      { role: "anon", tbl: false },
      { role: "authenticated", tbl: false },
      { role: "service_role", tbl: true },
      { role: "tenant_service", tbl: false },
    ]);
  });

  test("service_role inserta y lee", async () => {
    const env = localEnv();
    const api = restAs(env.SERVICE_ROLE_KEY);
    const r = await api.insert("tenant_integrations", { tenant_id: TENANTS.A.id, provider: "instagram" });
    try {
      expect(r.status).toBe(201);
      const s = await api.select("tenant_integrations", `tenant_id=eq.${TENANTS.A.id}&provider=eq.instagram`);
      expect(s.rows).toHaveLength(1);
    } finally {
      await db.query("delete from public.tenant_integrations where tenant_id = $1", [TENANTS.A.id]);
    }
  });

  test("RLS está activada y forzada; la tabla es de plataforma y la guardia no reporta nada", async () => {
    const { rows } = await db.query("select relrowsecurity, relforcerowsecurity from pg_class where oid = 'public.tenant_integrations'::regclass");
    expect(rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    expect(PLATFORM_TABLES).toContain("tenant_integrations");
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    expect(keys.filter((k) => /tenant_integrations/.test(k))).toEqual([]);
  });
});

describe("tenant_integrations: reglas", () => {
  test("dos ONG no pueden registrar el mismo phone_number_id; la misma ONG sí puede cambiarlo", async () => {
    await inTx(async () => {
      await ins(TENANTS.A.id, "whatsapp", { phone_number_id: "111" });
      await db.query("savepoint s");
      await expect(ins(TENANTS.B.id, "whatsapp", { phone_number_id: "111" })).rejects.toThrow(/duplicate key|unique/i);
      await db.query("rollback to savepoint s");
      await db.query(
        "update public.tenant_integrations set public_identifiers = '{\"phone_number_id\":\"222\"}' where tenant_id = $1 and provider = 'whatsapp'",
        [TENANTS.A.id],
      );
      await ins(TENANTS.B.id, "whatsapp", { phone_number_id: "111" }); // ya liberado por A
    });
  });

  test("page_id e ig_user_id también son únicos entre ONG; sin el identificador no chocan", async () => {
    await inTx(async () => {
      await ins(TENANTS.A.id, "meta", { page_id: "p1" });
      await db.query("savepoint s");
      await expect(ins(TENANTS.B.id, "meta", { page_id: "p1" })).rejects.toThrow(/duplicate key|unique/i);
      await db.query("rollback to savepoint s");
      await ins(TENANTS.A.id, "instagram", { ig_user_id: "i1" });
      await db.query("savepoint s2");
      await expect(ins(TENANTS.B.id, "instagram", { ig_user_id: "i1" })).rejects.toThrow(/duplicate key|unique/i);
      await db.query("rollback to savepoint s2");
      await ins(TENANTS.B.id, "instagram", {});
      await ins(TENANTS.C.id, "instagram", {});
    });
  });

  test("unique (tenant_id, provider): el segundo insert falla", async () => {
    await inTx(async () => {
      await ins(TENANTS.A.id, "mercadopago");
      await expect(ins(TENANTS.A.id, "mercadopago")).rejects.toThrow(/duplicate key|unique/i);
    });
  });

  test("provider y status fuera de la lista fallan", async () => {
    await inTx(async () => {
      await db.query("savepoint s");
      await expect(ins(TENANTS.A.id, "telegram")).rejects.toThrow(/check/i);
      await db.query("rollback to savepoint s");
      await expect(db.query("insert into public.tenant_integrations (tenant_id, provider, status) values ($1, 'meta', 'ok')", [TENANTS.A.id])).rejects.toThrow(/check/i);
    });
  });

  test("forbid_tenant_change: cambiar tenant_id falla", async () => {
    await inTx(async () => {
      await ins(TENANTS.A.id, "meta");
      await expect(db.query("update public.tenant_integrations set tenant_id = $1 where tenant_id = $2", [TENANTS.B.id, TENANTS.A.id])).rejects.toThrow();
    });
  });

  test("webhook_key por defecto: 48 hex, única; updated_at se actualiza", async () => {
    await inTx(async () => {
      const a = (await ins(TENANTS.A.id, "meta")).rows[0];
      const b = (await ins(TENANTS.B.id, "meta")).rows[0];
      expect(a.webhook_key).toMatch(/^[0-9a-f]{48}$/);
      expect(a.webhook_key).not.toBe(b.webhook_key);
      await expect(db.query("update public.tenant_integrations set webhook_key = $1 where id = $2", [a.webhook_key, b.id])).rejects.toThrow(/duplicate key|unique/i);
    });
    // now() no cambia dentro de una transacción: el insert y el update van en transacciones separadas y se exige `>`
    await db.query("begin");
    const created = (await ins(TENANTS.A.id, "meta")).rows[0];
    await db.query("commit");
    try {
      await db.query("select pg_sleep(0.05)");
      const u = await db.query("update public.tenant_integrations set status = 'connected' where id = $1 returning updated_at", [created.id]);
      expect(new Date(u.rows[0].updated_at).getTime()).toBeGreaterThan(new Date(created.updated_at).getTime());
    } finally {
      await db.query("delete from public.tenant_integrations where id = $1", [created.id]);
    }
  });
});
