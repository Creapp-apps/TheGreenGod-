import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, insertCatalog, ROLE_KEYS, seedEmail, seedTenants, TENANT_KEYS, TENANTS, type Seeded } from "./fixtures";
import { pkColumn } from "./fresh";
import { PLATFORM_TABLES } from "./guard";
import { restAs, serviceRest, signTenantServiceJwt } from "./rest";
import { SEEDED_TABLES } from "./seed-catalog";

const decode = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

describe("clientes REST reales", () => {
  test("anónimo no ve contactos (401/403 o vacío)", async () => {
    const r = await restAs(null).select("contacts");
    expect([401, 403].includes(r.status) || (r.status === 200 && r.rows.length === 0)).toBe(true);
  });

  test("service_role responde 200", async () => {
    expect((await serviceRest().select("business_settings", "limit=1")).status).toBe(200);
  });

  test("JWT tenant_service lleva role, tenant_id y vida <= 60 s", () => {
    const c = decode(signTenantServiceJwt(TENANTS.A.id));
    expect(c.role).toBe("tenant_service");
    expect(c.tenant_id).toBe(TENANTS.A.id);
    expect(c.exp - c.iat).toBeLessThanOrEqual(60);
  });

  test("JWT sin tenant no trae claim tenant_id", () => {
    expect("tenant_id" in decode(signTenantServiceJwt(null))).toBe(false);
  });
});

describe("catálogo de siembra", () => {
  let db: Client;
  beforeAll(async () => {
    db = await getDb();
  });
  afterAll(async () => {
    await db.end();
  });

  test("SEED_ORDER cubre todas las tablas de public salvo las de plataforma", async () => {
    const { rows } = await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public'");
    const expected = rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t)).sort();
    expect([...SEEDED_TABLES].sort()).toEqual(expected);
  });

  test("las filas del catálogo son válidas contra el esquema actual (transacción revertida)", async () => {
    await db.query("begin");
    try {
      // tenant_id tiene FK a tenants: la ONG A existe solo dentro de esta transacción
      await db.query("insert into public.tenants (id, slug, name, status) values ($1, 'ong-a-tx', 'A', 'active')", [TENANTS.A.id]);
      const u = { presidente: "", administracion: "", tesoreria: "", medico: "", paciente: "" };
      const { rows } = await db.query<{ id: string }>(
        "insert into auth.users (id, email) values (gen_random_uuid(), 'zz-catalogo@isolation.invalid') returning id",
      );
      for (const r of ROLE_KEYS) u[r] = rows[0].id;
      const ids = await insertCatalog(db, TENANTS.A.id, u, { onlyTenanted: false });
      for (const t of SEEDED_TABLES) expect(ids[t], t).toBeTruthy();
    } finally {
      await db.query("rollback");
    }
  });
});

describe("siembra de 3 ONG", () => {
  let s: Seeded;
  beforeAll(async () => {
    s = await seedTenants();
  });
  afterAll(async () => {
    await cleanupTenants();
  });

  test("crea 15 usuarios con tenant_id en app_metadata, dominio .invalid y token", async () => {
    const entries = Object.entries(s.users);
    expect(entries).toHaveLength(15);
    const db = await getDb();
    try {
      for (const t of TENANT_KEYS) {
        for (const r of ROLE_KEYS) {
          const u = s.users[`${t}:${r}`];
          expect(u.email).toBe(seedEmail(t, r));
          expect(u.email.endsWith(".invalid")).toBe(true);
          expect(u.token.split(".")).toHaveLength(3);
          const { rows } = await db.query(
            "select u.raw_app_meta_data->>'tenant_id' as tid, p.role from auth.users u join public.profiles p on p.id=u.id where u.id=$1",
            [u.id],
          );
          expect(rows[0]).toEqual({ tid: TENANTS[t].id, role: r });
          expect(decode(u.token).app_metadata.tenant_id).toBe(TENANTS[t].id);
        }
      }
    } finally {
      await db.end();
    }
  });

  test("asUser devuelve un cliente autenticado", async () => {
    const me = s.users["A:presidente"].id;
    const r = await asUser(s, "A", "presidente").select("profiles", `select=id&id=eq.${me}`);
    expect(r.status).toBe(200);
    expect(r.rows).toEqual([{ id: me }]);
  });

  test("es idempotente", async () => {
    const before = new Set(Object.values(s.users).map((u) => u.id));
    const again = await seedTenants();
    expect(Object.keys(again.users)).toHaveLength(15);
    const ids = Object.values(again.users).map((u) => u.id);
    expect(new Set(ids).size).toBe(15);
    expect(ids.some((id) => before.has(id))).toBe(false); // se recrearon, no se acumularon
    const db = await getDb();
    try {
      const { rows } = await db.query("select email, count(*)::int as n from auth.users where email like 'iso-%@isolation.invalid' group by email");
      expect(rows).toHaveLength(15);
      expect(rows.every((r) => r.n === 1)).toBe(true);
    } finally {
      await db.end();
    }
    s = again;
  });

  test("cada tabla del catálogo tiene una fila sembrada por ONG, con el tenant_id de esa ONG", async () => {
    const db = await getDb();
    try {
      for (const t of TENANT_KEYS) {
        for (const table of SEEDED_TABLES) {
          const id = s.rowIds[t][table];
          expect(id, `${t}:${table}`).toBeTruthy();
          const col = await pkColumn(db, table);
          const { rows } = await db.query(`select tenant_id from public.${table} where ${col} = $1`, [id]);
          expect(rows, `${t}:${table}`).toEqual([{ tenant_id: TENANTS[t].id }]);
        }
      }
    } finally {
      await db.end();
    }
  });
});
