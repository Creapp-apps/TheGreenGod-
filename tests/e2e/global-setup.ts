import { createClient } from "@supabase/supabase-js";
import { getDb } from "../../supabase/tests/isolation/db";
import { cleanupTenants, seedTenants, SEED_PASSWORD, TENANTS } from "../../supabase/tests/isolation/fixtures";
import { localEnv } from "../../supabase/tests/isolation/rest";
import { derivePalette } from "../../src/lib/brand/palette";
import { BRAND_NAME, BRAND_PRIMARY_B, BRAND_NIGHT, HOSTILE_NAME, HOSTS, organization, TENANT_D, TENANT_E, PLATFORM_USER_EMAIL, siteCopy } from "./markers";

const PLATFORM_TENANT_ID = "00000000-0000-4000-8000-0000000000ff";

/** Siembra 3 ONG (A y B activas con textos distintos, C suspendida), un slug viejo de A, dominios de B/A y un usuario `_platform`. */
export async function setup(): Promise<void> {
  const env = localEnv();
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(env.API_URL)) throw new Error("E2E: API_URL no es local");
  await seedTenants();
  const db = await getDb();
  try {
    for (const k of ["A", "B"] as const) {
      const id = TENANTS[k].id;
      await db.query(`insert into public.business_settings (tenant_id, key, value) values ($1,'site_copy',$2),($1,'organization',$3)
        on conflict (tenant_id, key) do update set value = excluded.value`, [id, JSON.stringify(siteCopy(k)), JSON.stringify(organization(k))]);
    }
    // ONG D (sin fila de marca) y E (nombre hostil): activas, sin usuarios; se borran en teardown.
    await removeBrandTenants(db);
    for (const t of [TENANT_D, TENANT_E]) {
      await db.query("insert into public.tenants (id, slug, name, status) values ($1,$2,$3,'active')", [t.id, t.slug, t.name]);
    }
    await db.query("insert into public.tenant_branding (tenant_id, display_name) values ($1,$2)", [TENANT_E.id, HOSTILE_NAME]);
    // A: nombre y frase propios con la paleta base (sin colores). B: paleta violeta (válida según validatePalette) + favicon propio.
    // (el sembrado del catálogo trae una fila de marca con colores de prueba: se la reemplaza, sin colores ni logos)
    await db.query("delete from public.tenant_branding where tenant_id = any($1::uuid[])", [[TENANTS.A.id, TENANTS.B.id]]);
    await db.query("insert into public.tenant_branding (tenant_id, display_name, tagline) values ($1,$2,'Frase de Alfa Verde')", [TENANTS.A.id, BRAND_NAME.A]);
    const pb = { ...derivePalette(BRAND_PRIMARY_B), night: BRAND_NIGHT.B };
    await db.query(
      `insert into public.tenant_branding (tenant_id, display_name, color_primary, color_primary_dark, color_tint, color_accent, color_night,
         color_on_night, color_on_night_dim, color_line, color_mist, color_ink, color_muted) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
`,
      [TENANTS.B.id, BRAND_NAME.B, pb.primary, pb.primaryDark, pb.tint, pb.accent, pb.night, pb.onNight, pb.onNightDim, pb.line, pb.mist, pb.ink, pb.muted],
    );
    // B tiene favicon propio (ruta con el formato de uploadBrandAsset); A no tiene logos: debe caer al icono neutro de MiONG.
    await db.query(
      `insert into public.tenant_branding (tenant_id, favicon_path) values ($1,$2)
       on conflict (tenant_id) do update set favicon_path = excluded.favicon_path`,
      [TENANTS.B.id, `${TENANTS.B.id}/brand/favicon-6f1c2b9e-1a2b-4c3d-8e4f-0123456789ab.png`],
    );
    await db.query("insert into public.tenant_slug_redirects (old_slug, tenant_id) values ($1,$2) on conflict (old_slug) do update set tenant_id = excluded.tenant_id", [
      HOSTS.oldSlug.replace(".localhost", ""), TENANTS.A.id,
    ]);
    await db.query("delete from public.tenant_domains where hostname = any($1)", [[HOSTS.customVerifiedA, HOSTS.customPending, HOSTS.customMisconfigured]]);
    await db.query(`insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at, is_primary) values
      ($1,$2,'custom','verified', now(), false),
      ($3,$4,'custom','pending', null, false),
      ($3,$5,'custom','misconfigured', now(), false)`, [TENANTS.A.id, HOSTS.customVerifiedA, TENANTS.B.id, HOSTS.customPending, HOSTS.customMisconfigured]);
  } finally {
    await db.end();
  }
  // Usuario de `_platform` (sin perfil, como los superadmins reales): su sesión debe ser inútil en un host de ONG.
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await admin.auth.admin.createUser({
    email: PLATFORM_USER_EMAIL, password: SEED_PASSWORD, email_confirm: true, app_metadata: { tenant_id: PLATFORM_TENANT_ID },
  });
  if (error) throw new Error(`createUser platform: ${error.message}`);
}

async function removeBrandTenants(db: Awaited<ReturnType<typeof getDb>>): Promise<void> {
  const ids = [TENANT_D.id, TENANT_E.id];
  await db.query("delete from public.tenant_branding where tenant_id = any($1::uuid[])", [ids]);
  await db.query("delete from public.tenant_counters where tenant_id = any($1::uuid[])", [ids]);
  await db.query("delete from public.tenants where id = any($1::uuid[])", [ids]);
}

export async function teardown(): Promise<void> {
  const db = await getDb();
  try {
    await removeBrandTenants(db);
  } finally {
    await db.end();
  }
  await cleanupTenants();
}
