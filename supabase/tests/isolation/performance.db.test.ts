import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { cleanupTenants, seedTenants, TENANT_KEYS, TENANTS, type Seeded } from "./fixtures";

// Rendimiento del aislamiento (spec §12.8): con 3 ONG × 2 000 filas por tabla caliente, las consultas
// calientes del panel (agenda del día, bandeja, lista de socios), ejecutadas como un usuario real (rol
// authenticated + claims del JWT, con la RLS aplicada), no hacen Seq Scan sobre tablas grandes y las
// listas de toda la ONG usan un índice que empieza por tenant_id.

const T = 240_000;
const N = 2000;
const HOT = ["contacts", "appointments", "messages", "leads", "members", "conversations"];
let db: Client;
let seeded: Seeded;

beforeAll(async () => {
  db = await getDb();
  seeded = await seedTenants();
  for (const k of TENANT_KEYS) {
    const t = TENANTS[k].id;
    const ids = seeded.rowIds[k];
    await db.query(
      `insert into public.contacts (tenant_id, display_name) select $1, 'perf ' || g from generate_series(1, $2) g`,
      [t, N],
    );
    await db.query(
      `insert into public.members (tenant_id, contact_id, first_name, last_name, dni, origin)
       select $1, c.id, 'Socio', 'Apellido ' || row_number() over (), 'P' || row_number() over (), 'directa'
       from public.contacts c where c.tenant_id = $1 and c.display_name like 'perf %'`,
      [t],
    );
    await db.query(
      `insert into public.leads (tenant_id, contact_id, channel_source, created_at)
       select $1, c.id, case when random() < 0.5 then 'web' else 'whatsapp' end, now() - (random() * interval '365 days')
       from public.contacts c where c.tenant_id = $1 and c.display_name like 'perf %'`,
      [t],
    );
    await db.query(
      `insert into public.conversations (tenant_id, channel, external_id, contact_id, last_message_at)
       select $1, 'whatsapp', 'perf-' || c.id, c.id, now() - (random() * interval '365 days')
       from public.contacts c where c.tenant_id = $1 and c.display_name like 'perf %'`,
      [t],
    );
    await db.query(
      `insert into public.messages (tenant_id, conversation_id, direction, external_id, created_at)
       select $1::uuid, $2::uuid, 'in', 'perf-' || g || '-' || $1::text, now() - g * interval '1 minute' from generate_series(1, $3) g`,
      [t, ids.conversations, N],
    );
    // un turno de 30 min cada 2 h a partir de 2031: sin superposición (appointments_no_overlap)
    await db.query(
      `insert into public.appointments (tenant_id, contact_id, doctor_id, starts_at, ends_at)
       select $1, $2, $3, timestamptz '2031-01-01 00:00Z' + g * interval '2 hours', timestamptz '2031-01-01 00:30Z' + g * interval '2 hours'
       from generate_series(1, $4) g`,
      [t, ids.contacts, ids.doctors, N],
    );
  }
  for (const t of HOT) await db.query(`analyze public.${t}`);
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

type PlanNode = { "Node Type": string; "Relation Name"?: string; "Index Name"?: string; Plans?: PlanNode[] };

/** EXPLAIN como el presidente de A (rol authenticated + request.jwt.claims), dentro de una transacción revertida. */
async function explainAsA(sql: string, params: unknown[] = []): Promise<PlanNode> {
  const u = seeded.users["A:presidente"];
  const claims = { sub: u.id, role: "authenticated", aud: "authenticated", app_metadata: { tenant_id: TENANTS.A.id } };
  await db.query("begin");
  try {
    await db.query("set local role authenticated");
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const { rows } = await db.query(`explain (format json) ${sql}`, params);
    return rows[0]["QUERY PLAN"][0].Plan as PlanNode;
  } finally {
    await db.query("rollback");
  }
}

const walk = (n: PlanNode, out: PlanNode[] = []): PlanNode[] => {
  out.push(n);
  for (const c of n.Plans ?? []) walk(c, out);
  return out;
};

/** índice → tabla, y los índices que empiezan por tenant_id. */
let indexTable: Map<string, string>;
let tenantIndexes: Set<string>;
async function loadIndexes() {
  const { rows } = await db.query<{ indexname: string; tablename: string; lead: boolean }>(
    "select indexname, tablename, indexdef ~ 'USING \\w+ \\(tenant_id[,)]' as lead from pg_indexes where schemaname = 'public'",
  );
  indexTable = new Map(rows.map((r) => [r.indexname, r.tablename]));
  tenantIndexes = new Set(rows.filter((r) => r.lead).map((r) => r.indexname));
}

const day = "2031-03-01";
const QUERIES: { name: string; table: string; sql: string; params?: unknown[]; tenantIndex: boolean }[] = [
  {
    name: "agenda del día (todos los médicos)",
    table: "appointments",
    sql: "select * from public.appointments where starts_at >= $1::timestamptz and starts_at < $1::timestamptz + interval '1 day' order by starts_at",
    params: [day],
    tenantIndex: true,
  },
  {
    name: "bandeja: conversaciones por último mensaje",
    table: "conversations",
    sql: "select id, channel, contact_id, last_message_at from public.conversations order by last_message_at desc nulls last limit 100",
    tenantIndex: true,
  },
  {
    name: "bandeja: leads web recientes (LEAD_CAP 200)",
    table: "leads",
    sql: "select id, status, created_at from public.leads where channel_source = any(array['web','asociacion']) order by created_at desc limit 200",
    tenantIndex: true,
  },
  {
    name: "bandeja: mensajes de una conversación",
    table: "messages",
    sql: "select id, direction, created_at from public.messages where conversation_id = $1 order by created_at",
    tenantIndex: false,
  },
  {
    name: "lista de socios por apellido",
    table: "members",
    sql: "select id, first_name, last_name from public.members order by last_name limit 100",
    tenantIndex: true,
  },
  {
    name: "contactos de la ONG (búsqueda por id)",
    table: "contacts",
    sql: "select * from public.contacts where id = $1",
    tenantIndex: false,
  },
];

describe("consultas calientes con 3 ONG × 2 000 filas", () => {
  test("las tablas calientes tienen más de 1 000 filas por ONG", async () => {
    await loadIndexes();
    for (const t of HOT) {
      const { rows } = await db.query(`select count(*)::int n from public.${t} where tenant_id = $1`, [TENANTS.A.id]);
      expect(rows[0].n, t).toBeGreaterThan(1000);
    }
  });

  test.each(QUERIES)("$name: sin Seq Scan y (si es lista de la ONG) con índice por tenant_id", async (q) => {
    const params = q.params ?? (q.sql.includes("$1") ? [q.table === "messages" ? seeded.rowIds.A.conversations : seeded.rowIds.A.contacts] : []);
    const nodes = walk(await explainAsA(q.sql, params));
    const seq = nodes.filter((n) => n["Node Type"] === "Seq Scan" && HOT.includes(n["Relation Name"] ?? ""));
    expect(seq.map((n) => n["Relation Name"]), JSON.stringify(nodes.map((n) => [n["Node Type"], n["Relation Name"], n["Index Name"]]))).toEqual([]);
    if (q.tenantIndex) {
      // los Bitmap Index Scan traen el índice pero no la tabla: se resuelve por el catálogo
      const used = nodes.map((n) => n["Index Name"]).filter((i): i is string => !!i && indexTable.get(i) === q.table);
      expect(used.filter((i) => tenantIndexes.has(i)), `índices usados: ${used.join(",")}`).not.toEqual([]);
    }
  });
});
