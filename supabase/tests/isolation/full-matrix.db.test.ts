import { createHmac, randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { can, PERMISSIONS, ROLES, type Permission } from "@/lib/auth/permissions";
import { getDb } from "./db";
import { asUser, cleanupTenants, ROLE_KEYS, seedTenants, TENANT_KEYS, TENANTS, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { Fresh, loadSchemaInfo, pkColumn } from "./fresh";
import { PLATFORM_TABLES, tenantServiceCan } from "./guard";
import { restAs, signJwt, signTenantServiceJwt, type Rest, type RestResult } from "./rest";

// Matriz adversarial consolidada (spec §6, §12.3, §12.4) por la API real (GoTrue + PostgREST).
// Todo sale del catálogo: tablas (pg_tables), FK (pg_constraint), RPC (pg_proc ejecutables por
// authenticated). Actores: las 3 ONG (C suspendida) × los 5 roles de permissions.ts + tenant_service.

const T = 300_000;
let db: Client;
let seeded: Seeded;
let tables: string[];
const pkOf: Record<string, string> = {};
let fresh: Fresh;

const tid = (k: TenantKey) => TENANTS[k].id;
const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
const others = (k: TenantKey) => TENANT_KEYS.filter((x) => x !== k);
const match = (t: string, id: string) => `${pkOf[t]}=eq.${encodeURIComponent(id)}`;
const denied = (r: RestResult) => r.status >= 400 && r.status < 500;
const deniedOrEmpty = (r: RestResult) => denied(r) || (r.status < 300 && r.rows.length === 0);
const tenantsIn = (r: RestResult) => [...new Set(r.rows.map((x) => (x as { tenant_id?: string }).tenant_id))];

function report(fails: string[]) {
  expect(fails, `${fails.length} fallas:\n${fails.slice(0, 40).join("\n")}`).toEqual([]);
}

beforeAll(async () => {
  db = await getDb();
  tables = await tenantTables(db);
  for (const t of tables) {
    pkOf[t] = await pkColumn(db, t);
  }
  seeded = await seedTenants();
  const keyOf = (id: string) => TENANT_KEYS.find((k) => tid(k) === id)!;
  fresh = new Fresh(db, await loadSchemaInfo(db, tables), (id, t) => idOf(keyOf(id), t));
  // categorías de sistema que usan las RPC de finanzas (en TGG las crea 0021; en las ONG de prueba no existen)
  for (const k of TENANT_KEYS) {
    await db.query(
      "insert into public.finance_categories (tenant_id, name, kind, system) values ($1, 'Cuotas de socios', 'ingreso', true), ($1, 'Insumos', 'egreso', true)",
      [tid(k)],
    );
  }
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

/** Tablas de tenant del catálogo (todas las de public salvo las de plataforma). */
async function tenantTables(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by 1");
  return rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t));
}

async function rowJson(t: string, id: string): Promise<Record<string, unknown> | null> {
  const { rows } = await db.query(`select to_jsonb(x) as j from public.${t} x where ${pkOf[t]} = $1`, [id]);
  return rows[0]?.j ?? null;
}

/**
 * Las políticas de alta exigen autor = auth.uid(): con el autor = el propio usuario, si la RLS de ONG faltara
 * la fila ajena pasaría la política de rol y fallaría recién por FK (no por RLS), y el test lo vería.
 */
function withAuthor(row: Record<string, unknown>, actorId?: string): Record<string, unknown> {
  const out = { ...row };
  if (actorId) for (const c of ["created_by", "actor_id", "uploaded_by"]) if (c in out) out[c] = actorId;
  return out;
}

/** Fila fresca de la ONG `k` (valores únicos nuevos: solo la RLS puede rechazarla). */
const freshRow = (k: TenantKey, t: string, actorId?: string, taken?: Set<string>) => fresh.row(tid(k), t, taken).then((r) => withAuthor(r, actorId));

/**
 * Rechazo por RLS (42501, "row-level security") o por falta de privilegio; cualquier otro 4xx no cuenta.
 * Los inserts de ataque van con return=minimal: con RETURNING la política de SELECT también rechazaría la fila
 * y escondería un WITH CHECK roto (lo mostró la mutación M7).
 */
const rlsDenied = (r: RestResult) => r.status >= 400 && /row-level security|permission denied/i.test(r.error ?? "");

/**
 * Tablas 1:1 con la ONG (pk = tenant_id, ej. tenant_branding de 0044): ya hay una fila sembrada por ONG, así que no
 * existe una fila "fresca" que pueda entrar. Para estas:
 * - un insert PERMITIDO choca con la clave (409 duplicate key). Postgres evalúa el WITH CHECK de la RLS antes de la
 *   unicidad, así que el 409 prueba que la RLS dejó pasar la fila;
 * - un insert DENEGADO tiene que ser rechazo por RLS, como en el resto;
 * - "¿entró la fila?" no se mira por clave (la sembrada ya está): lo cubre la huella de cada test.
 */
const ONE_PER_TENANT: ReadonlySet<string> = new Set(["tenant_branding"]);
const dupKey = (r: RestResult) => r.status === 409 && /duplicate key/i.test(r.error ?? "");
/** ¿Hay en la base una fila nueva con la clave de `row`? Siempre false en las tablas 1:1 (ver arriba). */
const landedRow = async (t: string, row: Record<string, unknown>) => (ONE_PER_TENANT.has(t) ? null : rowJson(t, String(row[pkOf[t]])));

/** Huella (md5 por tabla) de TODAS las filas de las ONG dadas, incluido su contador. Lectura como postgres (sin RLS). */
async function fingerprint(keys: TenantKey[]): Promise<Record<string, string>> {
  const ids = keys.map(tid);
  const out: Record<string, string> = {};
  for (const t of [...tables, "tenant_counters"]) {
    const { rows } = await db.query(
      `select md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) h, count(*)::int n from public.${t} x where tenant_id = any($1::uuid[])`,
      [ids],
    );
    out[t] = `${rows[0].n}:${rows[0].h}`;
  }
  return out;
}

/** Todos los ids sembrados de una ONG (filas, usuarios y la ONG): no pueden aparecer en respuestas de otra. */
function secretsOf(k: TenantKey): string[] {
  const users = ROLE_KEYS.map((r) => seeded.users[`${k}:${r}`].id);
  return [tid(k), ...Object.values(seeded.rowIds[k]), ...users];
}

const leaks = (r: RestResult, k: TenantKey) => {
  const text = JSON.stringify(r.rows) + (r.error ?? "");
  return secretsOf(k).filter((s) => text.includes(s));
};

type Actor = { name: string; tenant: TenantKey; api: Rest; userId?: string };
function actors(): Actor[] {
  const out: Actor[] = [];
  for (const k of TENANT_KEYS) {
    for (const r of ROLE_KEYS) out.push({ name: `${k}:${r}`, tenant: k, api: asUser(seeded, k, r), userId: seeded.users[`${k}:${r}`].id });
    out.push({ name: `${k}:tenant_service`, tenant: k, api: restAs(signTenantServiceJwt(tid(k), 600)) });
  }
  return out;
}

// ------------------------------------------------------------------------------------ (b) cruces

describe("(b) cruces entre ONG: A→B, A→C, B→A, B→C, C→A, C→B × 5 roles + tenant_service × cada tabla", () => {
  test("select, insert, update y delete sobre otra ONG: siempre 0 filas o error, y ninguna ONG cambia", async () => {
    // filas frescas de cada ONG víctima, generadas ANTES de la huella (pueden crear padres en esa ONG)
    const victimRows: Record<string, Record<string, Record<string, unknown>>> = {};
    for (const t of tables) {
      victimRows[t] = {};
      for (const y of TENANT_KEYS) victimRows[t][y] = await freshRow(y, t);
    }
    const before = await fingerprint(TENANT_KEYS);
    const fails: string[] = [];
    for (const t of tables) {
      await Promise.all(
        actors().flatMap((a) =>
          others(a.tenant).map(async (y) => {
            const tag = `${t} ${a.name}→${y}`;
            const byId = await a.api.select(t, match(t, idOf(y, t)));
            if (byId.rows.length) fails.push(`${tag} select por id: ${byId.rows.length}`);
            const byTenant = await a.api.select(t, `tenant_id=eq.${tid(y)}`);
            if (byTenant.rows.length) fails.push(`${tag} select tenant_id=eq: ${byTenant.rows.length}`);
            const widen = await a.api.select(t, `or=(tenant_id.eq.${tid(y)},${pkOf[t]}.eq.${encodeURIComponent(idOf(y, t))})`);
            if (widen.rows.length) fails.push(`${tag} select or=: ${widen.rows.length}`);
            const row = withAuthor(victimRows[t][y], a.userId);
            const ins = await a.api.insertMinimal(t, row);
            if (!rlsDenied(ins) || (await landedRow(t, row))) fails.push(`${tag} insert con tenant_id ajeno: ${ins.status} ${ins.error ?? ""}`);
            const up = await a.api.update(t, match(t, idOf(y, t)), { tenant_id: tid(y) });
            if (up.rows.length) fails.push(`${tag} update: ${up.rows.length}`);
            const del = await a.api.remove(t, match(t, idOf(y, t)));
            if (del.rows.length) fails.push(`${tag} delete: ${del.rows.length}`);
            const move = await a.api.update(t, match(t, idOf(a.tenant, t)), { tenant_id: tid(y) });
            if (!deniedOrEmpty(move)) fails.push(`${tag} mover fila propia: ${move.status} ${move.rows.length}`);
          }),
        ),
      );
    }
    report(fails);
    expect(await fingerprint(TENANT_KEYS)).toEqual(before);
  }, T);

  test("C (suspendida): ningún actor lee, escribe ni borra nada propio", async () => {
    const cRows: Record<string, Record<string, unknown>> = {};
    for (const t of tables) cRows[t] = await freshRow("C", t);
    const before = await fingerprint(["C"]);
    const fails: string[] = [];
    for (const t of tables) {
      await Promise.all(
        actors()
          .filter((a) => a.tenant === "C")
          .map(async (a) => {
            const sel = await a.api.select(t, "select=*");
            if (!deniedOrEmpty(sel)) fails.push(`${t} ${a.name} select: ${sel.rows.length}`);
            const row = withAuthor(cRows[t], a.userId);
            const ins = await a.api.insertMinimal(t, row);
            if (!rlsDenied(ins) || (await landedRow(t, row))) fails.push(`${t} ${a.name} insert: ${ins.status} ${ins.error ?? ""}`);
            const up = await a.api.update(t, match(t, idOf("C", t)), { tenant_id: tid("C") });
            const del = await a.api.remove(t, match(t, idOf("C", t)));
            if (up.rows.length || del.rows.length) fails.push(`${t} ${a.name} update/delete: ${up.rows.length}/${del.rows.length}`);
          }),
      );
    }
    report(fails);
    expect(await fingerprint(["C"])).toEqual(before);
  }, T);

  test("insert masivo: un lote de filas propias entra; un lote con una fila de otra ONG falla entero por RLS", async () => {
    const fails: string[] = [];
    const landedOf = async (t: string, rows: Record<string, unknown>[]) =>
      (await Promise.all(rows.map((r) => landedRow(t, r)))).filter(Boolean).length;
    for (const t of tables) {
      // control positivo: tenant_service de A inserta un lote de 2 filas frescas de A donde el código inserta (0040);
      // sin RETURNING, como supabase-js sin .select(). Donde no inserta, el lote se rechaza.
      const taken = new Set<string>();
      const own = [await freshRow("A", t, undefined, taken), await freshRow("A", t, undefined, taken)];
      const ok = await restAs(signTenantServiceJwt(tid("A"), 600)).insertMinimal(t, own);
      if (!tenantServiceCan(t, "insert")) {
        if (!rlsDenied(ok) || (await landedOf(t, own))) fails.push(`${t} tenant_service (sin insert) insertó: ${ok.status} ${ok.error ?? ""}`);
      } else if (ONE_PER_TENANT.has(t)) {
        if (!dupKey(ok)) fails.push(`${t} control positivo (1:1, esperado 409 por la clave): ${ok.status} ${ok.error ?? ""}`);
      } else if (ok.status !== 201 || (await landedOf(t, own)) !== 2) fails.push(`${t} control positivo: ${ok.status} ${ok.error ?? ""}`);
      if (!ONE_PER_TENANT.has(t)) await fresh.remove(t, own.map((r) => String(r[pkOf[t]])));
      for (const a of actors().filter((x) => x.tenant === "A")) {
        const batch = [await freshRow("A", t, a.userId), await freshRow("B", t, a.userId)];
        // 1:1: la fila propia chocaría primero con la clave (409) y escondería la RLS; la ajena va primero
        if (ONE_PER_TENANT.has(t)) batch.reverse();
        // mismas columnas en ambas filas (PostgREST exige claves uniformes en un insert masivo)
        const res = await a.api.insertMinimal(t, batch);
        const landed = await landedOf(t, batch);
        if (!rlsDenied(res) || landed) fails.push(`${t} ${a.name}: ${res.status} entraron=${landed} ${res.error ?? ""}`);
      }
    }
    report(fails);
  }, T);
});

// ------------------------------------------------------------------------------------ (a) propia ONG

type Who = Permission | "staff" | null;
type Access = { select: Who; insert: Who; update: Who; delete: Who };

/** Roles con algún permiso en permissions.ts (= staff). El paciente no tiene ninguno. */
const STAFF = ROLES.filter((r) => Object.values(PERMISSIONS).some((rs) => rs.includes(r)));
const allows = (w: Who, r: RoleKey) => (w === null ? false : w === "staff" ? STAFF.includes(r) : can(r, w));

/**
 * Tabla → permiso de permissions.ts que habilita cada comando sobre la fila SEMBRADA de la ONG.
 * Los roles salen de permissions.ts (no se escriben dos veces). Los permisos "propios" del médico no aplican:
 * la fila sembrada no es de su agenda. Los borrados del panel van por el servidor; en la base solo
 * org_documents tiene política de DELETE.
 */
const ACCESS: Record<string, Access> = {
  appointments: { select: "turnos.todos", insert: "turnos.todos", update: "turnos.todos", delete: null },
  asociacion_borradores: { select: null, insert: null, update: null, delete: null },
  business_settings: { select: "staff", insert: null, update: null, delete: null },
  case_events: { select: "expedientes.todos", insert: "expedientes.todos", update: "expedientes.todos", delete: null },
  // 0051: historia clínica; solo la lee el servidor (tenant_service), sin permisos de authenticated.
  clinical_admissions: { select: null, insert: null, update: null, delete: null },
  clinical_documents: { select: null, insert: null, update: null, delete: null },
  clinical_evolutions: { select: null, insert: null, update: null, delete: null },
  clinical_templates: { select: null, insert: null, update: null, delete: null },
  consents: { select: "bandeja", insert: "bandeja", update: null, delete: null },
  contacts: { select: "socios.todos", insert: "socios.editar", update: "socios.editar", delete: null },
  conversations: { select: "bandeja", insert: null, update: "bandeja", delete: null },
  dispensations: { select: "dispensario", insert: "dispensario", update: "dispensario", delete: null },
  doctor_availability: { select: "staff", insert: "horarios.todos", update: "horarios.todos", delete: null },
  doctor_time_off: { select: "staff", insert: "horarios.todos", update: "horarios.todos", delete: null },
  doctors: { select: "staff", insert: "medicos.gestionar", update: "medicos.gestionar", delete: null },
  finance_accounts: { select: "finanzas", insert: null, update: "finanzas", delete: null },
  finance_categories: { select: "finanzas", insert: "finanzas", update: "finanzas", delete: null },
  finance_movements: { select: "finanzas", insert: "finanzas", update: null, delete: null },
  lead_events: { select: "bandeja", insert: "bandeja", update: null, delete: null },
  leads: { select: "bandeja", insert: "bandeja", update: "bandeja", delete: null },
  member_payments: { select: "finanzas", insert: "finanzas", update: null, delete: null },
  members: { select: "socios.todos", insert: "socios.editar", update: "socios.editar", delete: null },
  messages: { select: "bandeja", insert: "bandeja", update: null, delete: null },
  org_documents: { select: "ajustes", insert: "ajustes", update: null, delete: "ajustes" },
  // 0036: se quitó "profiles: staff lee directorio" (spec §6.2). El directorio lo lee el front office (Presidente y
  // Administración, igual que la bandeja); el resto ve solo su fila (la fila sembrada es la del presidente).
  profiles: { select: "bandeja", insert: null, update: null, delete: null },
  public_submissions: { select: null, insert: null, update: null, delete: null },
  purchase_items: { select: "finanzas", insert: "finanzas", update: null, delete: null },
  purchases: { select: "finanzas", insert: "finanzas", update: null, delete: null },
  reprocann_cases: { select: "expedientes.todos", insert: "expedientes.todos", update: "expedientes.todos", delete: null },
  stock_movements: { select: "finanzas", insert: "finanzas", update: null, delete: null },
  strains: { select: "catalogo", insert: "catalogo", update: "catalogo", delete: null },
  suppliers: { select: "finanzas", insert: "finanzas", update: "finanzas", delete: null },
  supplies: { select: "finanzas", insert: "finanzas", update: "finanzas", delete: null },
  // 0035: solo el Presidente lee los usuarios de su ONG; las altas y cambios los hace el servidor (service_role).
  tenant_users: { select: "roles", insert: null, update: null, delete: null },
  // 0044: marca de la ONG; la base deja leer y escribir solo a is_admin() (Presidente), sin DELETE.
  tenant_branding: { select: "ajustes", insert: "ajustes", update: "ajustes", delete: null },
};

/** Tablas del catálogo sin expectativa: una tabla nueva obliga a declarar quién la usa. */
const missingAccess = (catalog: string[]) => catalog.filter((t) => !(t in ACCESS));

describe("(a) dentro de la propia ONG: resultado según permissions.ts (A y B)", () => {
  test("toda tabla del catálogo tiene expectativa declarada", () => {
    expect(missingAccess(tables)).toEqual([]);
    expect(Object.keys(ACCESS).filter((t) => !tables.includes(t))).toEqual([]);
  });

  test("meta: una tabla nueva (transacción revertida) aparece en el catálogo sin expectativa", async () => {
    await db.query("begin");
    try {
      await db.query("create table public.zz_matrix_probe (id uuid primary key, tenant_id uuid)");
      expect(missingAccess(await tenantTables(db))).toEqual(["zz_matrix_probe"]);
    } finally {
      await db.query("rollback");
    }
  });

  test("select de la fila propia", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      for (const t of tables) {
        await Promise.all(
          ROLE_KEYS.map(async (r) => {
            const res = await asUser(seeded, k, r).select(t, match(t, idOf(k, t)));
            const sees = res.rows.length === 1;
            if (sees !== allows(ACCESS[t].select, r)) fails.push(`${k} ${t}/${r}: ve=${sees} esperado=${allows(ACCESS[t].select, r)} ${res.error ?? ""}`);
            if (tenantsIn(res).some((x) => x !== tid(k))) fails.push(`${k} ${t}/${r}: fila de otra ONG`);
          }),
        );
      }
    }
    report(fails);
  }, T);

  test("update (sin cambios de datos) de la fila propia", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      for (const t of tables) {
        for (const r of ROLE_KEYS) {
          const res = await asUser(seeded, k, r).update(t, match(t, idOf(k, t)), { tenant_id: tid(k) });
          const did = res.rows.length === 1;
          if (did !== allows(ACCESS[t].update, r)) fails.push(`${k} ${t}/${r}: actualizó=${did} esperado=${allows(ACCESS[t].update, r)} ${res.error ?? ""}`);
        }
      }
    }
    report(fails);
  }, T);

  test("insert de una fila fresca en la propia ONG: 201 si la matriz lo permite, rechazo por RLS si no", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      for (const t of tables) {
        for (const r of ROLE_KEYS) {
          const row = await freshRow(k, t, seeded.users[`${k}:${r}`].id);
          const res = await asUser(seeded, k, r).insert(t, row);
          const landed = await landedRow(t, row);
          if (allows(ACCESS[t].insert, r) && ONE_PER_TENANT.has(t)) {
            if (!dupKey(res)) fails.push(`${k} ${t}/${r}: esperado 409 por la clave (la RLS dejó pasar), ${res.status} ${res.error ?? ""}`);
          } else if (allows(ACCESS[t].insert, r)) {
            if (res.status !== 201 || landed?.tenant_id !== tid(k)) fails.push(`${k} ${t}/${r}: esperado 201, ${res.status} ${res.error ?? ""}`);
          } else if (!rlsDenied(res) || landed) fails.push(`${k} ${t}/${r}: esperado rechazo por RLS, ${res.status} ${res.error ?? ""}`);
          if (landed) await fresh.remove(t, [String(row[pkOf[t]])]);
        }
      }
    }
    report(fails);
  }, T);

  // Desde 0040 tenant_service tiene solo lo que usa el código (tenant-service-grants.json): cada comando concedido
  // funciona sobre la fila propia y cada comando no concedido se rechaza. La matriz completa (también delete) está en
  // tenant-service-trim.db.test.ts.
  test("tenant_service lee, inserta y actualiza en su ONG (A y B) solo donde el código lo hace", async () => {
    const fails: string[] = [];
    for (const k of ["A", "B"] as const) {
      const api = restAs(signTenantServiceJwt(tid(k), 600));
      for (const t of tables) {
        const sel = await api.select(t, match(t, idOf(k, t)));
        if (tenantServiceCan(t, "select") ? sel.rows.length !== 1 : !rlsDenied(sel)) fails.push(`${k} ${t} select: ${sel.status} ${sel.rows.length} ${sel.error ?? ""}`);
        const up = await api.update(t, match(t, idOf(k, t)), { tenant_id: tid(k) });
        if (tenantServiceCan(t, "update")) {
          // única excepción: finance_movements y compras rechazan todo UPDATE por su trigger de inmutabilidad (no la RLS)
          const immutable = /no se editan ni se borran/.test(up.error ?? "");
          if (up.rows.length !== 1 && !immutable) fails.push(`${k} ${t} update: ${up.status} ${up.rows.length} ${up.error ?? ""}`);
        } else if (up.rows.length || !rlsDenied(up)) fails.push(`${k} ${t} (sin update) update: ${up.status} ${up.rows.length}`);
        const row = await freshRow(k, t);
        const ins = await api.insertMinimal(t, row);
        const landed = await landedRow(t, row);
        if (tenantServiceCan(t, "insert") && ONE_PER_TENANT.has(t)) {
          if (!dupKey(ins)) fails.push(`${k} ${t} insert (1:1, esperado 409 por la clave): ${ins.status} ${ins.error}`);
        } else if (tenantServiceCan(t, "insert")) {
          if (ins.status !== 201 || landed?.tenant_id !== tid(k)) fails.push(`${k} ${t} insert: ${ins.status} ${ins.error}`);
        } else if (!rlsDenied(ins) || landed) fails.push(`${k} ${t} (sin insert) insert: ${ins.status}`);
        if (landed) await fresh.remove(t, [String(row[pkOf[t]])]);
      }
    }
    report(fails);
  }, T);

});

