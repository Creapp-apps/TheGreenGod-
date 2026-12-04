import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, onlyTgg, seedTenants, TENANTS, type Seeded } from "./fixtures";
import { PLATFORM_TABLES } from "./guard";
import { serviceRest } from "./rest";

// Task 4 (migración 0028): unicidades por ONG, FK compuestas (tenant_id, id) y tickets numerados por ONG.

const TGG = "00000000-0000-4000-8000-000000000001";
const A = TENANTS.A.id;
const B = TENANTS.B.id;

let db: Client;
let seeded: Seeded;

beforeAll(async () => {
  db = await getDb();
  seeded = await seedTenants();
}, 120_000);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

/** Inserta una fila con tenant explícito (conexión postgres) y devuelve su id. */
async function ins(table: string, tenant: string, row: Record<string, unknown>): Promise<string> {
  const r = { id: randomUUID(), ...row, tenant_id: tenant };
  const keys = Object.keys(r);
  await db.query(
    `insert into public.${table} (${keys.map((k) => `"${k}"`).join(",")}) values (${keys.map((_, i) => `$${i + 1}`).join(",")})`,
    keys.map((k) => r[k as keyof typeof r]),
  );
  return r.id;
}

const tag = () => randomUUID().slice(0, 8);

describe("(a) unicidades por ONG", () => {
  test("el mismo DNI coexiste en A y B; duplicado dentro de A falla", async () => {
    const dni = `K${tag()}`;
    await ins("members", A, { contact_id: await ins("contacts", A, {}), first_name: "x", last_name: "y", dni, origin: "directa" });
    await ins("members", B, { contact_id: await ins("contacts", B, {}), first_name: "x", last_name: "y", dni, origin: "directa" });
    const c2 = await ins("contacts", A, {});
    await expect(ins("members", A, { contact_id: c2, first_name: "x", last_name: "y", dni, origin: "directa" })).rejects.toThrow(
      /members_dni_uidx/,
    );
  });

  test("mismo slug de genética en A y B; duplicado en A falla", async () => {
    const slug = `s-${tag()}`;
    await ins("strains", A, { name: "n", slug, type: "hibrida" });
    await ins("strains", B, { name: "n", slug, type: "hibrida" });
    await expect(ins("strains", A, { name: "n2", slug, type: "hibrida" })).rejects.toThrow(/strains_slug_key/);
  });

  test("mismo nombre de proveedor en A y B; duplicado en A falla", async () => {
    const name = `Prov ${tag()}`;
    await ins("suppliers", A, { name });
    await ins("suppliers", B, { name });
    await expect(ins("suppliers", A, { name })).rejects.toThrow(/suppliers_name_key/);
  });

  test("mismo external_id de conversación y de mensaje en A y B; duplicado en A falla", async () => {
    const ext = `ext-${tag()}`;
    const ca = await ins("conversations", A, { channel: "whatsapp", external_id: ext });
    const cb = await ins("conversations", B, { channel: "whatsapp", external_id: ext });
    await expect(ins("conversations", A, { channel: "whatsapp", external_id: ext })).rejects.toThrow(/conversations_channel_external_id_key/);
    await ins("messages", A, { conversation_id: ca, direction: "in", external_id: ext });
    await ins("messages", B, { conversation_id: cb, direction: "in", external_id: ext });
    await expect(ins("messages", A, { conversation_id: ca, direction: "in", external_id: ext })).rejects.toThrow(/messages_external_id_key/);
  });

  test("cada ONG tiene sus propias cajas por tipo; el tipo repetido en A falla", async () => {
    // la siembra ya crea una caja 'efectivo' en cada ONG (antes de 0028, UNIQUE(kind) global lo impedía)
    const { rows } = await db.query(
      "select tenant_id, count(*)::int n from public.finance_accounts where kind = 'efectivo' and tenant_id = any($1::uuid[]) group by 1",
      [[A, B]],
    );
    expect(rows).toHaveLength(2);
    await expect(ins("finance_accounts", A, { name: `Caja ${tag()}`, kind: "efectivo" })).rejects.toThrow(/finance_accounts_kind_key/);
  });

  test("business_settings: la misma clave en A y B; repetida en A falla; PK (tenant_id, key)", async () => {
    const key = `seed_k_${tag()}`;
    await db.query("insert into public.business_settings (tenant_id, key, value) values ($1, $2, '{}')", [A, key]);
    await db.query("insert into public.business_settings (tenant_id, key, value) values ($1, $2, '{}')", [B, key]);
    await expect(db.query("insert into public.business_settings (tenant_id, key, value) values ($1, $2, '{}')", [A, key])).rejects.toThrow(
      /business_settings_pkey/,
    );
    const { rows } = await db.query(
      "select pg_get_constraintdef(oid) as def from pg_constraint where conrelid = 'public.business_settings'::regclass and contype = 'p'",
    );
    expect(rows[0].def).toBe("PRIMARY KEY (tenant_id, key)");
  });

  // tenant_users (0035): auth_user_id y alias_email son globales a propósito. Cada usuario de Auth pertenece a una sola
  // ONG y el alias lleva la ONG adentro (u_<uuid>@t-<ONG>...); la unicidad por ONG es (tenant_id, login_email).
  test("ninguna unicidad de tabla de tenant es global (salvo la PK por id y las de identidad de tenant_users)", async () => {
    const { rows } = await db.query<{ tbl: string; idx: string; def: string }>(`
      select c.relname as tbl, ic.relname as idx, pg_get_indexdef(i.indexrelid) as def
      from pg_index i
      join pg_class c on c.oid = i.indrelid
      join pg_class ic on ic.oid = i.indexrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and i.indisunique
        and c.relname <> all($1::text[])
        and ic.relname not in ('tenant_users_pkey', 'tenant_users_alias_email_key')
        and not (i.indisprimary and i.indnatts = 1
                 and (select attname from pg_attribute where attrelid = c.oid and attnum = i.indkey[0]) = 'id')
        and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum = any(i.indkey))`,
      [PLATFORM_TABLES]);
    expect(rows).toEqual([]);
  });

  test("las unicidades por ONG de la spec existen con su nombre", async () => {
    const want: Record<string, RegExp> = {
      members_dni_uidx: /\(tenant_id, dni\) WHERE \(dni IS NOT NULL\)/,
      members_contact_id_key: /\(tenant_id, contact_id\)/,
      conversations_channel_external_id_key: /\(tenant_id, channel, external_id\)/,
      messages_external_id_key: /\(tenant_id, external_id\)/,
      org_documents_file_path_key: /\(tenant_id, file_path\)/,
      strains_slug_key: /\(tenant_id, slug\)/,
      suppliers_name_key: /\(tenant_id, name\)/,
      supplies_name_key: /\(tenant_id, name\)/,
      finance_accounts_name_key: /\(tenant_id, name\)/,
      finance_accounts_kind_key: /\(tenant_id, kind\)/,
      finance_categories_kind_name_key: /\(tenant_id, kind, name\)/,
      member_payments_member_id_period_key: /\(tenant_id, member_id, period\)/,
      member_payments_movement_id_key: /\(tenant_id, movement_id\)/,
      purchases_movement_id_key: /\(tenant_id, movement_id\)/,
      asociacion_borradores_conversation_id_key: /\(tenant_id, conversation_id\)/,
      profiles_doctor_id_key: /\(tenant_id, doctor_id\)/,
      reprocann_cases_one_active: /\(tenant_id, contact_id\) WHERE \(status <> ALL \(ARRAY\['vencido'::text, 'rechazado'::text\]\)\)/,
      dispensations_ticket_number_key: /\(tenant_id, ticket_number\)/,
    };
    const { rows } = await db.query<{ idx: string; def: string }>(
      "select indexname as idx, indexdef as def from pg_indexes where schemaname = 'public' and indexname = any($1)",
      [Object.keys(want)],
    );
    const got = Object.fromEntries(rows.map((r) => [r.idx, r.def]));
    for (const [idx, re] of Object.entries(want)) {
      expect(got[idx], idx).toMatch(/^CREATE UNIQUE INDEX/);
      expect(got[idx], idx).toMatch(re);
    }
  });
});

