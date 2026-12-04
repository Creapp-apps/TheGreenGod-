import type { Client } from "pg";
import { can } from "@/lib/auth/permissions";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, ROLE_KEYS, seedTenants, TENANT_KEYS, TENANTS, type Seeded, type TenantKey } from "./fixtures";
import { collectIsolationGaps } from "./guard";
import { restAs, signTenantServiceJwt, type Rest } from "./rest";

// Vistas de public (spec §12.3; hoy finance_account_balances y supply_stock). Salen del catálogo:
// una vista nueva entra sola en estas pruebas. No tienen tenant_id: la ONG de cada fila se deduce del id
// en sus tablas base (information_schema.view_table_usage).

const T = 240_000;
let db: Client;
let seeded: Seeded;
let views: { name: string; bases: string[] }[];
const tid = (k: TenantKey) => TENANTS[k].id;

beforeAll(async () => {
  db = await getDb();
  const { rows } = await db.query<{ name: string; bases: string[] }>(`
    select c.relname as name, array_agg(distinct u.table_name::text order by u.table_name::text) as bases
    from pg_class c
    join information_schema.view_table_usage u on u.view_schema = 'public' and u.view_name = c.relname
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
    group by c.relname order by 1`);
  views = rows;
  seeded = await seedTenants();
  // un movimiento y un ingreso de stock extra por ONG para que los agregados tengan con qué mezclarse
  for (const k of TENANT_KEYS) {
    const ids = seeded.rowIds[k];
    await db.query("insert into public.finance_movements (tenant_id, account_id, category_id, kind, amount) values ($1, $2, $3, 'ingreso', $4)", [
      tid(k),
      ids.finance_accounts,
      ids.finance_categories,
      k === "A" ? 1000 : 7,
    ]);
    await db.query("insert into public.stock_movements (tenant_id, supply_id, quantity, reason) values ($1, $2, $3, 'ajuste')", [tid(k), ids.supplies, k === "A" ? 10 : 3]);
  }
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

/** ONG dueña de un id según las tablas base de la vista (null si no aparece en ninguna). */
async function ownerOf(bases: string[], id: string): Promise<string | null> {
  for (const b of bases) {
    const { rows } = await db.query(`select tenant_id from public.${b} where id = $1`, [id]);
    if (rows[0]) return rows[0].tenant_id;
  }
  return null;
}

describe("vistas del catálogo", () => {
  test("hay vistas y todas son security_invoker (la guardia no reporta ninguna)", async () => {
    expect(views.map((v) => v.name)).toEqual(expect.arrayContaining(["finance_account_balances", "supply_stock"]));
    const { rows } = await db.query<{ name: string; opts: string[] | null; kind: string }>(
      "select relname name, reloptions opts, relkind kind from pg_class where relnamespace='public'::regnamespace and relkind in ('v','m')",
    );
    for (const v of rows) {
      expect(v.kind, v.name).toBe("v");
      expect(v.opts ?? [], v.name).toContain("security_invoker=true");
    }
    expect((await collectIsolationGaps(db)).filter((g) => g.kind === "view_bypasses_rls")).toEqual([]);
  });

  test("cada rol de A, B y C: solo filas de su ONG (C nada); tenant_service: permiso denegado", async () => {
    const fails: string[] = [];
    const callers: [string, TenantKey, Rest][] = [];
    for (const k of TENANT_KEYS) {
      for (const r of ROLE_KEYS) callers.push([`${k}:${r}`, k, asUser(seeded, k, r)]);
      callers.push([`${k}:tenant_service`, k, restAs(signTenantServiceJwt(tid(k), 300))]);
    }
    for (const v of views) {
      for (const [who, k, api] of callers) {
        const res = await api.select(v.name, "select=*");
        // 0040: tenant_service no lee vistas (getTenantDb no las usa): permiso denegado, sin filas
        if (who.endsWith("tenant_service")) {
          if (res.status !== 403 || res.rows.length) fails.push(`${v.name} ${who}: esperado 403, ${res.status} ${res.rows.length}`);
          continue;
        }
        if (res.status >= 300) {
          fails.push(`${v.name} ${who}: ${res.status} ${res.error}`);
          continue;
        }
        if (k === "C" && res.rows.length) fails.push(`${v.name} ${who}: ONG suspendida ve ${res.rows.length}`);
        for (const row of res.rows as { id: string }[]) {
          const owner = await ownerOf(v.bases, row.id);
          if (owner !== tid(k)) fails.push(`${v.name} ${who}: fila ${row.id} de ${owner}`);
        }
      }
    }
    expect(fails, fails.slice(0, 30).join("\n")).toEqual([]);
  }, T);

  test("los agregados de A no suman movimientos de B (saldo y stock iguales a los calculados solo con A)", async () => {
    const api = asUser(seeded, "A", "presidente");
    const bal = await api.select("finance_account_balances", `id=eq.${seeded.rowIds.A.finance_accounts}`);
    const { rows: eb } = await db.query(
      "select (a.opening_balance + coalesce(sum(case m.kind when 'ingreso' then m.amount else -m.amount end), 0))::numeric b from public.finance_accounts a left join public.finance_movements m on m.account_id = a.id and m.tenant_id = a.tenant_id where a.id = $1 group by a.id",
      [seeded.rowIds.A.finance_accounts],
    );
    expect(Number((bal.rows[0] as { balance: number }).balance)).toBe(Number(eb[0].b));
    const stock = await api.select("supply_stock", `id=eq.${seeded.rowIds.A.supplies}`);
    const { rows: es } = await db.query("select coalesce(sum(quantity), 0)::numeric s from public.stock_movements where supply_id = $1 and tenant_id = $2", [
      seeded.rowIds.A.supplies,
      tid("A"),
    ]);
    expect(Number((stock.rows[0] as { stock: number }).stock)).toBe(Number(es[0].s));
  });

  test("control: los roles con finanzas de A ven su saldo; los demás no ven la vista", async () => {
    for (const r of ROLE_KEYS) {
      const res = await asUser(seeded, "A", r).select("finance_account_balances", `id=eq.${seeded.rowIds.A.finance_accounts}`);
      expect(res.rows.length, r).toBe(can(r, "finanzas") ? 1 : 0);
    }
  });
});
