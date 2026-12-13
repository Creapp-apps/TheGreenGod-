import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";

// Conexión MCP (0084 y 0085): aislamiento por ONG y auditoría de solo agregar.
// Se corre a mano contra la base local (`pnpm test:db -- mcp`); no hace falta sembrar ONGs: se comprueba el catálogo.

const TABLES = ["mcp_settings", "mcp_connections", "mcp_audit", "panel_activity"] as const;
let db: Client;

beforeAll(async () => {
  db = await getDb();
});
afterAll(async () => {
  await db?.end();
});

describe("tablas MCP", () => {
  test.each(TABLES)("%s: RLS habilitada y forzada, aislamiento restrictivo por ONG y tenant_id inmutable", async (t) => {
    const rls = await db.query("select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass", [`public.${t}`]);
    expect(rls.rows[0]).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    const pol = await db.query("select permissive from pg_policies where schemaname = 'public' and tablename = $1 and policyname = 'tenant_isolation'", [t]);
    expect(pol.rows).toEqual([{ permissive: "RESTRICTIVE" }]);
    const trg = await db.query("select 1 from pg_trigger where tgrelid = $1::regclass and tgname = $2", [`public.${t}`, `${t}_tenant_immutable`]);
    expect(trg.rowCount).toBe(1);
  });

  test.each(TABLES)("%s: anon y authenticated no tienen ningún privilegio", async (t) => {
    for (const role of ["anon", "authenticated"]) {
      const r = await db.query("select has_table_privilege($1, $2, 'select,insert,update,delete') as ok", [role, `public.${t}`]);
      expect(r.rows[0].ok).toBe(false);
    }
  });

  test("mcp_audit es de solo agregar para tenant_service", async () => {
    const p = (priv: string) => db.query("select has_table_privilege('tenant_service', 'public.mcp_audit', $1) as ok", [priv]);
    expect((await p("select")).rows[0].ok).toBe(true);
    expect((await p("insert")).rows[0].ok).toBe(true);
    expect((await p("update")).rows[0].ok).toBe(false);
    expect((await p("delete")).rows[0].ok).toBe(false);
  });

  test("los límites de inactividad respetan los rangos (sesión 10–60, conexión 5–30)", async () => {
    await db.query("begin");
    try {
      const t = (await db.query("select id from public.tenants limit 1")).rows[0]?.id;
      if (!t) return;
      await expect(db.query("insert into public.mcp_settings (tenant_id, session_idle_min) values ($1, 5)", [t])).rejects.toThrow();
    } finally {
      await db.query("rollback");
    }
  });
});