describe("(b) FK compuestas", () => {
  test("ninguna FK entre tablas de tenant es simple (excepción: auth.users)", async () => {
    const { rows } = await db.query<{ conname: string; def: string }>(`
      select k.conname, pg_get_constraintdef(k.oid) as def
      from pg_constraint k
      join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
      where k.contype = 'f' and n.nspname = 'public'
        and exists (select 1 from pg_attribute a where a.attrelid = k.confrelid and a.attname = 'tenant_id' and not a.attisdropped)
        and not exists (
          select 1 from pg_attribute a
          where a.attrelid = k.conrelid and a.attname = 'tenant_id' and a.attnum = k.conkey[1]
        )`);
    expect(rows).toEqual([]);
  });

  // sin las tablas de plataforma: password_resets (0035) ata su token a tenant_users(tenant_id, auth_user_id)
  test("son 47 FK compuestas (tenant_id, col) -> (tenant_id, id); profiles.id -> auth.users intacta", async () => {
    const { rows } = await db.query<{ def: string }>(`
      select pg_get_constraintdef(k.oid) as def from pg_constraint k
      join pg_class c on c.oid = k.conrelid join pg_namespace n on n.oid = c.relnamespace
      where k.contype = 'f' and n.nspname = 'public' and array_length(k.conkey, 1) = 2 and c.relname <> all($1::text[])`,
      [PLATFORM_TABLES]);
    expect(rows).toHaveLength(47);
    for (const r of rows) expect(r.def).toMatch(/^FOREIGN KEY \(tenant_id, \w+\) REFERENCES \w+\(tenant_id, id\)/);
    const p = await db.query("select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'profiles_id_fkey'");
    expect(p.rows[0].def).toBe("FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE");
  });

  test("las FK conservan su ON DELETE (muestras)", async () => {
    const want: Record<string, string> = {
      leads_contact_id_fkey: "FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts(tenant_id, id) ON DELETE SET NULL (contact_id)",
      consents_contact_id_fkey: "FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts(tenant_id, id) ON DELETE CASCADE",
      dispensations_member_id_fkey: "FOREIGN KEY (tenant_id, member_id) REFERENCES members(tenant_id, id) ON DELETE RESTRICT",
      members_contact_id_fkey: "FOREIGN KEY (tenant_id, contact_id) REFERENCES contacts(tenant_id, id)",
    };
    const { rows } = await db.query<{ conname: string; def: string }>(
      "select conname, pg_get_constraintdef(oid) as def from pg_constraint where conname = any($1)",
      [Object.keys(want)],
    );
    expect(Object.fromEntries(rows.map((r) => [r.conname, r.def]))).toEqual(want);
  });

  test("(c) un turno de A con médico de B falla por FK", async () => {
    const docB = await ins("doctors", B, { full_name: "Dr B" });
    const cA = await ins("contacts", A, {});
    await expect(
      ins("appointments", A, { contact_id: cA, doctor_id: docB, starts_at: "2031-01-01T10:00:00Z", ends_at: "2031-01-01T10:30:00Z" }),
    ).rejects.toThrow(/appointments_doctor_id_fkey/);
  });

  test("(c) el mismo turno con médico de A funciona y appointments_no_overlap sigue vigente", async () => {
    const docA = await ins("doctors", A, { full_name: "Dr A" });
    const cA = await ins("contacts", A, {});
    const slot = { contact_id: cA, doctor_id: docA, starts_at: "2031-01-02T10:00:00Z", ends_at: "2031-01-02T10:30:00Z" };
    await ins("appointments", A, slot);
    await expect(ins("appointments", A, slot)).rejects.toThrow(/appointments_no_overlap/);
  });

  test("(d) borrar un contacto de A anula leads.contact_id y deja leads.tenant_id intacto", async () => {
    const cA = await ins("contacts", A, {});
    const lead = await ins("leads", A, { contact_id: cA });
    await db.query("delete from public.contacts where id = $1", [cA]);
    const { rows } = await db.query("select tenant_id, contact_id from public.leads where id = $1", [lead]);
    expect(rows[0]).toEqual({ tenant_id: A, contact_id: null });
  });
});