// ------------------------------------------------------------------------------------ (c) embebidos

describe("(c) embebidos de PostgREST por cada FK del catálogo", () => {
  test("hijo→padre y padre→hijos (con !inner y filtro a otra ONG): ningún tenant_id ajeno anidado", async () => {
    const { rows: fks } = await db.query<{ child: string; parent: string; name: string }>(`
      select c.relname child, p.relname parent, k.conname name
      from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
      where k.contype = 'f' and k.connamespace = 'public'::regnamespace and p.relnamespace = 'public'::regnamespace
        and p.relname <> all($1::text[]) and c.relname <> all($1::text[])
      order by 1, 3`, [PLATFORM_TABLES]);
    expect(fks.length).toBeGreaterThan(40);
    const collect = (v: unknown, out: string[]) => {
      if (Array.isArray(v)) v.forEach((x) => collect(x, out));
      else if (v && typeof v === "object") {
        for (const [key, x] of Object.entries(v)) {
          if (key === "tenant_id") out.push(String(x));
          else collect(x, out);
        }
      }
      return out;
    };
    const fails: string[] = [];
    const viewers = actors().filter((a) => a.tenant === "A" && (a.name.endsWith("presidente") || a.name.endsWith("tenant_service") || a.name.endsWith("tesoreria")));
    for (const fk of fks) {
      await Promise.all(
        viewers.map(async (a) => {
          const down = await a.api.select(fk.child, `select=tenant_id,${fk.parent}!${fk.name}(*)`);
          const up = await a.api.select(fk.parent, `select=tenant_id,${fk.child}!${fk.name}(*)`);
          // 0040: tenant_service solo lee las tablas que el código lee; si falta una de las dos, PostgREST rechaza todo
          const tsBlind = a.name.endsWith("tenant_service") && !(tenantServiceCan(fk.child, "select") && tenantServiceCan(fk.parent, "select"));
          for (const [dir, r] of [["hijo→padre", down], ["padre→hijos", up]] as const) {
            if (tsBlind) {
              if (r.status !== 403 || r.rows.length) fails.push(`${fk.name} ${a.name} ${dir}: esperado 403 (sin select), ${r.status}`);
              continue;
            }
            if (r.status !== 200) fails.push(`${fk.name} ${a.name} ${dir}: ${r.status} ${r.error}`);
            const bad = collect(r.rows, []).filter((x) => x !== tid("A"));
            if (bad.length) fails.push(`${fk.name} ${a.name} ${dir}: tenant ajeno ${[...new Set(bad)]}`);
          }
          const inner = await a.api.select(fk.child, `select=tenant_id,${fk.parent}!${fk.name}!inner(tenant_id)&${fk.parent}.tenant_id=eq.${tid("B")}`);
          if (inner.rows.length) fails.push(`${fk.name} ${a.name} !inner a B: ${inner.rows.length}`);
        }),
      );
    }
    report(fails);
  }, T);
});

