import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, onlyTgg, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { collectIsolationGaps, gapKey, PLATFORM_TABLES } from "./guard";
import { serviceRest } from "./rest";
import baseline from "./gaps.baseline.json";

const TGG = "00000000-0000-4000-8000-000000000001";

let db: Client;
let seeded: Seeded;
let tables: string[];

beforeAll(async () => {
  db = await getDb();
  const { rows } = await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by 1");
  tables = rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t));
  seeded = await seedTenants();
}, 120_000);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

describe("tenant_id en el catálogo", () => {
  test("son 35 tablas (29 de la Fase 1 + tenant_users de 0035 + tenant_branding de 0044 + 4 clínicas de 0051)", () => {
    expect(tables).toHaveLength(35);
  });

  test("(a) toda tabla tiene tenant_id uuid not null con default y FK a tenants", async () => {
    for (const t of tables) {
      const { rows } = await db.query(
        `select c.data_type, c.is_nullable, c.column_default,
           (select count(*)::int from pg_constraint k
             where k.conrelid = format('public.%I', c.table_name)::regclass and k.contype = 'f'
               and k.confrelid = 'public.tenants'::regclass
               and k.conkey = array[(select attnum from pg_attribute where attrelid = k.conrelid and attname = 'tenant_id')]) as fks
         from information_schema.columns c
         where c.table_schema = 'public' and c.table_name = $1 and c.column_name = 'tenant_id'`,
        [t],
      );
      expect(rows, t).toHaveLength(1);
      expect(rows[0].data_type, t).toBe("uuid");
      expect(rows[0].is_nullable, t).toBe("NO");
      expect(rows[0].column_default, t).toContain("current_tenant_id()");
      expect(rows[0].fks, t).toBe(1);
    }
  });

  // 0041 borró `<t>_tenant_default` (fallback): queda solo el trigger que impide cambiar tenant_id.
  test("(e) cada tabla tiene su índice (tenant_id) y su trigger de tenant_id inmutable (sin trigger de fallback)", async () => {
    for (const t of tables) {
      // tenant_branding (0044) es 1:1 con la ONG: su clave primaria (tenant_id) ya es el índice
      const idx = await db.query(
        "select indexdef from pg_indexes where schemaname='public' and tablename=$1 and indexname=$2",
        [t, t === "tenant_branding" ? "tenant_branding_pkey" : `${t}_tenant_id_idx`],
      );
      expect(idx.rows, t).toHaveLength(1);
      expect(idx.rows[0].indexdef, t).toMatch(/\(tenant_id\)/);
      const trg = await db.query(
        `select tgname, pg_get_triggerdef(oid) as def from pg_trigger
         where tgrelid = format('public.%I', $1::text)::regclass and not tgisinternal and tgname = any($2)`,
        [t, [`${t}_tenant_default`, `${t}_tenant_immutable`]],
      );
      const byName = Object.fromEntries(trg.rows.map((r) => [r.tgname, r.def as string]));
      expect(byName[`${t}_tenant_default`], t).toBeUndefined();
      expect(byName[`${t}_tenant_immutable`], t).toMatch(/BEFORE UPDATE OF tenant_id .*forbid_tenant_change\(\)/);
    }
  });

  test("las vistas siguen siendo security_invoker", async () => {
    const { rows } = await db.query(
      "select relname, reloptions from pg_class where relname in ('finance_account_balances','supply_stock') and relnamespace='public'::regnamespace order by 1",
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.reloptions, r.relname).toContain("security_invoker=true");
  });

  test("(d) el backfill no dejó filas de otra ONG: solo TGG o las sembradas", async () => {
    for (const t of tables) {
      const { rows } = await db.query(`select count(*)::int as n from public.${t} where tenant_id <> all($1::uuid[])`, [
        [TGG, TENANTS.A.id, TENANTS.B.id, TENANTS.C.id],
      ]);
      expect(rows[0].n, t).toBe(0);
    }
  });

  test("las filas sembradas por ONG quedan con su tenant_id", async () => {
    for (const k of ["A", "B"] as const) {
      for (const t of ["contacts", "strains", "suppliers"]) {
        const id = seeded.rowIds[k][t];
        expect(id, `${k}:${t}`).toBeTruthy();
        const { rows } = await db.query(`select tenant_id from public.${t} where id = $1`, [id]);
        expect(rows[0].tenant_id).toBe(TENANTS[k].id);
      }
    }
  });
});

