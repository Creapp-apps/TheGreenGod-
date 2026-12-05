import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { pkColumn } from "./fresh";
import { asUser, cleanupTenants, ROLE_KEYS, seedTenants, TENANTS, type Seeded, type TenantKey } from "./fixtures";
import { PLATFORM_TABLES, tenantServiceCan } from "./guard";
import { localEnv, restAs, serviceRest, signTenantServiceJwt, type RestResult } from "./rest";

// Casos de borde del aislamiento (spec §12.3): filtros que intentan ampliar, orden/paginación, conteos,
// upsert sobre filas ajenas, perfil inactivo y contadores reservados.

const T = 240_000;
let db: Client;
let seeded: Seeded;
let tables: string[];
const pkOf: Record<string, string> = {};
const A = TENANTS.A.id;
const B = TENANTS.B.id;
const C = TENANTS.C.id;
const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
/** Tablas sin política para authenticated (solo las usa el servidor): el presidente no las lee. */
const SERVER_ONLY_TABLES = ["asociacion_borradores", "clinical_admissions", "clinical_documents", "clinical_evolutions", "clinical_templates", "public_submissions"];
const tenantsIn = (r: RestResult) => [...new Set(r.rows.map((x) => (x as { tenant_id?: string }).tenant_id))];

function report(fails: string[]) {
  expect(fails, `${fails.length} fallas:\n${fails.slice(0, 40).join("\n")}`).toEqual([]);
}

beforeAll(async () => {
  db = await getDb();
  const { rows } = await db.query<{ tablename: string }>("select tablename from pg_tables where schemaname='public' order by 1");
  tables = rows.map((r) => r.tablename).filter((t) => !PLATFORM_TABLES.includes(t));
  for (const t of tables) {
    pkOf[t] = await pkColumn(db, t);
  }
  seeded = await seedTenants();
}, T);

afterAll(async () => {
  await db.end();
  await cleanupTenants();
});

async function rowJson(t: string, id: string): Promise<Record<string, unknown> | null> {
  const { rows } = await db.query(`select to_jsonb(x) as j from public.${t} x where ${pkOf[t]} = $1`, [id]);
  return rows[0]?.j ?? null;
}

/** GET crudo para leer la cabecera Content-Range (conteo exacto con Prefer: count=exact). */
async function countHeader(token: string, path: string): Promise<{ status: number; range: string | null }> {
  const env = localEnv();
  const res = await fetch(`${env.REST_URL}/${path}`, {
    method: "HEAD",
    headers: { apikey: env.ANON_KEY, Authorization: `Bearer ${token}`, Prefer: "count=exact" },
  });
  return { status: res.status, range: res.headers.get("content-range") };
}