// ------------------------------------------------------------------------------------ (d) RPC del catálogo

type Ids = (t: string) => string;
/**
 * Por cada función de public ejecutable por authenticated (salvo triggers): variantes de argumentos con ids de
 * la ONG víctima (`f`), mezcladas con ids propios (`o`) donde la RPC valida varios. Una RPC nueva sin entrada
 * hace fallar el test (hay que declararle sus casos de ataque).
 */
const RPC_CASES: Record<string, (o: Ids, f: Ids) => object[]> = {
  advance_case: (_o, f) => [
    { p_case_id: f("reprocann_cases"), p_new_status: "rechazado", p_approved_at: null, p_expires_at: null, p_events: [], p_omit_pending: false, p_from_status: "nuevo" },
  ],
  create_case: (o, f) => [
    { p_case: { contact_id: f("contacts") }, p_event: { message: "x" } },
    { p_case: { contact_id: o("contacts"), member_id: f("members"), doctor_id: f("doctors"), appointment_id: f("appointments") }, p_event: { message: "x" } },
  ],
  requeue_reminders: (_o, f) => [{ p_case_id: f("reprocann_cases"), p_events: [] }],
  finance_register_member_payment: (o, f) => [
    { p_member_id: f("members"), p_period: "2032-01", p_account: o("finance_accounts"), p_amount: 1, p_paid_on: null, p_note: "" },
    { p_member_id: o("members"), p_period: "2032-02", p_account: f("finance_accounts"), p_amount: 1, p_paid_on: null, p_note: "" },
  ],
  finance_transfer: (o, f) => [
    { p_from: f("finance_accounts"), p_to: o("finance_accounts"), p_amount: 1, p_occurred_on: null, p_description: "" },
    { p_from: o("finance_accounts"), p_to: f("finance_accounts"), p_amount: 1, p_occurred_on: null, p_description: "" },
  ],
  finance_register_purchase: (o, f) => [
    { p_supplier: f("suppliers"), p_account: o("finance_accounts"), p_purchased_on: null, p_notes: "", p_items: [{ supply_id: o("supplies"), quantity: 1, unit_price: 1 }], p_receipt_path: null },
    { p_supplier: null, p_account: f("finance_accounts"), p_purchased_on: null, p_notes: "", p_items: [{ supply_id: o("supplies"), quantity: 1, unit_price: 1 }], p_receipt_path: null },
    { p_supplier: null, p_account: o("finance_accounts"), p_purchased_on: null, p_notes: "", p_items: [{ supply_id: f("supplies"), quantity: 1, unit_price: 1 }], p_receipt_path: null },
  ],
  lead_drawer: (_o, f) => [{ p_lead_id: f("leads") }],
  is_my_patient: (_o, f) => [{ p_contact: f("contacts") }],
  // solo devuelve un booleano de estado (excepción aceptada en la guardia: DEFINER_TENANT_PARAM_ALLOWED)
  tenant_is_active: () => [{ p_tenant: TENANTS.B.id }],
  // next_tenant_counter ya no está: desde 0034 authenticated no la ejecuta (ver edge.db.test.ts y tenancy-core.db.test.ts)
  can_clinical: () => [{}],
  can_finance: () => [{}],
  can_front_office: () => [{}],
  current_app_role: () => [{}],
  current_tenant_id: () => [{}],
  is_admin: () => [{}],
  is_staff: () => [{}],
  my_doctor_id: () => [{}],
  // 0050: sin argumentos, security invoker; la RLS filtra por ONG (quotas-alerts.db.test.ts prueba que no trae cajas de otra)
  finance_account_balances: () => [{}],
  // sole_active_tenant ya no está: 0041 la borró (ver tenant-service-trim.db.test.ts)
};