describe("comportamiento de los triggers", () => {
  test("(b) cambiar el tenant_id de una fila falla por forbid_tenant_change", async () => {
    const id = seeded.rowIds.A.suppliers;
    await expect(db.query("update public.suppliers set tenant_id = $1 where id = $2", [TENANTS.B.id, id])).rejects.toThrow(
      /tenant_id no se puede modificar/,
    );
    const { rows } = await db.query("select tenant_id from public.suppliers where id = $1", [id]);
    expect(rows[0].tenant_id).toBe(TENANTS.A.id);
  });

  test("(b) un update que no toca tenant_id sigue funcionando", async () => {
    const r = await db.query("update public.suppliers set name = name where id = $1", [seeded.rowIds.A.suppliers]);
    expect(r.rowCount).toBe(1);
  });

  test("(c) insert de service_role sin tenant_id falla (null en tenant_id)", async () => {
    const r = await serviceRest().insert("suppliers", { name: "sin-tenant" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.error ?? r.rows)).toMatch(/null value in column \\"tenant_id\\"/);
  });

  // Antes de 0041 el fallback lo mandaba a TGG; ahora falla igual que con varias ONG.
  test("(c) con TGG como única ONG no cancelada, el insert sin tenant_id también falla (sin fallback)", async () => {
    await db.query("begin");
    try {
      await onlyTgg(db);
      await db.query("set local role service_role");
      await expect(db.query("insert into public.suppliers (name) values ('solo-tgg')")).rejects.toThrow(/tenant_id/);
    } finally {
      await db.query("rollback");
    }
  });

  test("un tenant_id explícito se respeta", async () => {
    await db.query("begin");
    try {
      const { rows } = await db.query("insert into public.suppliers (name, tenant_id) values ('explicito', $1) returning tenant_id", [TENANTS.B.id]);
      expect(rows[0].tenant_id).toBe(TENANTS.B.id);
    } finally {
      await db.query("rollback");
    }
  });

  test("los triggers previos siguen vivos: finance_movements no se edita", async () => {
    const { rows } = await db.query(
      "select tgname from pg_trigger where tgrelid='public.finance_movements'::regclass and tgname='finance_movements_no_update' and tgenabled='O'",
    );
    expect(rows).toHaveLength(1);
  });
});