describe("(e) tickets por ONG", () => {
  test("ticket_number ya no usa la secuencia global y lo asigna un trigger", async () => {
    const { rows } = await db.query(
      "select column_default from information_schema.columns where table_schema='public' and table_name='dispensations' and column_name='ticket_number'",
    );
    expect(rows[0].column_default).toBeNull();
    const t = await db.query("select tgname from pg_trigger where tgrelid = 'public.dispensations'::regclass and tgname = 'dispensations_ticket_number'");
    expect(t.rows).toHaveLength(1);
  });

  test("20 inserciones concurrentes en A y 20 en B: 1..20 en cada ONG, sin saltos ni repetidos", async () => {
    await db.query("delete from public.dispensations where tenant_id = any($1::uuid[])", [[A, B]]);
    await db.query("delete from public.tenant_counters where tenant_id = any($1::uuid[]) and key = 'ticket'", [[A, B]]);
    const members = { [A]: seeded.rowIds.A.members, [B]: seeded.rowIds.B.members };
    const conns = await Promise.all(Array.from({ length: 40 }, () => getDb()));
    try {
      await Promise.all(
        conns.map((c, i) => {
          const tenant = i % 2 === 0 ? A : B;
          return c.query(
            "insert into public.dispensations (tenant_id, member_id, member_name, member_dni, strain_name, quantity) values ($1, $2, 'S', 'D', 'C', 1)",
            [tenant, members[tenant]],
          );
        }),
      );
    } finally {
      await Promise.all(conns.map((c) => c.end()));
    }
    for (const t of [A, B]) {
      const { rows } = await db.query<{ n: string }>(
        "select ticket_number as n from public.dispensations where tenant_id = $1 order by 1",
        [t],
      );
      expect(rows.map((r) => Number(r.n))).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    }
  });

  test("un ticket_number enviado por el cliente se ignora", async () => {
    const { rows } = await db.query(
      "insert into public.dispensations (tenant_id, member_id, member_name, member_dni, strain_name, quantity, ticket_number) values ($1, $2, 'S', 'D', 'C', 1, 999999) returning ticket_number",
      [A, seeded.rowIds.A.members],
    );
    expect(Number(rows[0].ticket_number)).not.toBe(999999);
  });

  test("con usuario autenticado de A (sin acceso a tenant_counters) el trigger numera en A", async () => {
    const before = await db.query("select coalesce(max(ticket_number), 0)::int as m from public.dispensations where tenant_id = $1", [A]);
    const r = await asUser(seeded, "A", "presidente").insert("dispensations", {
      member_id: seeded.rowIds.A.members,
      member_name: "S",
      member_dni: "D",
      strain_name: "C",
      quantity: 1,
    });
    expect(r.error).toBeUndefined();
    expect(r.rows[0]).toMatchObject({ tenant_id: A, ticket_number: before.rows[0].m + 1 });
  });

  test("el contador de TGG continúa desde el máximo previo", async () => {
    await db.query("begin");
    try {
      const { rows: m } = await db.query("select coalesce(max(ticket_number), 0)::int as m from public.dispensations where tenant_id = $1", [TGG]);
      const { rows: k } = await db.query("select value::int as v from public.tenant_counters where tenant_id = $1 and key = 'ticket'", [TGG]);
      expect(k[0]?.v ?? 0).toBe(m[0].m);
      const c = randomUUID();
      const mem = randomUUID();
      await db.query("insert into public.contacts (id, tenant_id) values ($1, $2)", [c, TGG]);
      await db.query(
        "insert into public.members (id, tenant_id, contact_id, first_name, last_name, dni, origin) values ($1, $2, $3, 'x', 'y', 'T-TGG-1', 'directa')",
        [mem, TGG, c],
      );
      const { rows } = await db.query(
        "insert into public.dispensations (tenant_id, member_id, member_name, member_dni, strain_name, quantity) values ($1, $2, 'S', 'D', 'C', 1) returning ticket_number",
        [TGG, mem],
      );
      expect(Number(rows[0].ticket_number)).toBe(m[0].m + 1);
    } finally {
      await db.query("rollback");
    }
  });
});