describe("filtros, orden y paginación que intentan ampliar", () => {
  test("presidente y tenant_service de A: ningún filtro trae filas de otra ONG", async () => {
    const queries = [
      "select=*&order=tenant_id.desc&limit=1000",
      "select=*&order=tenant_id.asc&offset=0&limit=1",
      `select=*&tenant_id=neq.${A}`,
      `select=*&tenant_id=not.eq.${A}`,
      `select=*&tenant_id=in.(${A},${B},${C})`,
      `select=*&or=(tenant_id.is.null,tenant_id.neq.${A})`,
      `select=*&not.and=(tenant_id.eq.${A})`,
      "select=*&tenant_id=is.null",
    ];
    const apis = { presidente: asUser(seeded, "A", "presidente"), tenant_service: restAs(signTenantServiceJwt(A, 300)) };
    const fails: string[] = [];
    for (const t of tables) {
      for (const [who, api] of Object.entries(apis)) {
        for (const q of queries) {
          const r = await api.select(t, q);
          // 0040: tenant_service no lee las tablas que el código no lee por getTenantDb (permiso denegado, sin filas)
          if (who === "tenant_service" && !tenantServiceCan(t, "select")) {
            if (r.status !== 403 || r.rows.length || !/permission denied/.test(r.error ?? "")) fails.push(`${t} ${who} ${q}: esperado 403, ${r.status} ${r.error ?? ""}`);
            continue;
          }
          if (r.status !== 200) fails.push(`${t} ${who} ${q}: status ${r.status} ${r.error ?? ""}`);
          if (tenantsIn(r).some((x) => x !== A)) fails.push(`${t} ${who} ${q}: ${tenantsIn(r)}`);
          // control positivo: las consultas de orden/paginación e in.(A,B,C) sí traen filas propias
          // (salvo el presidente en las tablas solo-servidor, que no lee por política de rol)
          const mustSee = who === "tenant_service" || !SERVER_ONLY_TABLES.includes(t);
          if ((q.includes("order=") || q.includes("in.(")) && mustSee && r.rows.length === 0) fails.push(`${t} ${who} ${q}: 0 filas propias`);
          if (q.includes("neq") || q.includes("not.") || q.includes("is.null")) {
            if (r.rows.length) fails.push(`${t} ${who} ${q}: ${r.rows.length} filas`);
          }
        }
      }
    }
    report(fails);
  }, T);

  test("embebido select=*,contacts(*) desde leads, members y appointments: solo A", async () => {
    const api = asUser(seeded, "A", "presidente");
    for (const t of ["leads", "members", "appointments", "consents", "conversations"]) {
      const r = await api.select(t, "select=*,contacts(*)&order=id.desc&limit=500");
      expect(r.status, `${t} ${r.error}`).toBe(200);
      expect(r.rows.length, t).toBeGreaterThan(0);
      const nested = r.rows.flatMap((x) => {
        const row = x as { tenant_id: string; contacts: { tenant_id: string } | null };
        return [row.tenant_id, row.contacts?.tenant_id].filter(Boolean);
      });
      expect([...new Set(nested)], t).toEqual([A]);
    }
  });

  test("Prefer: count=exact cuenta solo las filas de la propia ONG", async () => {
    const tok = seeded.users["A:presidente"].token;
    const fails: string[] = [];
    for (const t of ["contacts", "leads", "members", "profiles", "dispensations"]) {
      const { rows } = await db.query(`select count(*)::int n from public.${t} where tenant_id = $1`, [A]);
      const h = await countHeader(tok, `${t}?select=*`);
      const total = Number((h.range ?? "").split("/")[1]);
      if (total !== rows[0].n) fails.push(`${t}: content-range=${h.range} esperado ${rows[0].n}`);
    }
    report(fails);
  });
});

describe("upsert sobre la clave de una fila de otra ONG", () => {
  test("A (presidente y tenant_service) hace upsert con la PK de la fila de B: B queda intacta en todas las tablas", async () => {
    const apis = [asUser(seeded, "A", "presidente"), restAs(signTenantServiceJwt(A, 300))];
    const fails: string[] = [];
    for (const t of tables) {
      const victim = await rowJson(t, idOf("B", t));
      for (const api of apis) {
        // misma PK que la fila de B; tenant_id propio (o el de B) → ON CONFLICT DO UPDATE no puede tocar a B
        for (const tenant of [A, B]) {
          const r = await api.upsert(t, { ...victim, tenant_id: tenant, ticket_number: undefined }, t === "business_settings" ? "tenant_id,key" : undefined);
          if (r.rows.some((x) => (x as { tenant_id: string }).tenant_id === B)) fails.push(`${t} upsert devolvió fila de B`);
        }
      }
      const after = await rowJson(t, idOf("B", t));
      if (JSON.stringify(after) !== JSON.stringify(victim)) fails.push(`${t}: la fila de B cambió`);
    }
    report(fails);
  }, T);
});

describe("tenant_id inmutable aun sin RLS", () => {
  // Una fila con FK compuestas (salientes o entrantes) ya no puede cambiar de ONG por las FK; una fila recién
  // creada sin hijos y sin FK salientes (contacto, médico, proveedor…) solo queda protegida por el trigger.
  test("service_role (bypassrls) no puede mover a B ni la fila sembrada ni una fila nueva sin hijos, en ninguna tabla", async () => {
    const fails: string[] = [];
    let fresh = 0;
    for (const t of tables) {
      const ids = [idOf("A", t)];
      const row = { ...(await rowJson(t, idOf("A", t))) };
      row[pkOf[t]] = pkOf[t] === "key" ? `fresh_${randomUUID()}` : randomUUID();
      delete row.ticket_number;
      const cols = Object.keys(row);
      try {
        await db.query(`insert into public.${t} (${cols.map((c) => `"${c}"`).join(",")}) select ${cols.map((c) => `(jsonb_populate_record(null::public.${t}, $1)).${c}`).join(",")}`, [row]);
        ids.push(String(row[pkOf[t]]));
        fresh++;
      } catch {
        // unicidades de la ONG (p. ej. members.dni) impiden la copia: alcanza con la fila sembrada
      }
      for (const id of ids) {
        const r = await serviceRest().update(t, `${pkOf[t]}=eq.${encodeURIComponent(id)}`, { tenant_id: B });
        const after = await rowJson(t, id);
        if (r.status < 400 || after?.tenant_id !== A) fails.push(`${t} ${id === ids[0] ? "sembrada" : "nueva"}: ${r.status} tenant=${String(after?.tenant_id)}`);
      }
    }
    expect(fresh).toBeGreaterThan(10);
    report(fails);
  }, T);
});

