import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, ROLE_KEYS, seedTenants, TENANTS, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { collectIsolationGaps, gapKey } from "./guard";

// Task 9 de la Fase 2 (migración 0036): se retira "profiles: staff lee directorio" (spec §6.2).
// Solo el front office (Presidente y Administración) lee el directorio de su ONG; el resto, solo su fila.
// lead_drawer y los embeds de profiles (assignee/actor) siguen andando para quien los usa.

const T = 240_000;
let db: Client;
let seeded: Seeded;

const tid = (k: TenantKey) => TENANTS[k].id;
const userId = (k: TenantKey, r: RoleKey) => seeded.users[`${k}:${r}`].id;
const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
const ids = (rows: unknown[]) => (rows as { id: string }[]).map((r) => r.id).sort();
const allOf = (k: TenantKey) => ROLE_KEYS.map((r) => userId(k, r)).sort();

beforeAll(async () => {
  seeded = await seedTenants();
  db = await getDb();
}, T);

afterAll(async () => {
  await db?.end();
  await cleanupTenants();
}, T);

describe("profiles sin 'staff lee directorio'", () => {
  test("la política ya no existe", async () => {
    const { rows } = await db.query("select policyname from pg_policies where schemaname='public' and tablename='profiles'");
    expect(rows.map((r) => r.policyname)).not.toContain("profiles: staff lee directorio");
  });

  test.each(["paciente", "medico", "tesoreria"] as RoleKey[])("%s: select * from profiles devuelve solo su fila", async (r) => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const res = await asUser(seeded, k, r).select("profiles", "select=*");
      expect(res.error).toBeUndefined();
      expect(ids(res.rows)).toEqual([userId(k, r)]);
    }
  });

  test("medico: no lista perfiles de otros roles aunque los pida por id o por rol", async () => {
    const byId = await asUser(seeded, "A", "medico").select("profiles", `select=id&id=eq.${userId("A", "presidente")}`);
    const byRole = await asUser(seeded, "A", "medico").select("profiles", "select=id&role=neq.medico");
    expect(byId.rows).toEqual([]);
    expect(byRole.rows).toEqual([]);
  });

  test.each(["presidente", "administracion"] as RoleKey[])("%s: lee el directorio de su ONG y nada de la otra (A no ve B)", async (r) => {
    for (const [k, other] of [["A", "B"], ["B", "A"]] as [TenantKey, TenantKey][]) {
      const res = await asUser(seeded, k, r).select("profiles", "select=id,full_name,role,tenant_id");
      expect(res.error).toBeUndefined();
      expect(ids(res.rows)).toEqual(allOf(k));
      expect((res.rows as { tenant_id: string }[]).every((x) => x.tenant_id === tid(k))).toBe(true);
      const foreign = await asUser(seeded, k, r).select("profiles", `select=id&id=eq.${userId(other, "presidente")}`);
      expect(foreign.rows).toEqual([]);
    }
  });
});

describe("lead_drawer y embeds de profiles siguen trayendo el nombre", () => {
  test("assignee y actor de otro rol: lead_drawer y el embed de PostgREST devuelven el nombre (Administración)", async () => {
    const lead = idOf("A", "leads");
    const ev = idOf("A", "lead_events");
    const before = await db.query("select assigned_to from public.leads where id=$1", [lead]);
    const beforeEv = await db.query("select actor_id from public.lead_events where id=$1", [ev]);
    try {
      await db.query("update public.leads set assigned_to=$2 where id=$1", [lead, userId("A", "presidente")]);
      await db.query("update public.lead_events set actor_id=$2 where id=$1", [ev, userId("A", "medico")]);

      const drawer = await asUser(seeded, "A", "administracion").rpc("lead_drawer", { p_lead_id: lead });
      expect(drawer.error).toBeUndefined();
      const detail = (drawer.rows[0] as { detail: { assignee: { full_name: string }; events: { actor: { full_name: string } | null }[] } }).detail;
      expect(detail.assignee.full_name).toBe("presidente A");
      expect(detail.events.map((e) => e.actor?.full_name)).toContain("medico A");

      const embed = await asUser(seeded, "A", "administracion").select(
        "lead_events",
        `select=kind,actor:profiles!lead_events_actor_id_fkey(full_name)&id=eq.${ev}`,
      );
      expect(embed.error).toBeUndefined();
      expect(embed.rows).toEqual([{ kind: "nota", actor: { full_name: "medico A" } }]);

      const assignee = await asUser(seeded, "A", "administracion").select(
        "leads",
        `select=id,assignee:profiles!leads_assigned_to_fkey(id,full_name)&id=eq.${lead}`,
      );
      expect(assignee.rows).toEqual([{ id: lead, assignee: { id: userId("A", "presidente"), full_name: "presidente A" } }]);
    } finally {
      await db.query("update public.leads set assigned_to=$2 where id=$1", [lead, before.rows[0].assigned_to]);
      await db.query("update public.lead_events set actor_id=$2 where id=$1", [ev, beforeEv.rows[0].actor_id]);
    }
  });
});

describe("funciones de plataforma visibles a authenticated", () => {
  const canExecute = async (role: string, sig: string) =>
    (await db.query("select has_function_privilege($1, $2, 'execute') as ok", [role, sig])).rows[0].ok as boolean;

  test("sole_active_tenant(): authenticated ya no la ejecuta (solo la usa el trigger definer tenant_default_fallback)", async () => {
    expect(await canExecute("authenticated", "public.sole_active_tenant()")).toBe(false);
    expect(await canExecute("service_role", "public.sole_active_tenant()")).toBe(true);
  });

  test("tenant_is_active(uuid): authenticated la sigue ejecutando (la llama current_tenant_id, que es invoker)", async () => {
    expect(await canExecute("authenticated", "public.tenant_is_active(uuid)")).toBe(true);
  });

  test("la guardia de aislamiento sigue verde para lo que toca esta migración", async () => {
    const gaps = (await collectIsolationGaps(db)).map(gapKey);
    expect(gaps.filter((g) => /profiles|sole_active_tenant|tenant_is_active/.test(g))).toEqual([]);
  });
});