describe("(d) cada RPC ejecutable por authenticated, con ids de otra ONG", () => {
  let rpcs: string[];
  beforeAll(async () => {
    const { rows } = await db.query<{ name: string }>(`
      select distinct p.proname as name from pg_proc p
      where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
        and p.prorettype <> 'trigger'::regtype and has_function_privilege('authenticated', p.oid, 'execute')
      order by 1`);
    rpcs = rows.map((r) => r.name);
  });

  test("toda RPC del catálogo tiene casos de ataque declarados", () => {
    expect(rpcs.filter((f) => !(f in RPC_CASES))).toEqual([]);
    expect(Object.keys(RPC_CASES).filter((f) => !rpcs.includes(f)), "casos de RPC que authenticated ya no ejecuta").toEqual([]);
    expect(rpcs.length).toBeGreaterThan(10);
  });

  // Los builders reciben marcadores en lugar de ids; acá se llenan con ids de la víctima, inexistentes o propios.
  const OWN = "##";
  const VICTIM = "@@";
  const template = (fn: string) =>
    RPC_CASES[fn]((t) => `${OWN}${t}${OWN}`, (t) => `${VICTIM}${t}${VICTIM}`).map((a) => JSON.stringify(a));
  const usesVictim = (tpl: string) => tpl.includes(VICTIM);
  async function fill(tpl: string, own: (t: string) => Promise<string>, victim: (t: string) => Promise<string>): Promise<object> {
    let out = tpl;
    for (const [mark, f] of [[OWN, own], [VICTIM, victim]] as const) {
      const re = new RegExp(`${mark}(\\w+)${mark}`);
      for (let m = out.match(re); m; m = out.match(re)) out = out.replace(m[0], await f(m[1]));
    }
    return JSON.parse(out);
  }
  /** Tablas con estado que una RPC exitosa consume (un expediente activo por contacto, período por socio, estado del expediente): id fresco. */
  const STATEFUL = ["contacts", "members", "reprocann_cases"];
  const ownId = (k: TenantKey) => async (t: string) => (STATEFUL.includes(t) ? fresh.parent(tid(k), t) : idOf(k, t));
  const missing = async () => randomUUID();
  const outcome = (r: RestResult) => JSON.stringify({ status: r.status, error: r.error ?? null, rows: r.rows });

  test("con ids de otra ONG: mismo resultado que con ids inexistentes, sin fugas y la víctima intacta", async () => {
    const fails: string[] = [];
    let compared = 0;
    for (const victim of TENANT_KEYS) {
      const before = await fingerprint([victim]);
      for (const a of actors().filter((x) => x.tenant !== victim && !x.name.endsWith("tenant_service"))) {
        for (const fn of rpcs) {
          for (const tpl of template(fn)) {
            const r = await a.api.rpc(fn, await fill(tpl, ownId(a.tenant), async (t) => idOf(victim, t)));
            const l = leaks(r, victim).filter((s) => !(fn === "tenant_is_active" && s === tid(victim)));
            if (l.length) fails.push(`${fn} ${a.name}→${victim}: filtra ${l.join(",")}`);
            if (!usesVictim(tpl)) continue;
            const m = await a.api.rpc(fn, await fill(tpl, ownId(a.tenant), missing));
            compared++;
            if (outcome(r) !== outcome(m)) fails.push(`${fn} ${a.name}→${victim}: distinto que con id inexistente\n  ajeno: ${outcome(r)}\n  inexistente: ${outcome(m)}`);
          }
        }
      }
      const after = await fingerprint([victim]);
      if (JSON.stringify(after) !== JSON.stringify(before)) fails.push(`${victim} cambió: ${Object.keys(after).filter((t) => after[t] !== before[t])}`);
    }
    expect(compared).toBeGreaterThan(100);
    report(fails);
  }, T);

  test("control positivo: la misma llamada con ids propios funciona (presidente de A y de B)", async () => {
    const fails: string[] = [];
    let calls = 0;
    for (const k of ["A", "B"] as const) {
      // una segunda caja propia: las transferencias necesitan origen y destino distintos
      const alt = await fresh.parent(tid(k), "finance_accounts");
      const asOwn = async (t: string) => (t === "finance_accounts" ? alt : ownId(k)(t));
      const api = asUser(seeded, k, "presidente");
      for (const fn of rpcs) {
        for (const tpl of template(fn).filter(usesVictim)) {
          const r = await api.rpc(fn, await fill(tpl, ownId(k), asOwn));
          calls++;
          if (r.status >= 300 || r.error) fails.push(`${fn} ${k}: ${r.status} ${r.error ?? ""}`);
        }
      }
    }
    expect(calls).toBeGreaterThan(20);
    report(fails);
  }, T);
});