describe("(f) un expediente activo por contacto y por ONG", () => {
  test("segundo caso activo del mismo contacto en A falla; en B otro contacto con caso activo convive", async () => {
    const cA = await ins("contacts", A, {});
    const cB = await ins("contacts", B, {});
    await ins("reprocann_cases", A, { contact_id: cA });
    await ins("reprocann_cases", B, { contact_id: cB });
    await expect(ins("reprocann_cases", A, { contact_id: cA })).rejects.toThrow(/reprocann_cases_one_active/);
  });
});

describe("upserts de la app con claves por ONG (PostgREST real, TGG como única ONG no cancelada)", () => {
  test("business_settings sin onConflict (PK) e inbox con tenant_id,channel,external_id / tenant_id,external_id", async () => {
    const key = `seed_upsert_${tag()}`;
    const ext = `ext-up-${tag()}`;
    const svc = serviceRest();
    // PostgREST no ve una transacción abierta: el cambio de estado se confirma y se deshace en el finally
    let restore: () => Promise<void> = async () => {};
    try {
      restore = await onlyTgg(db);
      expect((await svc.upsert("business_settings", { key, value: { v: 1 } })).error).toBeUndefined();
      const r2 = await svc.upsert("business_settings", { key, value: { v: 2 } });
      expect(r2.error).toBeUndefined();
      const { rows } = await db.query("select tenant_id, value from public.business_settings where key = $1", [key]);
      expect(rows).toEqual([{ tenant_id: TGG, value: { v: 2 } }]);

      const conv1 = await svc.upsert("conversations", { channel: "whatsapp", external_id: ext }, "tenant_id,channel,external_id");
      expect(conv1.error).toBeUndefined();
      const conv2 = await svc.upsert("conversations", { channel: "whatsapp", external_id: ext, contact_name: "N" }, "tenant_id,channel,external_id");
      expect(conv2.error).toBeUndefined();
      const convId = (conv1.rows[0] as { id: string }).id;
      expect((conv2.rows[0] as { id: string }).id).toBe(convId);
      const m = { conversation_id: convId, direction: "in", external_id: ext };
      expect((await svc.upsert("messages", m, "tenant_id,external_id")).error).toBeUndefined();
      expect((await svc.upsert("messages", m, "tenant_id,external_id")).error).toBeUndefined();
      const { rows: msgs } = await db.query("select count(*)::int n from public.messages where external_id = $1", [ext]);
      expect(msgs[0].n).toBe(1);
    } finally {
      await db.query("delete from public.messages where external_id = $1", [ext]);
      await db.query("delete from public.conversations where external_id = $1", [ext]);
      await db.query("delete from public.business_settings where key = $1", [key]);
      await restore();
    }
  });
});