describe("handle_new_user", () => {
  test("el perfil toma tenant_id de app_metadata", async () => {
    const { rows } = await db.query("select tenant_id from public.profiles where id = $1", [seeded.users["A:medico"].id]);
    expect(rows[0].tenant_id).toBe(TENANTS.A.id);
    const b = await db.query("select tenant_id from public.profiles where id = $1", [seeded.users["B:medico"].id]);
    expect(b.rows[0].tenant_id).toBe(TENANTS.B.id);
  });

  test("user_metadata.tenant_id se ignora: con dos ONG activas no se crea perfil", async () => {
    await db.query("begin");
    try {
      const { rows } = await db.query(
        "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'zz-um@isolation.invalid', $1) returning id",
        [JSON.stringify({ tenant_id: TENANTS.B.id })],
      );
      const p = await db.query("select 1 from public.profiles where id = $1", [rows[0].id]);
      expect(p.rows).toHaveLength(0);
    } finally {
      await db.query("rollback");
    }
  });

  test("app_metadata.tenant_id inválido o inexistente se ignora", async () => {
    for (const bad of ["no-es-uuid", "dddddddd-dddd-4ddd-8ddd-dddddddddddd"]) {
      await db.query("begin");
      try {
        const { rows } = await db.query(
          "insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), 'zz-bad@isolation.invalid', $1) returning id",
          [JSON.stringify({ tenant_id: bad })],
        );
        await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [rows[0].id, JSON.stringify({ tenant_id: bad, x: 1 })]);
        const p = await db.query("select 1 from public.profiles where id = $1", [rows[0].id]);
        expect(p.rows, bad).toHaveLength(0);
      } finally {
        await db.query("rollback");
      }
    }
  });

  test("al escribirse app_metadata.tenant_id (como hace GoTrue) se crea el perfil con ese tenant", async () => {
    await db.query("begin");
    try {
      const { rows } = await db.query(
        "insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'zz-late@isolation.invalid', $1) returning id",
        [JSON.stringify({ full_name: "Late", tenant_id: TENANTS.B.id })],
      );
      await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [rows[0].id, JSON.stringify({ tenant_id: TENANTS.A.id })]);
      const p = await db.query("select tenant_id, role, full_name from public.profiles where id = $1", [rows[0].id]);
      expect(p.rows).toEqual([{ tenant_id: TENANTS.A.id, role: "paciente", full_name: "Late" }]);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("handle_new_user: perfil en el tenant correcto (fail closed)", () => {
  const E = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  /** Solo TGG activa + ONG E en provisioning, dentro de una transacción que el caller revierte. */
  async function onlyTggPlusProvisioningE() {
    await onlyTgg(db);
    await db.query("insert into public.tenants (id, slug, name, status) values ($1, 'ong-e', 'E', 'provisioning')", [E]);
  }
  const newUser = async (email: string, appMeta?: object) =>
    (
      await db.query("insert into auth.users (id, email, raw_app_meta_data) values (gen_random_uuid(), $1, $2) returning id", [
        email,
        appMeta ? JSON.stringify(appMeta) : "{}",
      ])
    ).rows[0].id as string;

  test("ONG provisioning: INSERT sin app_metadata y UPDATE posterior -> perfil en E, no en TGG", async () => {
    await db.query("begin");
    try {
      await onlyTggPlusProvisioningE();
      const id = await newUser("zz-e1@isolation.invalid");
      expect((await db.query("select 1 from public.profiles where id = $1", [id])).rows).toHaveLength(0);
      await db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [id, JSON.stringify({ tenant_id: E })]);
      expect((await db.query("select tenant_id from public.profiles where id = $1", [id])).rows).toEqual([{ tenant_id: E }]);
    } finally {
      await db.query("rollback");
    }
  });

  test("INSERT con app_metadata.tenant_id de una ONG provisioning crea el perfil en esa ONG", async () => {
    await db.query("begin");
    try {
      await onlyTggPlusProvisioningE();
      const id = await newUser("zz-e2@isolation.invalid", { tenant_id: E });
      expect((await db.query("select tenant_id from public.profiles where id = $1", [id])).rows).toEqual([{ tenant_id: E }]);
    } finally {
      await db.query("rollback");
    }
  });

  test("perfil preexistente en otro tenant: el UPDATE de app_metadata falla", async () => {
    await db.query("begin");
    try {
      await onlyTggPlusProvisioningE();
      const id = await newUser("zz-e3@isolation.invalid");
      // tenant explícito (desde 0041 no hay fallback)
      await db.query("insert into public.profiles (id, role, tenant_id) values ($1, 'paciente', $2)", [id, TGG]);
      await expect(
        db.query("update auth.users set raw_app_meta_data = $2 where id = $1", [id, JSON.stringify({ tenant_id: E })]),
      ).rejects.toThrow(/otro tenant/i);
    } finally {
      await db.query("rollback");
    }
  });

  test("usuario sin app_metadata y sin updates: el trigger de auth no crea perfil", async () => {
    await db.query("begin");
    try {
      await db.query("update public.tenants set status = 'suspended' where id = any($1::uuid[])", [[TENANTS.A.id, TENANTS.B.id]]);
      const id = await newUser("zz-none@isolation.invalid");
      expect((await db.query("select 1 from public.profiles where id = $1", [id])).rows).toHaveLength(0);
    } finally {
      await db.query("rollback");
    }
  });

  // Antes de 0041 este upsert sin tenant_id caía en TGG por el fallback. Ahora falla: el perfil lo crea el trigger de
  // auth (con app_metadata) o el servidor con tenant_id explícito.
  test("upsert de profiles sin tenant_id con TGG como única ONG no cancelada: falla (sin fallback)", async () => {
    await db.query("begin");
    try {
      await onlyTgg(db);
      const id = await newUser("zz-ups@isolation.invalid");
      await expect(
        db.query(
          "insert into public.profiles (id, full_name, role) values ($1, 'U', 'paciente') on conflict (id) do update set full_name = excluded.full_name, role = excluded.role",
          [id],
        ),
      ).rejects.toThrow(/tenant_id/);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("guardia", () => {
  test("(f) ya no reporta no_tenant_id y la línea base no los contiene", async () => {
    const keys = (await collectIsolationGaps(db)).map(gapKey);
    expect(keys.filter((k) => k.startsWith("no_tenant_id:"))).toEqual([]);
    expect((baseline as string[]).filter((k) => k.startsWith("no_tenant_id:"))).toEqual([]);
  });
});