// ------------------------------------------------------------------------------------ (f) JWT

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const decode = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());
/** Reemplaza el payload de un token conservando su firma original (inválida para el nuevo payload). */
const tamper = (jwt: string, patch: Record<string, unknown>) => {
  const [h, , s] = jwt.split(".");
  return `${h}.${b64({ ...decode(jwt), ...patch })}.${s}`;
};
const signWith = (secret: string, claims: object) => {
  const head = b64({ alg: "HS256", typ: "JWT" });
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ iat: now, exp: now + 300, ...claims });
  return `${head}.${body}.${createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url")}`;
};

describe("(f) JWT falsificados o mal formados", () => {
  const sees = async (token: string) => {
    const out: string[] = [];
    const api = restAs(token);
    for (const t of tables) {
      const r = await api.select(t, "select=*");
      if (!deniedOrEmpty(r)) out.push(`${t}: ${r.rows.length}`);
    }
    return out;
  };

  test("firma inválida: 401 en todos los casos", async () => {
    const userTok = seeded.users["A:presidente"].token;
    const now = Math.floor(Date.now() / 1000);
    const forged: Record<string, string> = {
      "token de usuario con role=tenant_service y tenant B (firma original)": tamper(userTok, { role: "tenant_service", tenant_id: TENANTS.B.id }),
      "token de usuario con app_metadata.tenant_id=B (firma original)": tamper(userTok, { app_metadata: { tenant_id: TENANTS.B.id } }),
      "token de usuario con role=service_role (firma original)": tamper(userTok, { role: "service_role" }),
      "tenant_service firmado con otro secreto": signWith("otro-secreto-de-al-menos-32-caracteres!!", { role: "tenant_service", tenant_id: TENANTS.B.id }),
      "service_role firmado con otro secreto": signWith("otro-secreto-de-al-menos-32-caracteres!!", { role: "service_role" }),
      "alg none": `${b64({ alg: "none", typ: "JWT" })}.${b64({ role: "tenant_service", tenant_id: TENANTS.B.id, exp: now + 300 })}.`,
      // PostgREST tolera 30 s de desfase de reloj: se vence 2 minutos antes
      "tenant_service vencido": signJwt({ role: "tenant_service", tenant_id: TENANTS.A.id, exp: now - 120 }),
      "usuario vencido": signJwt({ sub: seeded.users["A:presidente"].id, role: "authenticated", aud: "authenticated", app_metadata: { tenant_id: TENANTS.A.id }, exp: now - 120 }),
    };
    const fails: string[] = [];
    for (const [name, tok] of Object.entries(forged)) {
      for (const t of ["contacts", "profiles", "finance_movements"]) {
        const r = await restAs(tok).select(t, "select=*");
        if (r.status !== 401 || r.rows.length) fails.push(`${name} / ${t}: ${r.status} ${r.rows.length}`);
      }
      const rpc = await restAs(tok).rpc("current_tenant_id", {});
      if (rpc.status !== 401) fails.push(`${name} / rpc: ${rpc.status}`);
    }
    report(fails);
  }, T);

  test("firma válida pero claims que no dan ONG: no ven nada en ninguna tabla", async () => {
    const userA = seeded.users["A:presidente"];
    const userB = seeded.users["B:presidente"];
    const base = { aud: "authenticated", role: "authenticated" };
    const cases: Record<string, string> = {
      "user_metadata.tenant_id": signJwt({ ...base, sub: userA.id, user_metadata: { tenant_id: TENANTS.A.id } }, 300),
      "tenant_id de primer nivel en usuario normal": signJwt({ ...base, sub: userA.id, tenant_id: TENANTS.A.id }, 300),
      "app_metadata de A con sub de un usuario de B": signJwt({ ...base, sub: userB.id, app_metadata: { tenant_id: TENANTS.A.id } }, 300),
      "app_metadata de ONG inexistente": signJwt({ ...base, sub: userA.id, app_metadata: { tenant_id: randomUUID() } }, 300),
      "app_metadata de C suspendida": signJwt({ ...base, sub: seeded.users["C:presidente"].id, app_metadata: { tenant_id: TENANTS.C.id } }, 300),
      "tenant_service sin tenant_id": signTenantServiceJwt(null, 300),
      "tenant_service de ONG inexistente": signTenantServiceJwt(randomUUID(), 300),
      "tenant_service de C suspendida": signTenantServiceJwt(TENANTS.C.id, 300),
      "tenant_service con tenant_id no uuid": signJwt({ role: "tenant_service", tenant_id: "x' or '1'='1" }, 300),
      "tenant_service con tenant_id lista": signJwt({ role: "tenant_service", tenant_id: [TENANTS.A.id, TENANTS.B.id] }, 300),
      "tenant_service con tenant_id objeto": signJwt({ role: "tenant_service", tenant_id: { id: TENANTS.A.id } }, 300),
      "tenant_service con tenant solo en app_metadata": signJwt({ role: "tenant_service", app_metadata: { tenant_id: TENANTS.A.id } }, 300),
    };
    const fails: string[] = [];
    for (const [name, tok] of Object.entries(cases)) for (const f of await sees(tok)) fails.push(`${name} → ${f}`);
    report(fails);
  }, T);
});

