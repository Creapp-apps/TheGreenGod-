import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "../../supabase/tests/isolation/db";
import { SEED_PASSWORD, TENANTS } from "../../supabase/tests/isolation/fixtures";
import { get, htmlForms, loginCookies, noStore, platformAdminCookie, req, submitForm } from "./helpers";
import { HOSTS } from "./markers";

// Ciclo de vida de una ONG de punta a punta contra `next start` REAL (Fase 6, Task 9): el owner (superadmin con TOTP real,
// aal2) da de alta una ONG desde el panel; el Presidente invitado fija su contraseña y entra a su host; suspender corta el
// servicio al instante (503) y reactivar lo devuelve; cancelar no purga antes de purge_after, y vencida la purga el cron de la ONG
// (con B y TGG intactas). Los formularios se mandan como los manda el navegador sin JavaScript: el envío progresivo de los
// Server Actions reales (no se llama a ninguna función de la app desde el test).

const TGG = "00000000-0000-4000-8000-000000000001";
const PLATFORM = HOSTS.platform;
const slug = `ciclo-${randomBytes(3).toString("hex")}`;
const HOST = `${slug}.localhost`;
const PRES_EMAIL = `pres-${randomBytes(3).toString("hex")}@example.com`;
const REASON = "prueba del ciclo de vida de punta a punta";

let owner = "";
let tenantId = "";
let presidente = "";

const q = async (sql: string, args: unknown[] = []) => {
  const db = await getDb();
  try {
    return (await db.query(sql, args)).rows;
  } finally {
    await db.end();
  }
};
const tenantRow = async () => (await q("select status, purge_after, purged_at from public.tenants where id = $1", [tenantId]))[0];
const cron = (secret = process.env.CRON_SECRET!) => req("/api/cron/purga", { host: "127.0.0.1", headers: { Authorization: `Bearer ${secret}` } });
/** El formulario de la página que tiene esos campos (y valores) exactos. */
const formWith = (html: string, match: Record<string, string | null>) => {
  const f = htmlForms(html).find((x) => Object.entries(match).every(([k, v]) => (v === null ? k in x : x[k] === v)));
  if (!f) throw new Error(`no hay un formulario con ${JSON.stringify(match)}`);
  return f;
};
const detail = () => `/plataforma/ong/${tenantId}`;
const changeStatus = async (to: string) => {
  const page = await get(PLATFORM, detail(), { cookie: owner });
  expect(page.status).toBe(200);
  const form = formWith(page.body, { to, confirmSlug: null });
  return submitForm(PLATFORM, detail(), form, { reason: REASON, confirmSlug: slug }, owner);
};
/** Huella de B y TGG: su fila de tenants y el conteo/hash de todas las tablas con tenant_id. */
async function fingerprint(tenant: string): Promise<string> {
  const tables = (await q(`select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'tenant_id' and t.table_type = 'BASE TABLE' and c.table_name not in ('platform_alerts','platform_audit_log') order by 1`)).map((r) => r.table_name as string);
  const out: string[] = [];
  for (const t of tables) {
    const r = (await q(`select count(*)::int n, md5(coalesce(string_agg(to_jsonb(x)::text, '|' order by to_jsonb(x)::text), '')) hh from public.${t} x where tenant_id = $1`, [tenant]))[0];
    out.push(`${t}:${r.n}:${r.hh}`);
  }
  out.push((await q("select md5(x::text) hh from public.tenants x where id = $1", [tenant]))[0].hh);
  return out.join(";");
}

beforeAll(async () => {
  owner = await platformAdminCookie("owner");
}, 120_000);

afterAll(async () => {
  const ids = (await q("select id from public.tenants where slug = $1", [slug])).map((r) => r.id as string);
  if (ids.length === 0) return;
  const db = await getDb();
  try {
    const users = (await db.query("select auth_user_id from public.tenant_users where tenant_id = any($1::uuid[])", [ids])).rows.map((r) => r.auth_user_id);
    await db.query("begin");
    await db.query("select set_config('app.tenant_purge', 'on', true)");
    if (users.length) await db.query("delete from auth.users where id = any($1::uuid[])", [users]);
    for (const t of ["business_settings", "tenant_branding", "tenant_counters", "tenant_limits", "tenant_domains", "password_resets", "tenant_users", "profiles"]) {
      await db.query(`delete from public.${t} where tenant_id = any($1::uuid[])`, [ids]).catch(() => {});
    }
    await db.query("delete from public.tenant_slug_redirects where tenant_id = any($1::uuid[])", [ids]).catch(() => {});
    await db.query("delete from public.tenants where id = any($1::uuid[])", [ids]);
    await db.query("set local session_replication_role = replica");
    await db.query("delete from public.platform_audit_log where tenant_id = any($1::uuid[]) or meta->>'slug' = $2", [ids, slug]);
    await db.query("commit");
  } catch (e) {
    await db.query("rollback").catch(() => {});
    console.error("limpieza del ciclo de vida", e);
  } finally {
    await db.end();
  }
});