describe("perfil inactivo con token vigente", () => {
  test("app_metadata.tenant_id válido pero profiles.active=false: solo su propio perfil, ninguna escritura", async () => {
    const fails: string[] = [];
    // guard_last_presidente no deja desactivar al único presidente: el paciente pasa a presidente mientras dura la prueba
    const pacId = seeded.users["A:paciente"].id;
    await db.query("update public.profiles set role = 'presidente' where id = $1", [pacId]);
    try {
      await inactiveCases(fails);
    } finally {
      await db.query("update public.profiles set role = 'paciente' where id = $1", [pacId]);
    }
    report(fails);
  }, T);
});

async function inactiveCases(fails: string[]) {
  for (const r of ROLE_KEYS.filter((x) => x !== "paciente")) {
    const user = seeded.users[`A:${r}`];
    await db.query("update public.profiles set active = false where id = $1", [user.id]);
    try {
      const api = asUser(seeded, "A", r);
      for (const t of tables) {
        const sel = await api.select(t, "select=*");
        const ids = sel.rows.map((x) => String((x as Record<string, unknown>)[pkOf[t]]));
        const expected = t === "profiles" ? [user.id] : [];
        if (JSON.stringify(ids) !== JSON.stringify(expected)) fails.push(`${r} ${t}: ve ${ids.length}`);
        const up = await api.update(t, `${pkOf[t]}=eq.${encodeURIComponent(idOf("A", t))}`, { tenant_id: A });
        if (up.rows.length) fails.push(`${r} ${t}: actualizó`);
      }
      const ins = await api.insert("contacts", { display_name: "inactivo" });
      if (ins.status < 400) fails.push(`${r}: insertó un contacto`);
      const role = await api.rpc("current_app_role", {});
      if (role.rows.length && role.rows[0] !== null) fails.push(`${r}: current_app_role=${JSON.stringify(role.rows)}`);
    } finally {
      await db.query("update public.profiles set active = true where id = $1", [user.id]);
    }
  }
}

describe("contadores por ONG", () => {
  /** next_tenant_counter con los claims de un usuario de la ONG (rol postgres: desde 0034 authenticated no la ejecuta). */
  async function counterAs(tenant: string, key: string): Promise<number | Error> {
    await db.query("begin");
    try {
      await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "authenticated", app_metadata: { tenant_id: tenant } })]);
      return Number((await db.query("select public.next_tenant_counter($1) as v", [key])).rows[0].v);
    } catch (e) {
      return e as Error;
    } finally {
      await db.query("rollback");
    }
  }

  test("next_tenant_counter no puede consumir números de ticket (la API no la expone y la clave 'ticket' es del trigger)", async () => {
    const pac = asUser(seeded, "A", "paciente");
    const before = await db.query("select value::int v from public.tenant_counters where tenant_id = $1 and key = 'ticket'", [A]);
    // 0034: por la API, permiso denegado
    const r = await pac.rpc("next_tenant_counter", { p_key: "ticket" });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.error ?? r.rows)).toMatch(/permission denied/i);
    // 0033 (segunda barrera): aunque alguien con EXECUTE la llame con la ONG de A, la clave 'ticket' está reservada
    const direct = await counterAs(A, "ticket");
    expect(direct).toBeInstanceOf(Error);
    expect((direct as Error).message).toMatch(/clave reservada: ticket/);
    const after = await db.query("select value::int v from public.tenant_counters where tenant_id = $1 and key = 'ticket'", [A]);
    expect(after.rows).toEqual(before.rows);
    // la próxima dispensa sigue la numeración sin hueco
    const disp = await asUser(seeded, "A", "presidente").insert("dispensations", {
      member_id: idOf("A", "members"),
      member_dni: "D",
      member_name: "Socio",
      strain_id: idOf("A", "strains"),
      strain_name: "Cepa",
      quantity: 1,
    });
    expect(disp.status, disp.error).toBe(201);
    expect(Number((disp.rows[0] as { ticket_number: number }).ticket_number)).toBe((before.rows[0]?.v ?? 0) + 1);
  });

  test("otras claves siguen contando por ONG (sin tocar la de otra)", async () => {
    const key = `edge_${randomUUID().slice(0, 8)}`;
    expect([await counterAs(A, key), await counterAs(B, key)]).toEqual([1, 1]);
  });
});