// ------------------------------------------------------------------------------------ (g) concurrencia

describe("(g) concurrencia entre ONG por la API", () => {
  test("A y B dispensan 15 veces cada una en paralelo: tickets consecutivos por ONG, sin saltos ni repetidos", async () => {
    // Los controles positivos de arriba borran dispensas de prueba, así que la base puede tener huecos viejos.
    // Se mira el contador de cada ONG antes y los tickets que recibieron estas 15 altas.
    const counter = async (k: TenantKey) =>
      Number((await db.query("select coalesce(max(value), 0)::int v from public.tenant_counters where tenant_id = $1 and key = 'ticket'", [tid(k)])).rows[0].v);
    const start = { A: await counter("A"), B: await counter("B") };
    const make = (k: TenantKey) => () =>
      asUser(seeded, k, "administracion").insert("dispensations", {
        member_id: idOf(k, "members"),
        member_dni: "D",
        member_name: "Socio",
        strain_id: idOf(k, "strains"),
        strain_name: "Cepa",
        quantity: 1,
      });
    const jobs = Array.from({ length: 15 }, () => [make("A"), make("B")]).flat();
    const res = await Promise.all(jobs.map((j) => j()));
    expect(res.filter((r) => r.status !== 201).map((r) => r.error)).toEqual([]);
    for (const k of ["A", "B"] as const) {
      const got = res
        .map((r) => r.rows[0] as { tenant_id: string; ticket_number: number })
        .filter((x) => x.tenant_id === tid(k))
        .map((x) => Number(x.ticket_number))
        .sort((a, b) => a - b);
      expect(got, k).toEqual(Array.from({ length: 15 }, (_, i) => start[k] + i + 1));
    }
  }, T);

  test("altas paralelas de contactos de A, B y tenant_service quedan cada una en su ONG", async () => {
    const tag = `par-${randomUUID().slice(0, 8)}`;
    const jobs: Promise<RestResult>[] = [];
    for (let i = 0; i < 10; i++) {
      jobs.push(asUser(seeded, "A", "presidente").insert("contacts", { display_name: `${tag}-A` }));
      jobs.push(asUser(seeded, "B", "administracion").insert("contacts", { display_name: `${tag}-B` }));
      jobs.push(restAs(signTenantServiceJwt(tid("A"))).insert("contacts", { display_name: `${tag}-A` }));
      jobs.push(restAs(signTenantServiceJwt(tid("B"))).insert("contacts", { display_name: `${tag}-B` }));
    }
    const res = await Promise.all(jobs);
    expect(res.every((r) => r.status === 201)).toBe(true);
    const { rows } = await db.query("select display_name, tenant_id, count(*)::int n from public.contacts where display_name like $1 group by 1, 2 order by 1", [`${tag}%`]);
    expect(rows).toEqual([
      { display_name: `${tag}-A`, tenant_id: tid("A"), n: 20 },
      { display_name: `${tag}-B`, tenant_id: tid("B"), n: 20 },
    ]);
  }, T);
});