describe("ciclo de vida de una ONG desde el panel de plataforma", () => {
  it("alta: el owner (aal2) da de alta la ONG desde el panel; antes de eso su host no existe", async () => {
    const page = await get(PLATFORM, "/plataforma/ong/nueva", { cookie: owner });
    expect(page.status).toBe(200);
    const form = formWith(page.body, { slug: null, presidentEmail: null });
    const r = await submitForm(PLATFORM, "/plataforma/ong/nueva", form, { name: "ONG del Ciclo", slug, presidentName: "Pía Presidenta", presidentEmail: PRES_EMAIL }, owner);
    expect(r.status).toBe(200);
    const t = (await q("select id, status from public.tenants where slug = $1", [slug]))[0];
    expect(t?.status).toBe("active");
    tenantId = t.id;
    expect((await q("select count(*)::int n from public.platform_audit_log where tenant_id = $1 and action = 'tenant.provision.completed' and actor_role = 'owner'", [tenantId]))[0].n).toBe(1);
    // sin correo de verdad (RESEND_API_KEY vacío) el enlace sale una sola vez en la respuesta, con el host de la ONG
    const link = new RegExp(`https?://${HOST.replace(/\./g, "\\.")}(?::\\d+)?/invitacion/([A-Za-z0-9_-]+)`).exec(r.body);
    expect(link, "enlace de invitación en la respuesta").toBeTruthy();
    const token = link![1];

    // el Presidente invitado abre el enlace en SU host y elige la contraseña
    const inv = await get(HOST, `/invitacion/${token}`);
    expect(inv.status).toBe(200);
    expect(inv.body).toContain("ONG del Ciclo");
    const pw = formWith(inv.body, { password: null, confirm: null });
    const done = await submitForm(HOST, `/invitacion/${token}`, pw, { password: SEED_PASSWORD, confirm: SEED_PASSWORD }, "");
    expect(done.status).toBe(200);
    const alias = (await q("select alias_email from public.tenant_users where tenant_id = $1", [tenantId]))[0].alias_email as string;
    presidente = (await loginCookies(alias)).header;
  }, 120_000);

  it("el host de la ONG sirve (público y /admin del Presidente) y las otras ONG no se enteran", async () => {
    const home = await get(HOST, "/");
    expect(home.status).toBe(200);
    expect(home.body).toContain("ONG del Ciclo");
    const admin = await get(HOST, "/admin", { cookie: presidente });
    expect(admin.status).toBe(200);
    expect((await get(HOSTS.A, "/")).status).toBe(200);
    expect((await get(HOSTS.B, "/")).status).toBe(200);
  }, 60_000);

  it("suspender desde el panel: 503 inmediato en el host (público, /admin y /api) y B/A siguen sirviendo; reactivar lo devuelve", async () => {
    const sus = await changeStatus("suspended");
    expect(sus.status).toBe(200);
    expect((await tenantRow()).status).toBe("suspended");
    for (const [p, cookie] of [["/", ""], ["/turnos", ""], ["/admin", presidente], ["/login", ""]] as const) {
      const r = await get(HOST, p, cookie ? { cookie } : {});
      expect(r.status, `${p} suspendida`).toBe(503);
      expect(noStore(r), p).toBe(true);
      expect(r.body).toContain("ONG del Ciclo"); // la página genérica con su nombre
      expect(r.body).not.toContain(REASON);
    }
    expect((await get(HOST, "/api/pacientes")).status).toBe(503);
    expect((await get(HOSTS.A, "/")).status).toBe(200);
    expect((await get(HOSTS.B, "/")).status).toBe(200);

    const back = await changeStatus("active");
    expect(back.status).toBe(200);
    expect((await tenantRow()).status).toBe("active");
    expect((await get(HOST, "/")).status).toBe(200);
    expect((await get(HOST, "/admin", { cookie: presidente })).status).toBe(200);
    for (const a of ["tenant.status.suspended", "tenant.status.active"]) {
      expect((await q("select count(*)::int n from public.platform_audit_log where tenant_id = $1 and action = $2 and actor_role = 'owner'", [tenantId, a]))[0].n, a).toBe(1);
    }
  }, 120_000);

  it("cancelar: 503 y el cron de purga NO la toca antes de purge_after; vencida, la purga y B/TGG quedan idénticas", async () => {
    const r = await changeStatus("cancelled");
    expect(r.status).toBe(200);
    const t = await tenantRow();
    expect(t.status).toBe("cancelled");
    expect(new Date(t.purge_after).getTime()).toBeGreaterThan(Date.now());
    expect((await get(HOST, "/")).status).toBe(503);

    // sin secret: 401; con secret y antes del plazo: nada se purga
    expect((await req("/api/cron/purga", { host: "127.0.0.1" })).status).toBe(401);
    const early = await cron();
    expect(early.status).toBe(200);
    expect(JSON.parse(early.body).purged).toBe(0);
    expect((await tenantRow()).purged_at).toBeNull();
    expect((await q("select count(*)::int n from public.tenant_users where tenant_id = $1", [tenantId]))[0].n).toBeGreaterThan(0);

    // el plazo vence (por SQL): el cron purga ESA ONG y deja intactas a B y TGG
    await q("update public.tenants set purge_after = now() - interval '1 minute' where id = $1", [tenantId]);
    const before = { B: await fingerprint(TENANTS.B.id), TGG: await fingerprint(TGG) };
    const late = await cron();
    expect(late.status).toBe(200);
    expect(JSON.parse(late.body).purged).toBeGreaterThanOrEqual(1);
    expect((await tenantRow()).purged_at).not.toBeNull();
    expect((await q("select count(*)::int n from public.tenant_users where tenant_id = $1", [tenantId]))[0].n).toBe(0);
    expect({ B: await fingerprint(TENANTS.B.id), TGG: await fingerprint(TGG) }).toEqual(before);
    expect((await get(HOSTS.B, "/")).status).toBe(200);
    expect((await get(HOST, "/")).status).toBe(503); // sigue sin servirse
  }, 120_000);
});