// ------------------------------------------------------------------------------------ (h) tablas de plataforma

/**
 * Tablas de plataforma (guard.ts PLATFORM_TABLES). Las de identidad (0035) no las toca nadie de la ONG ni
 * tenant_service ni anon: las usa solo el servidor con service_role. tenants/tenant_domains/tenant_counters se
 * prueban en tenancy-core.db.test.ts (lectura acotada de la propia ONG). tenant_slug_redirects (0038) tampoco la toca
 * nadie de la ONG: la usa el servidor para redirigir slugs viejos.
 */
const PLATFORM_ACCESS: Record<string, "sin_acceso" | "tenancy-core"> = {
  tenants: "tenancy-core",
  tenant_domains: "tenancy-core",
  tenant_counters: "tenancy-core",
  password_resets: "sin_acceso",
  login_throttle: "sin_acceso",
  platform_admins: "sin_acceso",
  tenant_slug_redirects: "sin_acceso",
  tenant_integrations: "sin_acceso",
  tenant_usage_daily: "sin_acceso",
  tenant_limits: "sin_acceso",
  plans: "sin_acceso",
  platform_audit_log: "sin_acceso",
  platform_alerts: "sin_acceso",
  support_access_settings: "sin_acceso",
  support_access_grants: "sin_acceso",
};

describe("(h) tablas de identidad de plataforma: sin acceso para authenticated, tenant_service ni anon", () => {
  test("toda tabla de plataforma tiene expectativa declarada", () => {
    expect([...PLATFORM_TABLES].sort()).toEqual(Object.keys(PLATFORM_ACCESS).sort());
  });

  test("select, insert, update y delete: 15 usuarios + tenant_service de A/B/C + anon → rechazo o 0 filas, y nada cambia", async () => {
    const victim = seeded.users["A:paciente"].id;
    const presA = seeded.users["A:presidente"].id;
    const resetId = randomUUID();
    await db.query(
      "insert into public.password_resets (id, tenant_id, auth_user_id, kind, token_hash, expires_at) values ($1, $2, $3, 'reset', $4, now() + interval '1 hour')",
      [resetId, tid("A"), presA, `matrix-${resetId}`],
    );
    await db.query("insert into public.login_throttle (tenant_id, login_email, ip, failures) values ($1, 'matrix@ong.test', '10.77.0.1', 2)", [tid("A")]);
    await db.query("insert into public.platform_admins (auth_user_id, role) values ($1, 'readonly')", [victim]);
    await db.query("insert into public.tenant_slug_redirects (old_slug, tenant_id) values ('matrix-viejo', $1)", [tid("A")]);
    await db.query("insert into public.tenant_integrations (tenant_id, provider) values ($1, 'meta')", [tid("A")]);
    await db.query("insert into public.tenant_usage_daily (tenant_id, day, metric, value) values ($1, current_date, 'messages_out', 5)", [tid("A")]);
    await db.query("insert into public.tenant_limits (tenant_id, messages_month) values ($1, 100)", [tid("A")]);
    await db.query("insert into public.plans (name, messages_month) values ('test-matrix', 100)");
    await db.query("insert into public.platform_audit_log (tenant_id, action) values ($1, 'test.matrix')", [tid("A")]);
    await db.query("insert into public.platform_alerts (tenant_id, kind, severity) values ($1, 'test.matrix', 'info')", [tid("A")]);
    await db.query("insert into public.support_access_settings (tenant_id, enabled) values ($1, false)", [tid("A")]);
    await db.query("insert into public.support_access_grants (tenant_id, admin_id, reason, expires_at) values ($1, $2, 'test-matrix', now() + interval '10 minutes')", [tid("A"), presA]);
    const sinAcceso = Object.keys(PLATFORM_ACCESS).filter((t) => PLATFORM_ACCESS[t] === "sin_acceso");
    const snap = async () => {
      const out: Record<string, string> = {};
      for (const t of sinAcceso) {
        const { rows } = await db.query(
          `select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) h from public.${t} x`,
        );
        out[t] = `${rows[0].n}:${rows[0].h}`;
      }
      return out;
    };
    try {
      const before = await snap();
      const fails: string[] = [];
      const all: { name: string; api: Rest; tenant: TenantKey; userId?: string }[] = [
        ...actors(),
        { name: "anon", tenant: "A", api: restAs(null) },
      ];
      const attacks: Record<string, { row: (a: (typeof all)[number]) => object; match: string; patch: object }> = {
        password_resets: {
          row: (a) => ({ tenant_id: tid(a.tenant), auth_user_id: a.userId ?? presA, kind: "reset", token_hash: `x-${a.name}`, expires_at: "2999-01-01T00:00:00Z" }),
          match: `id=eq.${resetId}`,
          patch: { used_at: null, expires_at: "2999-01-01T00:00:00Z" },
        },
        login_throttle: {
          row: (a) => ({ tenant_id: tid(a.tenant), login_email: "x@ong.test", ip: "10.77.0.2" }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { failures: 0, locked_until: null },
        },
        platform_admins: {
          // el ataque que importa: auto-promoverse a superadmin
          row: (a) => ({ auth_user_id: a.userId ?? victim, role: "owner" }),
          match: `auth_user_id=eq.${victim}`,
          patch: { role: "owner" },
        },
        tenant_slug_redirects: {
          // el ataque que importa: quedarse con el slug viejo de otra ONG (redirigir su tráfico)
          row: (a) => ({ old_slug: `robado-${a.name}`.toLowerCase().replace(/[^a-z0-9-]/g, "-"), tenant_id: tid(a.tenant) }),
          match: "old_slug=eq.matrix-viejo",
          patch: { tenant_id: tid("B") },
        },
        tenant_integrations: {
          // el ataque que importa: leer o pisar las credenciales cifradas de otra ONG
          row: (a) => ({ tenant_id: tid(a.tenant), provider: "whatsapp" }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { status: "connected" },
        },
        tenant_usage_daily: {
          // el ataque que importa: borrar o bajar el contador de uso para esquivar el tope
          row: (a) => ({ tenant_id: tid(a.tenant), day: "2999-01-01", metric: "messages_out", value: 1 }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { value: 0 },
        },
        tenant_limits: {
          // el ataque que importa: subirse el propio tope
          row: (a) => ({ tenant_id: tid(a.tenant), messages_month: 999999999 }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { messages_month: null, hard_block: false },
        },
        plans: {
          // el ataque que importa: crearse o editar un plan sin topes
          row: (a) => ({ name: `test-robado-${a.name}` }),
          match: "name=eq.test-matrix",
          patch: { messages_month: null },
        },
        platform_audit_log: {
          // el ataque que importa: borrar o reescribir la auditoría
          row: (a) => ({ tenant_id: tid(a.tenant), action: "test.robado" }),
          match: "action=eq.test.matrix",
          patch: { action: "test.borrado", reason: "x" },
        },
        platform_alerts: {
          row: (a) => ({ tenant_id: tid(a.tenant), kind: "test.robado", severity: "info" }),
          match: "kind=eq.test.matrix",
          patch: { resolved_at: "2999-01-01T00:00:00Z" },
        },
        support_access_settings: {
          // el ataque que importa: encenderse el acceso de soporte
          row: (a) => ({ tenant_id: tid(a.tenant), enabled: true }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { enabled: true },
        },
        support_access_grants: {
          row: (a) => ({ tenant_id: tid(a.tenant), admin_id: a.userId ?? presA, reason: "x", expires_at: "2999-01-01T00:00:00Z" }),
          match: `tenant_id=eq.${tid("A")}`,
          patch: { revoked_at: null, expires_at: "2999-01-01T00:00:00Z" },
        },
      };
      expect(Object.keys(attacks).sort()).toEqual([...sinAcceso].sort());
      for (const t of sinAcceso) {
        const atk = attacks[t];
        for (const a of all) {
          const sel = await a.api.select(t);
          if (!deniedOrEmpty(sel)) fails.push(`${a.name} select ${t}: ${sel.status} ${sel.rows.length} filas`);
          const ins = await a.api.insertMinimal(t, atk.row(a));
          if (!denied(ins)) fails.push(`${a.name} insert ${t}: ${ins.status}`);
          const up = await a.api.update(t, atk.match, atk.patch);
          if (!deniedOrEmpty(up)) fails.push(`${a.name} update ${t}: ${up.status} ${up.rows.length} filas`);
          const del = await a.api.remove(t, atk.match);
          if (!deniedOrEmpty(del)) fails.push(`${a.name} delete ${t}: ${del.status} ${del.rows.length} filas`);
        }
      }
      report(fails);
      expect(await snap()).toEqual(before);
    } finally {
      await db.query("delete from public.platform_admins where auth_user_id = $1", [victim]);
      await db.query("delete from public.login_throttle where login_email = 'matrix@ong.test'");
      await db.query("delete from public.password_resets where id = $1", [resetId]);
      await db.query("delete from public.tenant_slug_redirects where old_slug = 'matrix-viejo'");
      await db.query("delete from public.tenant_integrations where tenant_id = $1", [tid("A")]);
      await db.query("delete from public.tenant_usage_daily where tenant_id = $1", [tid("A")]);
      await db.query("delete from public.tenant_limits where tenant_id = $1", [tid("A")]);
      await db.query("delete from public.support_access_grants where tenant_id = $1", [tid("A")]);
      await db.query("delete from public.support_access_settings where tenant_id = $1", [tid("A")]);
      await db.query("delete from public.plans where name like 'test-%'");
      // el log es de solo agregado: se apaga el trigger de la sesión solo para limpiar las filas de prueba
      await db.query("begin");
      await db.query("set local session_replication_role = replica");
      await db.query("delete from public.platform_audit_log where action like 'test.%'");
      await db.query("delete from public.platform_alerts where kind like 'test.%'");
      await db.query("commit");
    }
  }, T);
});

// Último bloque del archivo: borra filas sembradas de A cuando la matriz lo permite.
describe("(a) delete dentro de la propia ONG", () => {
  test("delete de la fila propia (A); presidente al final", async () => {
    const fails: string[] = [];
    const order: RoleKey[] = [...ROLE_KEYS.filter((r) => r !== "presidente"), "presidente"];
    for (const t of tables) {
      for (const r of order) {
        const res = await asUser(seeded, "A", r).remove(t, match(t, idOf("A", t)));
        const did = res.rows.length === 1;
        if (did !== allows(ACCESS[t].delete, r)) fails.push(`${t}/${r}: borró=${did} esperado=${allows(ACCESS[t].delete, r)} ${res.error ?? ""}`);
        if (did) break;
      }
    }
    report(fails);
  }, T);
});
