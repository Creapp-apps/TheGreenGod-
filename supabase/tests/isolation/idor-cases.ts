// Casos de IDOR de la app (spec §12.5) y lista de pendientes. Lo consume app-idor.db.test.ts junto con el
// inventario generado (app-inventory.ts): TODO entrypoint (Server Action o route handler) tiene que estar acá,
// o en IDOR_CASES (con su caso) o en IDOR_PENDING (con la tarea del plan de la Fase 3 que lo cubre).
// Cada tarea que migra un módulo (Tasks 11–18, 22, 23) saca sus filas de IDOR_PENDING, agrega sus casos a
// IDOR_CASES y sube IDOR_CURRENT_TASK. La Task 24 deja IDOR_PENDING vacío.
import { createHash, createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { buildAlias } from "@/lib/identity/alias";
import type { Harness, Outcome } from "./app-harness";
import { drainAfter, expectNoEncontrado, isDenied, spoofBody } from "./app-harness";
import { can, canAny, type Permission, type Role } from "@/lib/auth/permissions";
import { LEGACY_INTEGRATION_TENANT_ID, PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { ROLE_KEYS, SEED_PASSWORD, seedEmail, type Seeded } from "./fixtures";
import { localEnv } from "./rest";

/**
 * Caso de ataque de un entrypoint:
 * - `by-id`: recibe un id. Se corre con la sesión de A y cada id de `foreignIds` (de B, C y `_platform`):
 *   `expectDenied` recibe el Outcome (ver app-harness) y lanza si no es una denegación; B, C y `_platform` no cambian.
 *   Además se repite con headers/cookies de B inyectados y en los modos hostiles del arnés.
 * - `no-id`: no recibe ids (listados, altas). Después de correrlo, `assertScopedToA` verifica que solo tocó/vio A.
 * - `public`: sin datos de ONG ni sesión (justificación obligatoria).
 * - `platform`: solo del host de plataforma (justificación obligatoria).
 * - `fixed-tenant`: webhook o cron que opera sobre una ONG fija documentada (hoy LEGACY_INTEGRATION_TENANT_ID);
 *   `assert` prueba que no toca otras ONG (justificación obligatoria).
 */
export type IdorCase =
  | {
      kind: "by-id";
      run: (h: Harness, foreignId: string) => Promise<unknown>;
      foreignIds: (s: Seeded, h: Harness) => string[];
      expectDenied: (r: Outcome) => void;
    }
  | { kind: "no-id"; run: (h: Harness) => Promise<unknown>; assertScopedToA: (h: Harness) => Promise<void> }
  | { kind: "public"; reason: string }
  | { kind: "platform"; reason: string }
  | { kind: "fixed-tenant"; reason: string; assert: (h: Harness) => Promise<void> };

/** Última tarea del plan cerrada. Un pendiente de una tarea ≤ esta hace fallar el test (se olvidó migrarlo). */
export const IDOR_CURRENT_TASK = 24;

/** Tareas del plan de la Fase 3 que cubren IDOR (las únicas válidas en IDOR_PENDING). */
export const IDOR_ALLOWED_TASKS: readonly number[] = [11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24];

/** Usuarios de B y C (todos los roles) y el usuario de `_platform`: víctimas de las actions que reciben un userId. */
const foreignUserIds = (s: Seeded, h: Harness) => [
  ...(["B", "C"] as const).flatMap((k) => ROLE_KEYS.map((r) => s.users[`${k}:${r}`].id)),
  h.platformUserId,
];

/** Ids de los dominios sembrados de B, C y `_platform` (los llena seedPublicFixtures). */
const DOMAIN_IDS: string[] = [];
/** Ids de accesos de soporte sembrados en B, C y `_platform` (los llena seedPublicFixtures; se borran en cleanupIdorFixtures). */
const SUPPORT_GRANT_IDS: string[] = [];

const roles = () => import("@/app/admin/ajustes/roles/actions");
/** tenant_id/slug de B en el cuerpo: la action debe ignorarlos. */
const spoofB = (h: Harness) => spoofBody(h.tenantIdOf("B"), "ong-b");
const PW = "Iso-Idor-Pass-2030!";

const ROLES = "src/app/admin/ajustes/roles/actions.ts";

export const IDOR_CASES: Record<string, IdorCase> = {
  // Casos migrados de F2 (roles-idor.db.test.ts sigue igual). Acá corren con requirePermission REAL:
  // sesión de GoTrue del Presidente de A + headers firmados del proxy.
  [`${ROLES}#updateUserDetails`]: {
    kind: "by-id",
    run: async (h, id) => (await roles()).updateUserDetails(id, { full_name: "Pisado", email: "pisado@ong.test", ...spoofB(h) } as never),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserPassword`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserPassword(id, PW),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#deleteUser`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).deleteUser(id),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserRole`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserRole(id, "medico"),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
  [`${ROLES}#setUserActive`]: {
    kind: "by-id",
    run: async (_h, id) => (await roles()).setUserActive(id, false),
    foreignIds: foreignUserIds,
    expectDenied: expectNoEncontrado,
  },
};


// ─── Sitio público (Task 12): sin sesión de ONG; la ONG sale del Host firmado ───────────────────────────────────
// Ninguna recibe un id de otra ONG por parámetro, así que son `no-id`: el arnés las corre en `normal` y en
// `spoof-client` (headers x-forwarded-host/forwarded y cookies de B) y verifica la huella de B, C y `_platform`.
// Cada caso, además, mete tenant_id/slug/x-tenant-id de B en el cuerpo y comprueba que el efecto quedó en A.

const PUB = "src/app/(public)/actions.ts";
const FIRMAR = "src/app/(public)/asociarme/firmar/[token]/actions.ts";
const pub = () => import("@/app/(public)/actions");
const firmar = () => import("@/app/(public)/asociarme/firmar/[token]/actions");

/** Fixtures del sitio público que arma app-idor.db.test.ts ANTES de tomar las huellas (ver seedPublicFixtures). */
export const PUBLIC_TOKEN_A = "idor-token-borrador-de-A-0123456789";
export const PUBLIC_TOKEN_B = "idor-token-borrador-de-B-0123456789";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
/** Enlaces de contraseña sembrados (Task 23): 43 caracteres base64url, como newToken(). */
const RESET_TOKEN_B = "idorResetTokenDeLaOngB_000000000000000000bb";
const RESET_TOKEN_C = "idorResetTokenDeLaOngC_000000000000000000cc";
const RESET_TOKEN_PLATFORM = "idorResetTokenPlataforma_0000000000000000ff";
const ORG_A = { legal_name: "Asociación IDOR A", cuit: "20-12345678-6" };
const ORG_B = { legal_name: "Asociación IDOR B", cuit: "20-12345678-6" };
const COPY_KEY = "hero.headline";
const COPY_A = "Titulo propio de A";
const COPY_B = "Titulo propio de B";
const DNI_A = "30333444";
const DNI_B = "30111222";
const FIRMA =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";
const draftData = (dni: string) => ({
  nombre: "Ana", apellido: "García", edad: "34", telefono: "5491155550000", email: "ana@x.com",
  dni, codigo_vinculacion: "geQaSJR596596", numero_tramite: "123456", domicilio: "Av. Siempreviva 742",
  localidad: "Olivos", provincia: "Buenos Aires", medico_tratante: "Dra. Prueba", medico_matricula: "12345",
  diagnostico: "Dolor crónico", fecha_nacimiento: "1992-01-01",
});

/** Siembra la organización de A y B (razones sociales distintas) y un borrador con link de firma en cada una. */
export async function seedPublicFixtures(h: Harness): Promise<void> {
  await seedDeclaraciones(h);
  const { ORG_SETTINGS_KEY } = await import("@/lib/org/settings");
  for (const [k, org] of [["A", ORG_A], ["B", ORG_B]] as const) {
    await h.db.query(
      `insert into public.business_settings (tenant_id, key, value) values ($1, $2, $3::jsonb)
       on conflict (tenant_id, key) do update set value = excluded.value`,
      [h.tenantIdOf(k), ORG_SETTINGS_KEY, JSON.stringify(org)],
    );
  }
  // Insumos (Task 15): la RPC de compras imputa el egreso a la categoría "Insumos" (el check del movimiento la exige);
  // las ONG reales la traen de la migración 0022, las sembradas del catálogo no.
  await h.db.query(
    `insert into public.finance_categories (tenant_id, name, kind)
     select $1, 'Insumos', 'egreso' where not exists (select 1 from public.finance_categories where tenant_id = $1 and kind = 'egreso' and name = 'Insumos')`,
    [h.tenantIdOf("A")],
  );
  // Ajustes (Task 13): textos de A y B distintos, y la portada con foto propia solo en B.
  const { SITE_COPY_KEY } = await import("@/lib/site-copy/copy");
  const { LANDING_MEDIA_KEY } = await import("@/lib/landing/media");
  const copy = (t: string) => ({ fields: { [COPY_KEY]: t }, faq: null });
  const landingB = { hero: { src: `http://127.0.0.1/storage/v1/object/public/landing-media/${h.tenantIdOf("B")}/b.webp`, overlay: 0.4, blur: 0, fx: 50, fy: 50, zoom: 1 } };
  for (const [k, key, value] of [
    ["A", SITE_COPY_KEY, copy(COPY_A)],
    ["B", SITE_COPY_KEY, copy(COPY_B)],
    ["B", LANDING_MEDIA_KEY, landingB],
  ] as const) {
    await h.db.query(
      `insert into public.business_settings (tenant_id, key, value) values ($1, $2, $3::jsonb)
       on conflict (tenant_id, key) do update set value = excluded.value`,
      [h.tenantIdOf(k), key, JSON.stringify(value)],
    );
  }
  // Catálogo y Médicos (Task 14): foto de la genética y del médico de B y C en Storage (la huella incluye storage.objects)
  for (const k of ["B", "C"] as const) {
    const tid = h.tenantIdOf(k);
    for (const [bucket, id] of [["doctor-photos", h.seeded.rowIds[k].doctors], ["strain-images", h.seeded.rowIds[k].strains]] as const) {
      await h.db.query(
        `insert into storage.objects (bucket_id, name, metadata) values ($1, $2, '{"mimetype":"image/webp","size":12}'::jsonb)
         on conflict do nothing`,
        [bucket, `${tid}/${id}.webp`],
      );
    }
  }
  // Bandeja (Task 16): las conversaciones de B y C quedan tomadas por una persona y con mensajes sin leer, así
  // cerrar/marcar leído de una conversación ajena sería un cambio visible en la huella (no un no-op trivial).
  await h.db.query(
    `update public.conversations set unread = 3, handled_by = 'human', bot_active = false where tenant_id = any($1::uuid[])`,
    [[h.tenantIdOf("B"), h.tenantIdOf("C")]],
  );
  // Dominios (Task 22): un dominio verificado y primario por ONG ajena (B, C y `_platform`), para que un setPrimary/remove
  // ajeno cambiaría la huella (tenant_domains entra en ella). Se borran en cleanupIdorFixtures.
  DOMAIN_IDS.length = 0;
  for (const [tid, host] of [[h.tenantIdOf("B"), "idor-dominio-b.example.org"], [h.tenantIdOf("C"), "idor-dominio-c.example.org"], [PLATFORM_TENANT_ID, "idor-dominio-plataforma.example.org"]] as const) {
    const r = await h.db.query(
      `insert into public.tenant_domains (tenant_id, hostname, kind, status, verified_at, is_primary, verify_token_hash)
       values ($1, $2, 'custom', 'verified', now(), true, repeat('a', 64)) returning id`,
      [tid, host],
    );
    DOMAIN_IDS.push(r.rows[0].id as string);
  }
  // Soporte (Task 6): un acceso vigente por ONG ajena, para que revocar uno ajeno cambie la huella (support_access_grants entra en ella).
  SUPPORT_GRANT_IDS.length = 0;
  for (const tid of [h.tenantIdOf("B"), h.tenantIdOf("C"), PLATFORM_TENANT_ID]) {
    const r = await h.db.query(
      `insert into public.support_access_grants (tenant_id, admin_id, reason, expires_at) values ($1, $2, 'idor-soporte ajeno', now() + interval '30 minutes') returning id`,
      [tid, h.platformUserId],
    );
    SUPPORT_GRANT_IDS.push(r.rows[0].id as string);
  }
  // Enlaces de contraseña (Task 23): uno vigente por cada ONG ajena (B, C) y uno del usuario de `_platform`. Ninguna
  // action de A ni de la plataforma puede gastarlos: password_resets entra en la huella. Se borran en cleanupIdorFixtures.
  await h.db.query(
    `insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, 'iso-platform-idor@plataforma.test', $3)
     on conflict (auth_user_id) do nothing`,
    [h.platformUserId, PLATFORM_TENANT_ID, `idor-platform-alias-${h.platformUserId}@t-0000000000ff.id.miong.invalid`],
  );
  for (const [tid, uid, token] of [
    [h.tenantIdOf("B"), h.seeded.users["B:presidente"].id, RESET_TOKEN_B],
    [h.tenantIdOf("C"), h.seeded.users["C:presidente"].id, RESET_TOKEN_C],
    [PLATFORM_TENANT_ID, h.platformUserId, RESET_TOKEN_PLATFORM],
  ] as const) {
    await h.db.query(
      `insert into public.password_resets (tenant_id, auth_user_id, kind, token_hash, expires_at) values ($1, $2, 'reset', $3, now() + interval '1 hour')`,
      [tid, uid, sha(token)],
    );
  }
  for (const [k, token, dni] of [["A", PUBLIC_TOKEN_A, DNI_A], ["B", PUBLIC_TOKEN_B, DNI_B]] as const) {
    const r = await h.db.query(
      `update public.asociacion_borradores set token_hash = $2, expires_at = now() + interval '1 day', used_at = null, data = $3::jsonb
        where tenant_id = $1`,
      [h.tenantIdOf(k), sha(token), JSON.stringify(draftData(dni))],
    );
    if (r.rowCount !== 1) throw new Error(`seedPublicFixtures: sin borrador sembrado para ${k}`);
  }
}

const rowsOf = async (h: Harness, sql: string, params: unknown[]) => (await h.db.query(sql, params)).rows as Record<string, unknown>[];
const fail = (msg: string, v?: unknown): never => {
  throw new Error(v === undefined ? msg : `${msg}: ${JSON.stringify(v)}`);
};
/** Resultado de la última corrida de cada caso (el arnés descarta el valor de `run`). */
const last: Record<string, unknown> = {};
const run = (id: string, fn: (h: Harness) => Promise<unknown>) => async (h: Harness) => (last[id] = await fn(h));
const doc = (h: Harness, k: "A" | "B" | "C") => h.seeded.rowIds[k].doctors;
const nextMondayNoonUtc = () => {
  // lunes 09:00 ART (12:00Z), al menos 3 días adelante: cae dentro de la disponibilidad sembrada (lunes 09-12)
  const d = new Date(Date.now() + 3 * 86_400_000);
  d.setUTCHours(12, 0, 0, 0);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
};

const doctorsOf = async (h: Harness, tenant: "A" | "B" | "C") =>
  (await rowsOf(h, "select id from public.doctors where tenant_id = $1", [h.tenantIdOf(tenant)])).map((r) => String(r.id)).sort();
const expectOnlyADoctors = async (h: Harness, id: string, doctors: unknown) => {
  const got = (doctors as { id: string }[]).map((d) => d.id).sort();
  if (got.length === 0) fail(`${id}: A tiene un médico sembrado y no se devolvió ninguno`);
  if (JSON.stringify(got) !== JSON.stringify(await doctorsOf(h, "A"))) fail(`${id}: no son exactamente los médicos de A`, got);
};

/** Dónde quedó cada fila con ese valor: debe estar solo en A. */
async function onlyInA(h: Harness, table: string, col: string, value: string, label: string): Promise<void> {
  const rows = await rowsOf(h, `select tenant_id from public.${table} where ${col} = $1`, [value]);
  if (rows.length === 0) fail(`${label}: no quedó ninguna fila en ${table}`);
  const other = rows.filter((r) => r.tenant_id !== h.tenantId);
  if (other.length) fail(`${label}: filas de ${table} en otra ONG`, other);
}

const noRows = async (h: Harness, sql: string, params: unknown[], label: string) => {
  const rows = await rowsOf(h, sql, params);
  if (rows.length) fail(label, rows);
};

const asocInput = (dni: string) => ({
  ...draftData(dni), edad: "34", telefono: "+5491155550000", consentimiento: true, firma: FIRMA,
});
const lead = (h: Harness, over: Record<string, unknown>) => ({ ...spoofB(h), ...over });

Object.assign(IDOR_CASES, {
  [`${PUB}#getPublicDoctors`]: {
    kind: "no-id",
    run: run("pd", async () => (await pub()).getPublicDoctors()),
    assertScopedToA: (h) => expectOnlyADoctors(h, "getPublicDoctors", last.pd),
  },
  [`${PUB}#getPublicBookingSetup`]: {
    kind: "no-id",
    run: run("pbs", async () => (await pub()).getPublicBookingSetup()),
    assertScopedToA: (h) => expectOnlyADoctors(h, "getPublicBookingSetup", (last.pbs as { doctors: unknown }).doctors),
  },
  [`${PUB}#getPublicAvailability`]: {
    kind: "no-id",
    // el id del médico de B/C llega en el parámetro (es lo único que un cliente controla): en el Host de A no existe
    run: run("pa", async (h) => {
      const a = await pub();
      const today = new Date().toISOString().slice(0, 10);
      const to = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      const [b, c] = await Promise.all([
        a.getPublicAvailability(doc(h, "B"), { from: today, to }),
        a.getPublicAvailability(doc(h, "C"), { from: today, to }),
      ]);
      const own = await a.getPublicAvailability(doc(h, "A"), { from: today, to });
      return { b, c, own };
    }),
    assertScopedToA: async () => {
      const r = last.pa as { b: unknown[]; c: unknown[]; own: unknown[] };
      if (r.b.length || r.c.length) fail("getPublicAvailability: devolvió horarios de un médico de otra ONG", r);
      if (r.own.length === 0) fail("getPublicAvailability: control positivo: el médico de A debería tener horarios");
    },
  },
  [`${PUB}#previewDeclaracion`]: {
    kind: "no-id",
    run: run("pv", async (h) => {
      const datos: Record<string, unknown> = { ...asocInput(DNI_A), ...spoofB(h) };
      delete datos.firma; // el paso de vista previa no lleva firma
      return (await pub()).previewDeclaracion(datos);
    }),
    assertScopedToA: async () => {
      const r = last.pv as { ok: boolean; doc?: { paragraphs: string[] } };
      const text = JSON.stringify(r);
      if (!r.ok) fail("previewDeclaracion: control positivo: con la organización de A debería armar el documento", r);
      if (!text.includes(ORG_A.legal_name)) fail("previewDeclaracion: no usa la organización de A");
      if (text.includes(ORG_B.legal_name)) fail("previewDeclaracion: muestra la organización de B");
    },
  },
  [`${PUB}#submitLead`]: {
    kind: "no-id",
    run: run("sl", async (h) => (await pub()).submitLead(lead(h, { nombre: "Lead IDOR", email: "lead-idor@isolation.invalid", consentimiento: true }))),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.sl) !== JSON.stringify({ ok: true })) fail("submitLead", last.sl);
      await onlyInA(h, "contacts", "email", "lead-idor@isolation.invalid", "submitLead");
      const leads = await rowsOf(h, "select l.tenant_id from public.leads l join public.contacts c on c.id = l.contact_id where c.email = $1", ["lead-idor@isolation.invalid"]);
      if (leads.length === 0 || leads.some((r) => r.tenant_id !== h.tenantId)) fail("submitLead: el lead no quedó solo en A", leads);
    },
  },
  [`${PUB}#submitAsociacion`]: {
    kind: "no-id",
    run: run("sa", async (h) => (await pub()).submitAsociacion(lead(h, asocInput("30555666")))),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.sa) !== JSON.stringify({ ok: true })) fail("submitAsociacion", last.sa);
      await onlyInA(h, "leads", "dni", "30555666", "submitAsociacion");
      const [l] = await rowsOf(h, "select dj_texto from public.leads where dni = $1", ["30555666"]);
      if (!String(l.dj_texto).includes(ORG_A.legal_name) || String(l.dj_texto).includes(ORG_B.legal_name)) fail("submitAsociacion: la declaración no usa la organización de A");
    },
  },
  [`${PUB}#publicBookAppointment`]: {
    kind: "no-id",
    run: run("pb", async (h) => {
      const a = await pub();
      const base = { nombre: "Turno IDOR", dni: "30777888", codigoVinculacion: "AB12CD34EF567", telefono: "+5491155551234", email: "turno-idor@isolation.invalid", consentimiento: true, durationMin: 20, startsAt: nextMondayNoonUtc() };
      // médico de B en el Host de A: no existe (otro teléfono: el límite por identidad es de 3 por hora); después, el de A: queda el turno en A
      const foreign = await a.publicBookAppointment(lead(h, { ...base, telefono: "+5491155559999", doctorId: doc(h, "B") }));
      const own = await a.publicBookAppointment(lead(h, { ...base, doctorId: doc(h, "A") }));
      return { foreign, own };
    }),
    assertScopedToA: async (h) => {
      const r = last.pb as { foreign: unknown; own: { ok: boolean; error?: string } };
      if (JSON.stringify(r.foreign) !== JSON.stringify({ ok: false, error: "slot_invalido" })) fail("publicBookAppointment: el médico de B no debería existir en A", r.foreign);
      // en la 2ª corrida (spoof-client) el horario ya lo ocupó la 1ª; el turno de A se verifica abajo
      if (!r.own.ok && r.own.error !== "slot_ocupado" && r.own.error !== "slot_invalido") fail("publicBookAppointment: control positivo", r.own);
      await onlyInA(h, "contacts", "email", "turno-idor@isolation.invalid", "publicBookAppointment");
      const appts = await rowsOf(h, "select a.tenant_id, a.doctor_id from public.appointments a join public.contacts c on c.id = a.contact_id where c.email = $1", ["turno-idor@isolation.invalid"]);
      if (appts.length === 0 || appts.some((x) => x.tenant_id !== h.tenantId || x.doctor_id !== doc(h, "A"))) fail("publicBookAppointment: el turno no quedó solo en A con el médico de A", appts);
    },
  },
  [`${FIRMAR}#previewByToken`]: {
    kind: "no-id",
    run: run("pt", async () => {
      const f = await firmar();
      return { foreign: await f.previewByToken(PUBLIC_TOKEN_B), own: await f.previewByToken(PUBLIC_TOKEN_A) };
    }),
    assertScopedToA: async () => {
      const r = last.pt as { foreign: unknown; own: { ok: boolean } };
      if (JSON.stringify(r.foreign) !== JSON.stringify({ ok: false })) fail("previewByToken: el token de un borrador de B no debe resolver en A", r.foreign);
      if (!r.own.ok || JSON.stringify(r.own).includes(ORG_B.legal_name)) fail("previewByToken: control positivo con el token de A", r.own);
    },
  },
  [`${FIRMAR}#submitByToken`]: {
    kind: "no-id",
    run: run("st", async () => (await firmar()).submitByToken(PUBLIC_TOKEN_B, FIRMA)),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.st) !== JSON.stringify({ ok: false })) fail("submitByToken: el token de un borrador de B no debe resolver en A", last.st);
      // el claim no lo tocó y no se creó ningún lead con sus datos, ni en A ni en B
      await noRows(h, "select id from public.leads where dni = $1", [DNI_B], "submitByToken: se creó un lead con los datos del borrador de B");
      await noRows(h, "select id from public.asociacion_borradores where tenant_id = $1 and used_at is not null", [h.tenantIdOf("B")], "submitByToken: se reclamó el borrador de B");
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Panel — Ajustes (Task 13): sesión real de A (Presidente) ───────────────────────────────────────────────────
// Los listados/altas no reciben ids: son `no-id` (el arnés las corre en normal y spoof-client y compara las huellas
// de B, C y _platform). Las que reciben un id de documento son `by-id` con los documentos de B y C.

const AJ = "src/app/admin/ajustes";
const ajustes = () => import("@/app/admin/ajustes/actions");
const textos = () => import("@/app/admin/ajustes/textos/actions");
const imagenes = () => import("@/app/admin/ajustes/imagenes/actions");
const documentos = () => import("@/app/admin/ajustes/documentos/actions");
const ORG_AJ = { legal_name: "Asociación Ajustes A", cuit: "20-12345678-6", contact_email: "contacto-a@isolation.invalid" };
const TEXT_AJ = "Titulo guardado en A";
const NOT_FOUND_DOC = { ok: false, error: "No se encontró el archivo." };

/** Usuarios creados por los casos de createUser: el arnés los borra al final (no son de los sembrados `iso-*`). */
export const idorCreatedUserIds: string[] = [];
export async function cleanupIdorFixtures(h: Harness): Promise<void> {
  if (uploadedBrandPaths.length) {
    const env = localEnv();
    await createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("landing-media").remove(uploadedBrandPaths.splice(0));
  }
  await h.db.query("delete from public.tenant_domains where hostname like 'idor-%.example.org'");
  await h.db.query("delete from public.support_access_grants where reason like 'idor-%'");
  await h.db.query("delete from public.password_resets where token_hash = any($1::text[])", [[RESET_TOKEN_B, RESET_TOKEN_C, RESET_TOKEN_PLATFORM].map(sha)]);
  if (idorCreatedUserIds.length === 0) return;
  await h.db.query("delete from auth.identities where user_id = any($1::uuid[])", [idorCreatedUserIds]);
  await h.db.query("delete from auth.users where id = any($1::uuid[])", [idorCreatedUserIds]);
}
let newUsers = 0;
const settingOf = async (h: Harness, k: "A" | "B" | "C", key: string) =>
  (await rowsOf(h, "select value from public.business_settings where tenant_id = $1 and key = $2", [h.tenantIdOf(k), key]))[0]?.value as Record<string, unknown> | undefined;
const webpForm = () => {
  const f = new FormData();
  f.set("image", new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], "x.webp", { type: "image/webp" }));
  return f;
};

/** Ids de documentos de B y C (sembrados) y uno al azar (el tenant `_platform` no tiene documentos). */
const foreignDocIds = (s: Seeded) => [s.rowIds.B.org_documents, s.rowIds.C.org_documents, "99999999-9999-4999-8999-999999999999"];
const expectDocNotFound = (o: Outcome) => {
  if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify(NOT_FOUND_DOC)) fail("se esperaba 'No se encontró el archivo.'", o);
};

Object.assign(IDOR_CASES, {
  [`${AJ}/actions.ts#getOrgSettings`]: {
    kind: "no-id",
    run: run("gos", async () => (await ajustes()).getOrgSettings()),
    assertScopedToA: async () => {
      const r = last.gos as { legal_name: string | null };
      if (r.legal_name !== ORG_A.legal_name && r.legal_name !== ORG_AJ.legal_name) fail("getOrgSettings: no es la organización de A", r);
    },
  },
  [`${AJ}/actions.ts#saveOrgSettings`]: {
    kind: "no-id",
    run: run("sos", async (h) => (await ajustes()).saveOrgSettings({ ...ORG_AJ, reprocann_registration: "REG-AJ", ...spoofB(h) } as never, "legal")),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.sos) !== JSON.stringify({ ok: true })) fail("saveOrgSettings", last.sos);
      const { ORG_SETTINGS_KEY } = await import("@/lib/org/settings");
      const a = await settingOf(h, "A", ORG_SETTINGS_KEY);
      if (a?.legal_name !== ORG_AJ.legal_name) fail("saveOrgSettings: A no quedó con lo guardado", a);
      if ((await settingOf(h, "B", ORG_SETTINGS_KEY))?.legal_name !== ORG_B.legal_name) fail("saveOrgSettings: pisó la organización de B");
    },
  },
  [`${AJ}/textos/actions.ts#getCopyOverrides`]: {
    kind: "no-id",
    run: run("gco", async () => (await textos()).getCopyOverrides()),
    assertScopedToA: async () => {
      const r = JSON.stringify(last.gco);
      if (r.includes(COPY_B)) fail("getCopyOverrides: devolvió los textos de B", r);
      if (!r.includes(COPY_A) && !r.includes(TEXT_AJ)) fail("getCopyOverrides: control positivo: debería traer los textos de A", r);
    },
  },
  [`${AJ}/textos/actions.ts#saveSiteCopy`]: {
    kind: "no-id",
    run: run("ssc", async (h) => (await textos()).saveSiteCopy({ fields: { [COPY_KEY]: TEXT_AJ }, faq: null, ...spoofB(h) } as never)),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.ssc) !== JSON.stringify({ ok: true })) fail("saveSiteCopy", last.ssc);
      const { SITE_COPY_KEY } = await import("@/lib/site-copy/copy");
      const a = JSON.stringify(await settingOf(h, "A", SITE_COPY_KEY));
      if (!a.includes(TEXT_AJ)) fail("saveSiteCopy: A no quedó con lo guardado", a);
      if (!JSON.stringify(await settingOf(h, "B", SITE_COPY_KEY)).includes(COPY_B)) fail("saveSiteCopy: pisó los textos de B");
    },
  },
  [`${AJ}/imagenes/actions.ts#getLandingMediaAdmin`]: {
    kind: "no-id",
    run: run("glm", async () => (await imagenes()).getLandingMediaAdmin()),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.glm).includes(h.tenantIdOf("B"))) fail("getLandingMediaAdmin: devolvió la portada de B", last.glm);
    },
  },
  [`${AJ}/imagenes/actions.ts#listLandingImages`]: {
    kind: "no-id",
    run: run("lli", async () => (await imagenes()).listLandingImages()),
    assertScopedToA: async (h) => {
      const text = JSON.stringify(last.lli);
      for (const k of ["B", "C"] as const) if (text.includes(h.tenantIdOf(k))) fail(`listLandingImages: devolvió fotos de ${k}`, text);
    },
  },
  [`${AJ}/imagenes/actions.ts#saveLandingSlot`]: {
    kind: "no-id",
    run: run("sls", async (h) => {
      const m = await imagenes();
      const slot = (src: string) => ({ src, overlay: 0.3, blur: 0, fx: 50, fy: 50, zoom: 1, ...spoofB(h) });
      // la foto de la carpeta de B no se acepta; una incluida sí se guarda, en A
      const foreign = await m.saveLandingSlot("hero", slot(`https://x.test/storage/v1/object/public/landing-media/${h.tenantIdOf("B")}/b.webp`) as never);
      const own = await m.saveLandingSlot("intro", slot("/landing/idor-a.webp") as never);
      return { foreign, own };
    }),
    assertScopedToA: async (h) => {
      const r = last.sls as { foreign: unknown; own: unknown };
      if (JSON.stringify(r.foreign) !== JSON.stringify({ ok: false, error: "imagen_no_permitida" })) fail("saveLandingSlot: la foto de B no debe aceptarse", r.foreign);
      if (JSON.stringify(r.own) !== JSON.stringify({ ok: true })) fail("saveLandingSlot: control positivo", r.own);
      const a = JSON.stringify(await settingOf(h, "A", "landing_media"));
      if (!a.includes("/landing/idor-a.webp") || a.includes(h.tenantIdOf("B"))) fail("saveLandingSlot: A no quedó solo con su foto", a);
    },
  },
  [`${AJ}/imagenes/actions.ts#resetLandingSlot`]: {
    kind: "no-id",
    run: run("rls", async () => (await imagenes()).resetLandingSlot("hero")),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.rls) !== JSON.stringify({ ok: true })) fail("resetLandingSlot", last.rls);
      // el hero de B (sembrado) sigue ahí
      if (!JSON.stringify(await settingOf(h, "B", "landing_media")).includes("b.webp")) fail("resetLandingSlot: tocó la portada de B");
    },
  },
  [`${AJ}/imagenes/actions.ts#uploadLandingImage`]: {
    kind: "no-id",
    run: run("uli", async () => (await imagenes()).uploadLandingImage(webpForm())),
    assertScopedToA: async (h) => {
      const r = last.uli as { ok: boolean; url?: string };
      if (!r.ok || !r.url?.includes(`/landing-media/${h.tenantId}/`)) fail("uploadLandingImage: no quedó en la carpeta de A", r);
      const name = decodeURIComponent(String(r.url).split("/landing-media/")[1]);
      const rows = await rowsOf(h, "select name from storage.objects where bucket_id = 'landing-media' and name = $1", [name]);
      if (rows.length !== 1) fail("uploadLandingImage: no existe el objeto subido", name);
    },
  },
  [`${AJ}/documentos/actions.ts#listOrgDocuments`]: {
    kind: "no-id",
    run: run("lod", async () => (await documentos()).listOrgDocuments()),
    assertScopedToA: async (h) => {
      const ids = (last.lod as { id: string }[]).map((d) => d.id);
      const mine = (await rowsOf(h, "select id from public.org_documents where tenant_id = $1", [h.tenantId])).map((r) => String(r.id));
      if (ids.length === 0) fail("listOrgDocuments: control positivo: A tiene un documento sembrado");
      if (ids.some((i) => !mine.includes(i))) fail("listOrgDocuments: devolvió documentos de otra ONG", ids);
    },
  },
  // La subida va en dos pasos (Vercel corta con 413 los pedidos de más de ~4,5 MB): permiso firmado y confirmación.
  [`${AJ}/documentos/actions.ts#prepareOrgDocumentUpload`]: {
    kind: "no-id",
    run: run("pod", async (h) => (await documentos()).prepareOrgDocumentUpload({ doc_key: "estatuto", mime: "application/pdf", size: 1024, ...spoofB(h) } as never)),
    assertScopedToA: async (h) => {
      const r = last.pod as { ok?: boolean; path?: string; token?: string };
      if (!r?.ok || !r.token) fail("prepareOrgDocumentUpload: control positivo: A obtiene el permiso", r);
      if (!String(r.path).startsWith(`${h.tenantId}/estatuto/`)) fail("prepareOrgDocumentUpload: la ruta no es de la carpeta de A", r);
    },
  },
  [`${AJ}/documentos/actions.ts#confirmOrgDocumentUpload`]: {
    kind: "no-id",
    // Una ruta de B (o un archivo que nunca se subió) no se registra: la ruta tiene que ser la que armó el servidor para A.
    run: run("cod", async (h) => (await documentos()).confirmOrgDocumentUpload({ doc_key: "estatuto", path: `${h.tenantIdOf("B")}/estatuto/${RANDOM_ID}.pdf`, name: "idor.pdf", mime: "application/pdf" })),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.cod) !== JSON.stringify({ ok: false, error: "Archivo inválido." })) fail("confirmOrgDocumentUpload: debía rechazar la ruta de B", last.cod);
      const docs = await rowsOf(h, "select id from public.org_documents where file_path like $1", [`${h.tenantIdOf("B")}/estatuto/${RANDOM_ID}%`]);
      if (docs.length > 0) fail("confirmOrgDocumentUpload: registró una ruta ajena");
    },
  },
  [`${AJ}/documentos/actions.ts#deleteOrgDocument`]: {
    kind: "by-id",
    run: async (_h, id) => (await documentos()).deleteOrgDocument(id),
    foreignIds: foreignDocIds,
    expectDenied: expectDocNotFound,
  },
  [`${AJ}/documentos/actions.ts#getOrgDocumentUrl`]: {
    kind: "by-id",
    run: async (_h, id) => (await documentos()).getOrgDocumentUrl(id),
    foreignIds: foreignDocIds,
    expectDenied: expectDocNotFound,
  },
  [`${ROLES}#listOrgUsers`]: {
    kind: "no-id",
    run: run("lou", async () => (await roles()).listOrgUsers()),
    assertScopedToA: async (h) => {
      const ids = (last.lou as { id: string }[]).map((u) => u.id).sort();
      const mine = (await rowsOf(h, "select id from public.profiles where tenant_id = $1", [h.tenantId])).map((r) => String(r.id)).sort();
      if (ids.length === 0 || JSON.stringify(ids) !== JSON.stringify(mine)) fail("listOrgUsers: no son exactamente los usuarios de A", ids);
      if (JSON.stringify(last.lou).includes("miong.invalid")) fail("listOrgUsers: expone el alias de Auth");
    },
  },
  [`${ROLES}#createUser`]: {
    kind: "no-id",
    run: run("cu", async (h) => {
      const email = `idor-nuevo-${++newUsers}@ong.test`;
      const res = await (await roles()).createUser({ email, full_name: "Nuevo IDOR", role: "tesoreria", invite: false, password: PW, ...spoofB(h) } as never);
      last.cuEmail = email;
      return res;
    }),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.cu) !== JSON.stringify({ ok: true, invited: false })) fail("createUser", last.cu);
      const rows = await rowsOf(
        h,
        `select tu.auth_user_id, tu.tenant_id, p.tenant_id as profile_tenant, u.raw_app_meta_data ->> 'tenant_id' as jwt_tenant
           from public.tenant_users tu join public.profiles p on p.id = tu.auth_user_id join auth.users u on u.id = tu.auth_user_id
          where tu.login_email = $1`,
        [last.cuEmail],
      );
      if (rows.length !== 1) fail("createUser: no quedó exactamente una cuenta", rows);
      idorCreatedUserIds.push(String(rows[0].auth_user_id));
      if ([rows[0].tenant_id, rows[0].profile_tenant, rows[0].jwt_tenant].some((t) => t !== h.tenantId)) fail("createUser: la cuenta no nació en A", rows[0]);
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Panel — Catálogo y Médicos (Task 14): sesión real de A (Presidente), ids de B, C y _platform ────────────────
// Todas las by-id esperan `no_encontrado` exacto (o null/void en las lecturas y en setDoctorActive). Además el arnés
// compara la huella de B/C/_platform, que incluye sus archivos de storage (foto de la genética y del médico).
// Las entradas inline de las páginas (MedicoDetallePage/MisHorariosPage) son envoltorios de una línea sobre las
// actions de medicos/actions.ts con el id de la URL: se prueban llamando a la misma action con el id ajeno.

const CAT = "src/app/admin/catalogo/actions.ts";
const MED = "src/app/admin/medicos/actions.ts";
const MED_PAGE = "src/app/admin/medicos/[id]/page.tsx#MedicoDetallePage";
const HOR_PAGE = "src/app/admin/mis-horarios/page.tsx#MisHorariosPage";
const catalogo = () => import("@/app/admin/catalogo/actions");
const medicos = () => import("@/app/admin/medicos/actions");
const RANDOM_ID = "99999999-9999-4999-8999-999999999999";
const foreignOf = (table: string) => (s: Seeded) => [s.rowIds.B[table], s.rowIds.C[table], RANDOM_ID];
const expectNull = (o: Outcome) => {
  if (o.kind !== "value" || o.value !== null) fail("se esperaba null (no encontrado)", o);
};
/** setDoctorActive no devuelve nada: la denegación es que no escribe (la huella de B/C lo verifica). */
const expectVoid = (o: Outcome) => {
  if (o.kind !== "value" || o.value !== undefined) fail("se esperaba void sin efecto", o);
};
/** setMemberStatus devuelve null (sin cupo: "cupo_socios"): una denegación no devuelve "cupo_socios" ni cambia nada. */
const expectVoidOrNull = (o: Outcome) => {
  if (o.kind !== "value" || (o.value !== undefined && o.value !== null)) fail("se esperaba void/null sin efecto", o);
};
const photoFormOf = (name: string) => {
  const f = new FormData();
  f.set(name, new File([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])], "x.webp", { type: "image/webp" }));
  return f;
};
const strainInput = (h: Harness) => ({
  name: "Pisada", type: "hibrida", description: "", lineage: "", thc_pct: "", cbd_pct: "", terpenes: [], effects: [], uses: [], flavors: [],
  published: true, sort_order: "0", ...spoofB(h),
});
const BLOCK = { weekday: 2, start_time: "10:00", end_time: "11:00", slot_minutes: 20 };

const strainsOf = async (h: Harness, k: "A" | "B" | "C") =>
  (await rowsOf(h, "select id from public.strains where tenant_id = $1", [h.tenantIdOf(k)])).map((r) => String(r.id)).sort();

Object.assign(IDOR_CASES, {
  [`${CAT}#listStrains`]: {
    kind: "no-id",
    run: run("ls", async () => (await catalogo()).listStrains()),
    assertScopedToA: async (h) => {
      const got = (last.ls as { id: string }[]).map((x) => x.id).sort();
      if (got.length === 0) fail("listStrains: control positivo: A tiene una genética sembrada");
      if (JSON.stringify(got) !== JSON.stringify(await strainsOf(h, "A"))) fail("listStrains: no son exactamente las genéticas de A", got);
    },
  },
  [`${CAT}#getStrain`]: { kind: "by-id", run: async (_h, id) => (await catalogo()).getStrain(id), foreignIds: foreignOf("strains"), expectDenied: expectNull },
  [`${CAT}#saveStrain`]: {
    kind: "by-id",
    run: async (h, id) => (await catalogo()).saveStrain(id, strainInput(h) as never),
    foreignIds: foreignOf("strains"),
    expectDenied: expectNoEncontrado,
  },
  [`${CAT}#setStrainPublished`]: { kind: "by-id", run: async (_h, id) => (await catalogo()).setStrainPublished(id, true), foreignIds: foreignOf("strains"), expectDenied: expectNoEncontrado },
  [`${CAT}#deleteStrain`]: { kind: "by-id", run: async (_h, id) => (await catalogo()).deleteStrain(id), foreignIds: foreignOf("strains"), expectDenied: expectNoEncontrado },
  [`${CAT}#uploadStrainImage`]: {
    kind: "by-id",
    run: async (h, id) => (await catalogo()).uploadStrainImage(id, (() => { const f = photoFormOf("image"); for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v); return f; })()),
    foreignIds: foreignOf("strains"),
    expectDenied: expectNoEncontrado,
  },
  [`${CAT}#removeStrainImage`]: { kind: "by-id", run: async (_h, id) => (await catalogo()).removeStrainImage(id), foreignIds: foreignOf("strains"), expectDenied: expectNoEncontrado },

  [`${MED}#listDoctors`]: {
    kind: "no-id",
    run: run("ld", async () => (await medicos()).listDoctors()),
    assertScopedToA: async (h) => expectOnlyADoctors(h, "listDoctors", last.ld),
  },
  [`${MED}#getDoctor`]: { kind: "by-id", run: async (_h, id) => (await medicos()).getDoctor(id), foreignIds: foreignOf("doctors"), expectDenied: expectNull },
  [`${MED}#getDoctorDeleteImpact`]: { kind: "by-id", run: async (_h, id) => (await medicos()).getDoctorDeleteImpact(id), foreignIds: foreignOf("doctors"), expectDenied: expectNull },
  [`${MED}#updateDoctor`]: {
    kind: "by-id",
    run: async (h, id) => (await medicos()).updateDoctor(id, { full_name: "Pisado", ...spoofB(h) } as never),
    foreignIds: foreignOf("doctors"),
    expectDenied: expectNoEncontrado,
  },
  [`${MED}#setDoctorActive`]: { kind: "by-id", run: async (_h, id) => (await medicos()).setDoctorActive(id, false), foreignIds: foreignOf("doctors"), expectDenied: expectVoid },
  [`${MED}#setDoctorAvailability`]: { kind: "by-id", run: async (_h, id) => (await medicos()).setDoctorAvailability(id, [BLOCK]), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED}#addTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).addTimeOff(id, { date: "2031-01-01" }), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED}#removeTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).removeTimeOff(id), foreignIds: foreignOf("doctor_time_off"), expectDenied: expectNoEncontrado },
  [`${MED}#uploadDoctorPhoto`]: {
    kind: "by-id",
    run: async (h, id) => (await medicos()).uploadDoctorPhoto(id, (() => { const f = photoFormOf("photo"); for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v); return f; })()),
    foreignIds: foreignOf("doctors"),
    expectDenied: expectNoEncontrado,
  },
  [`${MED}#removeDoctorPhoto`]: { kind: "by-id", run: async (_h, id) => (await medicos()).removeDoctorPhoto(id), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED}#deleteDoctor`]: { kind: "by-id", run: async (_h, id) => (await medicos()).deleteDoctor(id, "cualquiera"), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },

  // Entradas inline de las páginas: envoltorios sobre las actions de arriba con el id de la URL.
  [`${MED_PAGE}.onSubmit`]: { kind: "by-id", run: async (h, id) => (await medicos()).updateDoctor(id, { full_name: "Pisado", ...spoofB(h) } as never), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED_PAGE}.toggleActive`]: { kind: "by-id", run: async (_h, id) => (await medicos()).setDoctorActive(id, true), foreignIds: foreignOf("doctors"), expectDenied: expectVoid },
  [`${MED_PAGE}.saveAvailability`]: { kind: "by-id", run: async (_h, id) => (await medicos()).setDoctorAvailability(id, [BLOCK]), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED_PAGE}.onAddTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).addTimeOff(id, { date: "2031-02-01", reason: "x" }), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${MED_PAGE}.onRemoveTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).removeTimeOff(id), foreignIds: foreignOf("doctor_time_off"), expectDenied: expectNoEncontrado },
  [`${HOR_PAGE}.saveAvailability`]: { kind: "by-id", run: async (_h, id) => (await medicos()).setDoctorAvailability(id, [BLOCK]), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${HOR_PAGE}.onAddTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).addTimeOff(id, { date: "2031-03-01" }), foreignIds: foreignOf("doctors"), expectDenied: expectNoEncontrado },
  [`${HOR_PAGE}.onRemoveTimeOff`]: { kind: "by-id", run: async (_h, id) => (await medicos()).removeTimeOff(id), foreignIds: foreignOf("doctor_time_off"), expectDenied: expectNoEncontrado },
} satisfies Record<string, IdorCase>);

// ─── Panel — Socios, Leads, Turnos, Insumos y ticket del Dispensario (Task 15) ──────────────────────────────────
// Sesión real de A (Presidente). Las by-id reciben ids de B, C y un uuid al azar (el tenant `_platform` no tiene filas
// de ONG) y esperan `no_encontrado` / null / vacío según la action; el arnés compara la huella de B, C y _platform.
// Las que arman algo con ids que elige el cliente (bookAppointment, assignLead) prueban cada referencia ajena por separado.
// Las entradas inline de las páginas de socios son envoltorios sobre las mismas actions con el id de la URL.
// Los listados/altas no reciben ids: `no-id`, con control positivo (A ve lo suyo) y verificación de dónde quedó lo creado.

const SOC = "src/app/admin/socios/actions.ts";
const SOC_EXTRAS = "src/app/admin/socios/extras-actions.ts";
const SOC_PAGE = "src/app/admin/socios/[id]/page.tsx#SocioDetallePage";
const SOC_NEW = "src/app/admin/socios/nuevo/page.tsx#NuevoSocioPage";
const LEA = "src/app/admin/leads-lista/actions.ts";
const TUR = "src/app/admin/turnos/actions.ts";
const INS = "src/app/admin/finanzas/insumos/actions.ts";
const TICKET = "src/app/admin/dispensario/[id]/ticket/route.ts#GET";
const socios = () => import("@/app/admin/socios/actions");
const sociosExtras = () => import("@/app/admin/socios/extras-actions");
const leads = () => import("@/app/admin/leads-lista/actions");
const turnos = () => import("@/app/admin/turnos/actions");
const insumos = () => import("@/app/admin/finanzas/insumos/actions");

/** Ids de varias tablas de B y C (y uno al azar): para actions donde el id ajeno puede ser de cualquier clase. */
const foreignOfMany = (...tables: string[]) => (s: Seeded) => [...tables.flatMap((t) => [s.rowIds.B[t], s.rowIds.C[t]]), RANDOM_ID];
const expectJson = (expected: unknown) => (o: Outcome) => {
  if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify(expected)) fail(`se esperaba ${JSON.stringify(expected)}`, o);
};
const idsOf = (v: unknown) => (v as { id: string }[]).map((x) => String(x.id)).sort();
const idsIn = async (h: Harness, table: string, k: "A" | "B" | "C") =>
  (await rowsOf(h, `select id from public.${table} where tenant_id = $1`, [h.tenantIdOf(k)])).map((r) => String(r.id)).sort();
/** El listado devuelve filas, todas de A (subconjunto de lo sembrado/creado en A) y al menos una (control positivo). */
const expectOnlyA = async (h: Harness, label: string, table: string, got: unknown) => {
  const ids = idsOf(got);
  const mine = await idsIn(h, table, "A");
  if (ids.length === 0) fail(`${label}: control positivo: A tiene filas de ${table}`);
  if (ids.some((i) => !mine.includes(i))) fail(`${label}: devolvió filas de otra ONG`, ids);
};
/** Convierte el Outcome de callRoute en lo que el arnés espera de una action (valor, o el throw de next/navigation). */
function unwrap(o: Outcome): unknown {
  if (o.kind === "value") return o.value;
  if (o.kind === "redirect") throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${o.location};307;` });
  if (o.kind === "not-found") throw Object.assign(new Error("NEXT_NOT_FOUND"), { digest: `NEXT_HTTP_ERROR_FALLBACK;${o.status}` });
  throw Object.assign(new Error(o.message), { name: o.name });
}
let sn = 0;
const uniq = () => `${Date.now().toString(36)}${++sn}`;
const memberInput = (h: Harness, n: string) => ({
  first_name: "Nuevo", last_name: `Socio${n}`, dni: `${40_000_000 + sn}`, email: `socio-${n}@isolation.invalid`, ...spoofB(h),
});

Object.assign(IDOR_CASES, {
  // ── Socios ──
  [`${SOC}#listMembers`]: {
    kind: "no-id",
    run: run("lm", async () => (await socios()).listMembers()),
    assertScopedToA: (h) => expectOnlyA(h, "listMembers", "members", last.lm),
  },
  [`${SOC}#createMember`]: {
    kind: "no-id",
    run: run("cm", async (h) => {
      const n = uniq();
      const input = memberInput(h, n);
      last.cmDni = input.dni;
      return (await socios()).createMember(input as never);
    }),
    assertScopedToA: async (h) => {
      const r = last.cm as { ok: boolean; memberId?: string };
      if (!r.ok) fail("createMember", r);
      const rows = await rowsOf(h, "select tenant_id, contact_id from public.members where id = $1", [r.memberId]);
      if (rows.length !== 1 || rows[0].tenant_id !== h.tenantId) fail("createMember: el socio no quedó en A", rows);
      const c = await rowsOf(h, "select tenant_id from public.contacts where id = $1", [rows[0].contact_id]);
      if (c.length !== 1 || c[0].tenant_id !== h.tenantId) fail("createMember: el contacto no quedó en A", c);
    },
  },
  [`${SOC}#getMember`]: { kind: "by-id", run: async (_h, id) => (await socios()).getMember(id), foreignIds: foreignOf("members"), expectDenied: expectNull },
  // Notas y adjuntos de la ficha (extras-actions): todas buscan el socio por id dentro de la ONG de la sesión.
  [`${SOC_EXTRAS}#getMemberExtras`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).getMemberExtras(id), foreignIds: foreignOf("members"), expectDenied: expectNull },
  [`${SOC_EXTRAS}#addMemberNote`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).addMemberNote(id, "nota ajena"), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC_EXTRAS}#deleteMemberNote`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).deleteMemberNote(id, RANDOM_ID), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC_EXTRAS}#prepareMemberFileUpload`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).prepareMemberFileUpload({ member_id: id, mime: "application/pdf", size: 1024 }), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC_EXTRAS}#confirmMemberFileUpload`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).confirmMemberFileUpload({ member_id: id, path: `x/members/${id}/${RANDOM_ID}.pdf`, name: "x.pdf", mime: "application/pdf" }), foreignIds: foreignOf("members"), expectDenied: expectJson({ ok: false, error: "Archivo inválido." }) },
  [`${SOC_EXTRAS}#deleteMemberFile`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).deleteMemberFile(id, RANDOM_ID), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC_EXTRAS}#getMemberFileUrl`]: { kind: "by-id", run: async (_h, id) => (await sociosExtras()).getMemberFileUrl(id, RANDOM_ID), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC}#updateMember`]: {
    kind: "by-id",
    run: async (h, id) => (await socios()).updateMember(id, { notes: "pisado", phone: "1100000000", ...spoofB(h) } as never),
    foreignIds: foreignOf("members"),
    expectDenied: expectNoEncontrado,
  },
  [`${SOC}#setMemberStatus`]: { kind: "by-id", run: async (_h, id) => (await socios()).setMemberStatus(id, "inactivo"), foreignIds: foreignOf("members"), expectDenied: expectVoidOrNull },
  [`${SOC}#deleteMember`]: { kind: "by-id", run: async (_h, id) => (await socios()).deleteMember(id), foreignIds: foreignOf("members"), expectDenied: expectNoEncontrado },
  [`${SOC_PAGE}.onSubmit`]: {
    kind: "by-id",
    run: async (h, id) => (await socios()).updateMember(id, { first_name: "Pisado", ...spoofB(h) } as never),
    foreignIds: foreignOf("members"),
    expectDenied: expectNoEncontrado,
  },
  [`${SOC_PAGE}.toggleStatus`]: { kind: "by-id", run: async (_h, id) => (await socios()).setMemberStatus(id, "activo"), foreignIds: foreignOf("members"), expectDenied: expectVoidOrNull },
  [`${SOC_NEW}.onSubmit`]: {
    kind: "no-id",
    run: run("nso", async (h) => (await socios()).createMember(memberInput(h, uniq()) as never)),
    assertScopedToA: async (h) => {
      const r = last.nso as { ok: boolean; memberId?: string };
      if (!r.ok) fail("NuevoSocioPage.onSubmit", r);
      const rows = await rowsOf(h, "select tenant_id from public.members where id = $1", [r.memberId]);
      if (rows.length !== 1 || rows[0].tenant_id !== h.tenantId) fail("NuevoSocioPage.onSubmit: el socio no quedó en A", rows);
    },
  },

  // ── Leads ──
  [`${LEA}#getLeads`]: {
    kind: "no-id",
    run: run("gl", async () => (await leads()).getLeads({ page: 1 })),
    assertScopedToA: (h) => expectOnlyA(h, "getLeads", "leads", (last.gl as { rows: unknown }).rows),
  },
  [`${LEA}#getAssignableUsers`]: {
    kind: "no-id",
    run: run("gau", async () => (await leads()).getAssignableUsers()),
    assertScopedToA: (h) => expectOnlyA(h, "getAssignableUsers", "profiles", last.gau),
  },
  [`${LEA}#getLeadDetail`]: { kind: "by-id", run: async (_h, id) => (await leads()).getLeadDetail(id), foreignIds: foreignOf("leads"), expectDenied: expectNull },
  [`${LEA}#getLeadDrawerData`]: {
    kind: "by-id",
    run: async (_h, id) => (await leads()).getLeadDrawerData(id),
    foreignIds: foreignOf("leads"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { detail: unknown }) : null;
      if (!v || v.detail !== null) fail("getLeadDrawerData: el detalle de un lead ajeno debe ser null", o);
      if (JSON.stringify(v).includes("ong-b")) fail("getLeadDrawerData: trae datos de B", o);
    },
  },
  [`${LEA}#assignLead`]: {
    kind: "by-id",
    // el id ajeno como lead (con A sin asignar) y como usuario destino de un lead de A
    run: async (h, id) => {
      const m = await leads();
      return [await m.assignLead(id, null), await m.assignLead(h.seeded.rowIds.A.leads, id)];
    },
    foreignIds: (s, h) => [s.rowIds.B.leads, s.rowIds.C.leads, RANDOM_ID, ...foreignUserIds(s, h)],
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { ok?: boolean; error?: string }[]) : null;
      if (!v || JSON.stringify(v[0]) !== JSON.stringify({ ok: false, error: "no_encontrado" }) || JSON.stringify(v[1]) !== JSON.stringify({ ok: false, error: "destino_invalido" })) {
        fail("assignLead: se esperaba no_encontrado y destino_invalido", o);
      }
    },
  },
  [`${LEA}#setLeadStatus`]: { kind: "by-id", run: async (_h, id) => (await leads()).setLeadStatus(id, "en_seguimiento"), foreignIds: foreignOf("leads"), expectDenied: expectNoEncontrado },
  [`${LEA}#addLeadNote`]: { kind: "by-id", run: async (_h, id) => (await leads()).addLeadNote(id, "nota ajena"), foreignIds: foreignOf("leads"), expectDenied: expectNoEncontrado },
  [`${LEA}#updateLead`]: {
    kind: "by-id",
    run: async (h, id) => (await leads()).updateLead(id, { display_name: "Pisado", ...spoofB(h) } as never),
    foreignIds: foreignOf("leads"),
    expectDenied: expectNoEncontrado,
  },
  [`${LEA}#deleteLead`]: { kind: "by-id", run: async (_h, id) => (await leads()).deleteLead(id), foreignIds: foreignOf("leads"), expectDenied: expectNoEncontrado },

  // ── Turnos ──
  [`${TUR}#listAppointments`]: {
    kind: "no-id",
    run: run("la", async () => (await turnos()).listAppointments()),
    assertScopedToA: (h) => expectOnlyA(h, "listAppointments", "appointments", last.la),
  },
  [`${TUR}#searchContacts`]: {
    kind: "no-id",
    run: run("sc", async () => (await turnos()).searchContacts("Contacto")),
    assertScopedToA: (h) => expectOnlyA(h, "searchContacts", "contacts", last.sc),
  },
  [`${TUR}#getAppointment`]: { kind: "by-id", run: async (_h, id) => (await turnos()).getAppointment(id), foreignIds: foreignOf("appointments"), expectDenied: expectNull },
  [`${TUR}#setAppointmentStatus`]: { kind: "by-id", run: async (_h, id) => (await turnos()).setAppointmentStatus(id, "ausente"), foreignIds: foreignOf("appointments"), expectDenied: expectNoEncontrado },
  [`${TUR}#updateAppointmentDetails`]: {
    kind: "by-id",
    run: async (h, id) => (await turnos()).updateAppointmentDetails(id, { notes: "pisado", ...spoofB(h) } as never),
    foreignIds: foreignOf("appointments"),
    expectDenied: expectNoEncontrado,
  },
  [`${TUR}#deleteAppointment`]: { kind: "by-id", run: async (_h, id) => (await turnos()).deleteAppointment(id), foreignIds: foreignOf("appointments"), expectDenied: expectNoEncontrado },
  [`${TUR}#rescheduleAppointment`]: { kind: "by-id", run: async (_h, id) => (await turnos()).rescheduleAppointment(id, nextMondayNoonUtc()), foreignIds: foreignOf("appointments"), expectDenied: expectNoEncontrado },
  [`${TUR}#getRescheduleSlots`]: { kind: "by-id", run: async (_h, id) => (await turnos()).getRescheduleSlots(id, nextMondayNoonUtc().slice(0, 10)), foreignIds: foreignOf("appointments"), expectDenied: expectNoEncontrado },
  [`${TUR}#getDoctorAgenda`]: {
    kind: "by-id",
    run: async (_h, id) => (await turnos()).getDoctorAgenda(id, { from: nextMondayNoonUtc().slice(0, 10), to: nextMondayNoonUtc().slice(0, 10) }),
    foreignIds: foreignOf("doctors"),
    expectDenied: expectJson({ slots: [], appointments: [] }),
  },
  [`${TUR}#getFreeSlots`]: {
    kind: "by-id",
    run: async (_h, id) => (await turnos()).getFreeSlots(id, nextMondayNoonUtc().slice(0, 10)),
    foreignIds: foreignOf("doctors"),
    expectDenied: expectJson({ ok: true, slots: [] }),
  },
  [`${TUR}#getContactNames`]: { kind: "by-id", run: async (_h, id) => (await turnos()).getContactNames([id]), foreignIds: foreignOf("contacts"), expectDenied: expectJson({}) },
  [`${TUR}#getLinkCodes`]: { kind: "by-id", run: async (_h, id) => (await turnos()).getLinkCodes([id]), foreignIds: foreignOf("contacts"), expectDenied: expectJson({}) },
  [`${TUR}#bookAppointment`]: {
    kind: "by-id",
    // el id ajeno como médico, y como contacto, lead y socio de un turno con el médico de A
    run: async (h, id) => {
      const m = await turnos();
      const base = { doctorId: h.seeded.rowIds.A.doctors, startsAt: nextMondayNoonUtc(), durationMin: 20, contact: { contactId: h.seeded.rowIds.A.contacts } };
      return [
        await m.bookAppointment({ ...base, doctorId: id }),
        await m.bookAppointment({ ...base, contact: { contactId: id } }),
        await m.bookAppointment({ ...base, leadId: id }),
        await m.bookAppointment({ ...base, memberId: id }),
      ];
    },
    foreignIds: foreignOfMany("doctors", "contacts", "leads", "members"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { ok?: boolean; error?: string }[]) : null;
      const good = (r: { ok?: boolean; error?: string } | undefined, code: string) => r?.ok === false && r.error === code;
      if (!v || !good(v[0], "medico_no_encontrado") || !good(v[1], "no_encontrado") || !good(v[2], "no_encontrado") || !good(v[3], "no_encontrado")) {
        fail("bookAppointment: cada referencia ajena debe rechazarse (medico_no_encontrado / no_encontrado)", o);
      }
    },
  },

  // ── Insumos ──
  [`${INS}#listSupplies`]: {
    kind: "no-id",
    run: run("lsu", async () => (await insumos()).listSupplies()),
    assertScopedToA: (h) => expectOnlyA(h, "listSupplies", "supplies", last.lsu),
  },
  [`${INS}#listSuppliers`]: {
    kind: "no-id",
    run: run("lsp", async () => (await insumos()).listSuppliers()),
    assertScopedToA: (h) => expectOnlyA(h, "listSuppliers", "suppliers", last.lsp),
  },
  [`${INS}#listPurchases`]: {
    kind: "no-id",
    run: run("lpu", async () => (await insumos()).listPurchases()),
    assertScopedToA: (h) => expectOnlyA(h, "listPurchases", "purchases", last.lpu),
  },
  [`${INS}#createSupply`]: {
    kind: "no-id",
    run: run("csu", async () => {
      const name = `Insumo IDOR ${uniq()}`;
      last.csuName = name;
      return (await insumos()).createSupply({ name, unit: "kg", stock_min: "1", ...({ tenant_id: "ignorado" } as object) });
    }),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.csu) !== JSON.stringify({ ok: true })) fail("createSupply", last.csu);
      await onlyInA(h, "supplies", "name", String(last.csuName), "createSupply");
    },
  },
  [`${INS}#createSupplier`]: {
    kind: "no-id",
    run: run("csp", async () => {
      const name = `Proveedor IDOR ${uniq()}`;
      last.cspName = name;
      return (await insumos()).createSupplier({ name });
    }),
    assertScopedToA: async (h) => {
      if (!(last.csp as { ok: boolean }).ok) fail("createSupplier", last.csp);
      await onlyInA(h, "suppliers", "name", String(last.cspName), "createSupplier");
    },
  },
  [`${INS}#updateSupplyMin`]: { kind: "by-id", run: async (_h, id) => (await insumos()).updateSupplyMin(id, "99"), foreignIds: foreignOf("supplies"), expectDenied: expectJson({ ok: false, error: "Insumo inexistente." }) },
  [`${INS}#setSupplyActive`]: { kind: "by-id", run: async (_h, id) => (await insumos()).setSupplyActive(id, false), foreignIds: foreignOf("supplies"), expectDenied: expectJson({ ok: false, error: "Insumo inexistente." }) },
  [`${INS}#adjustStock`]: {
    kind: "by-id",
    run: async (_h, id) => (await insumos()).adjustStock({ supply_id: id, reason: "ajuste", direction: "sumar", quantity: "1", note: "ajeno", occurred_on: "2030-01-01" }),
    foreignIds: foreignOf("supplies"),
    expectDenied: expectJson({ ok: false, error: "Insumo inexistente." }),
  },
  [`${INS}#getReceiptUrl`]: { kind: "by-id", run: async (_h, id) => (await insumos()).getReceiptUrl(id), foreignIds: foreignOf("purchases"), expectDenied: expectJson({ ok: false, error: "Compra no encontrada." }) },
  [`${INS}#createPurchase`]: {
    kind: "no-id",
    run: run("cpu", async (h) => {
      const m = await insumos();
      const a = h.seeded.rowIds;
      const notes = `Compra IDOR ${uniq()}`;
      last.cpuNotes = notes;
      const form = (over: { supplier?: string; account?: string; supply?: string; receipt?: boolean }) => {
        const f = new FormData();
        f.set("supplier_id", over.supplier ?? a.A.suppliers);
        f.set("account_id", over.account ?? a.A.finance_accounts);
        f.set("purchased_on", "2030-02-10");
        f.set("notes", over.receipt ? notes : `${notes} (ajena)`);
        f.set("items", JSON.stringify([{ supply_id: over.supply ?? a.A.supplies, quantity: "1", unit_price: "10" }]));
        if (over.receipt) f.set("receipt", new File([new TextEncoder().encode("%PDF-1.4 idor")], "c.pdf", { type: "application/pdf" }));
        for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v);
        return f;
      };
      return {
        foreignSupplier: await m.createPurchase(form({ supplier: a.B.suppliers })),
        foreignAccount: await m.createPurchase(form({ account: a.B.finance_accounts })),
        foreignSupply: await m.createPurchase(form({ supply: a.B.supplies })),
        own: await m.createPurchase(form({ receipt: true })),
      };
    }),
    assertScopedToA: async (h) => {
      const r = last.cpu as Record<string, { ok: boolean; error?: string }>;
      for (const k of ["foreignSupplier", "foreignAccount", "foreignSupply"]) if (r[k].ok) fail(`createPurchase: aceptó ${k}`, r[k]);
      if (!r.own.ok) fail("createPurchase: control positivo con datos de A", r.own);
      const rows = await rowsOf(h, "select tenant_id, receipt_path, notes from public.purchases where notes like $1", [`${last.cpuNotes}%`]);
      if (rows.length === 0) fail("createPurchase: no quedó la compra de A");
      for (const x of rows) {
        if (x.tenant_id !== h.tenantId) fail("createPurchase: compra fuera de A", x);
        if (String(x.notes).endsWith("(ajena)")) fail("createPurchase: se guardó una compra con referencias ajenas", x);
        if (!String(x.receipt_path).startsWith(`${h.tenantId}/`)) fail("createPurchase: el comprobante no está en la carpeta de A", x);
        const o = await rowsOf(h, "select name from storage.objects where bucket_id = 'finance-receipts' and name = $1", [x.receipt_path]);
        if (o.length !== 1) fail("createPurchase: falta el objeto en la carpeta de A", x);
      }
    },
  },

  // ── Ticket del Dispensario (route handler) ──
  // Con la sesión de A y el id de una dispensa de B/C: 404 y cuerpo "Not found" (sin nombre, DNI ni datos legales de
  // ninguna ONG). Control positivo: la dispensa de A se entrega como PDF.
  [TICKET]: {
    kind: "by-id",
    run: async (h, id) => {
      const { GET } = await import("@/app/admin/dispensario/[id]/ticket/route");
      const call = async (rid: string) => {
        const res = unwrap(await h.callRoute(GET as never, { path: `/admin/dispensario/${rid}/ticket`, params: { id: rid } })) as Response;
        return { status: res.status, type: res.headers.get("content-type"), text: res.status === 200 ? "" : await res.text() };
      };
      return { foreign: await call(id), own: await call(h.seeded.rowIds.A.dispensations) };
    },
    foreignIds: foreignOf("dispensations"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { foreign: { status: number; text: string }; own: { status: number; type: string | null } }) : null;
      if (!v || v.foreign.status !== 404 || v.foreign.text !== "Not found") return fail("ticket: una dispensa ajena debe dar 404 sin cuerpo", o);
      if (v.own.status !== 200 || v.own.type !== "application/pdf") return fail("ticket: control positivo: la dispensa de A se entrega como PDF", v.own);
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Bandeja, bot y webhook de Meta (Task 16) y crons (Task 17) ─────────────────────────────────────────────────
const ADM = "src/app/admin/actions.ts";
const CONV = "src/app/admin/conversation-actions.ts";
const WEBHOOK = "src/app/api/webhooks/meta/route.ts";
const WEBHOOK_KEYED = "src/app/api/webhooks/meta/[webhookKey]/route.ts";
const CRON = "src/app/api/cron";
const inbox = () => import("@/app/admin/actions");
const convActions = () => import("@/app/admin/conversation-actions");
const foreignConvs = (s: Seeded) => [s.rowIds.B.conversations, s.rowIds.C.conversations, RANDOM_ID];

const expectCloseFailed = expectJson({ ok: false, error: "No se pudo cerrar el chat." });
const expectDeleteFailed = expectJson({ ok: false, error: "No se pudo eliminar el chat." });

/** Corre `fn` con CRON_SECRET puesto y lo restaura. */
async function withCronSecret<T>(secret: string | undefined, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.CRON_SECRET;
  if (secret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = secret;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  }
}
const statusOf = (o: Outcome): number => {
  if (o.kind !== "value" || !(o.value instanceof Response)) return fail("se esperaba una Response", o);
  return o.value.status;
};

/** Un cron: sin cabecera, con un secret equivocado o sin CRON_SECRET configurado → 401 y nada cambia en ninguna ONG. */
async function assertCron401(h: Harness, handler: (req: Request) => unknown, path: string): Promise<void> {
  const before = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
  const call = (headers: Record<string, string>) => h.callRoute(handler as never, { method: "GET", path, headers });
  await withCronSecret("idor-cron-secret", async () => {
    if (statusOf(await call({})) !== 401) fail(`${path}: sin Authorization debe dar 401`);
    if (statusOf(await call({ authorization: "Bearer otro-secreto" })) !== 401) fail(`${path}: secret equivocado debe dar 401`);
    if (statusOf(await call({ authorization: "Bearer " })) !== 401) fail(`${path}: Bearer vacío debe dar 401`);
  });
  // sin CRON_SECRET en el entorno: falla cerrado aunque la cabecera diga cualquier cosa
  await withCronSecret(undefined, async () => {
    if (statusOf(await call({ authorization: "Bearer undefined" })) !== 401) fail(`${path}: sin CRON_SECRET debe dar 401`);
    if (statusOf(await call({ authorization: "Bearer " })) !== 401) fail(`${path}: sin CRON_SECRET y Bearer vacío debe dar 401`);
  });
  const after = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
  if (JSON.stringify(before) !== JSON.stringify(after)) fail(`${path}: un request sin secret válido cambió datos`);
}

/** App Secret conocido de la integración de Meta que se siembra en estos casos. */
const IDOR_APP_SECRET = "idor-app-secret-conocido";
const IDOR_OWN_PHONE = "idor-phone-propio";
const sign = (raw: string, secret: string = IDOR_APP_SECRET) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;

/**
 * Siembra una integración de Meta (por saveIntegration, con KEK de prueba) para `tenantId`, corre `fn` y la borra.
 * `igUserId` undefined = sin Instagram configurado.
 */
async function withMetaIntegration<T>(
  h: Harness,
  tenantId: string,
  ids: Record<string, string>,
  fn: (webhookKey: string) => Promise<T>,
): Promise<T> {
  const saved = { k1: process.env.INTEGRATIONS_KEK_1, cur: process.env.INTEGRATIONS_KEK_CURRENT };
  process.env.INTEGRATIONS_KEK_1 = Buffer.alloc(32, 7).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT = "1";
  const svc = await import("@/lib/integrations/service");
  try {
    await h.db.query("delete from public.tenant_integrations where tenant_id = $1 and provider = 'meta'", [tenantId]);
    svc.invalidateIntegrationCache();
    const row = await svc.saveIntegration(tenantId, "meta", {
      publicIdentifiers: ids,
      secrets: { appSecret: IDOR_APP_SECRET, verifyToken: "idor-verify-token", graphToken: "idor-graph-token" },
    });
    return await fn(row.webhookKey);
  } finally {
    await h.db.query("delete from public.tenant_integrations where tenant_id = $1 and provider = 'meta'", [tenantId]);
    svc.invalidateIntegrationCache();
    for (const [k, v] of [["INTEGRATIONS_KEK_1", saved.k1], ["INTEGRATIONS_KEK_CURRENT", saved.cur]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** Payload de WhatsApp con el phone_number_id dado y un mensaje de un teléfono/id únicos. */
function waPayload(h: Harness, phoneNumberId: string) {
  const msgId = `wamid.idor-${uniq()}`;
  const phone = "5491100000999";
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    // tenant_id/slug de B en el payload: se ignoran
    ...spoofB(h),
    entry: [{ ...spoofB(h), changes: [{ field: "messages", value: {
      metadata: { phone_number_id: phoneNumberId },
      contacts: [{ wa_id: phone, profile: { name: "Intruso" } }],
      messages: [{ from: phone, id: msgId, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "hola" } }],
    } }] }],
  });
  return { raw, msgId, phone };
}

Object.assign(IDOR_CASES, {
  // ── Bandeja ──
  [`${ADM}#getConversationMessages`]: {
    kind: "by-id",
    run: async (_h, id) => (await inbox()).getConversationMessages(id),
    foreignIds: foreignConvs,
    expectDenied: expectJson([]),
  },
  [`${ADM}#markConversationRead`]: {
    kind: "by-id",
    run: async (_h, id) => (await inbox()).markConversationRead(id),
    foreignIds: foreignConvs,
    expectDenied: expectVoid,
  },
  [`${ADM}#sendReply`]: {
    kind: "by-id",
    // nada sale a Meta: la conversación ajena no se encuentra antes de cualquier envío
    run: async (_h, id) => (await inbox()).sendReply(id, "mensaje ajeno"),
    foreignIds: foreignConvs,
    expectDenied: expectNoEncontrado,
  },
  [`${ADM}#assignConversation`]: {
    kind: "by-id",
    // el id ajeno como conversación (a un usuario de A) y como usuario destino de una conversación de A
    run: async (h, id) => {
      const m = await inbox();
      return [await m.assignConversation(id, h.userId), await m.assignConversation(h.seeded.rowIds.A.conversations, id)];
    },
    foreignIds: (s, h) => [...foreignConvs(s), ...foreignUserIds(s, h)],
    expectDenied: (o) => {
      if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify([undefined, undefined])) fail("assignConversation: se esperaba void sin efecto", o);
    },
  },
  [`${CONV}#closeConversation`]: {
    kind: "by-id",
    run: async (_h, id) => (await convActions()).closeConversation(id),
    foreignIds: foreignConvs,
    expectDenied: expectCloseFailed,
  },
  [`${CONV}#deleteConversation`]: {
    kind: "by-id",
    run: async (_h, id) => (await convActions()).deleteConversation(id),
    foreignIds: foreignConvs,
    expectDenied: expectDeleteFailed,
  },
  [`${CONV}#getDeleteChatInfo`]: {
    kind: "by-id",
    // el borrador de B tiene un link vigente (seedPublicFixtures): la respuesta no debe revelarlo
    run: async (_h, id) => (await convActions()).getDeleteChatInfo(id),
    foreignIds: foreignConvs,
    expectDenied: expectJson({ ok: true, pendingSigningLink: false }),
  },

  // ── Webhook de Meta: sin Host ni sesión; la ONG sale de la integración (clave de la URL o cuña legada) ──
  [`${WEBHOOK}#GET`]: {
    kind: "public",
    reason: "verificación del webhook de Meta (cuña legada): compara hub.verify_token con el de la integración de la ONG legada (leído de la base) y devuelve el challenge; no lee ni escribe datos de ninguna ONG",
  },
  [`${WEBHOOK}#POST`]: {
    kind: "fixed-tenant",
    reason: "cuña legada del webhook de Meta, sin Host ni sesión: verifica X-Hub-Signature-256 con el App Secret de la integración de LEGACY_INTEGRATION_TENANT_ID leído de la base; una cuenta desconocida se descarta",
    assert: async (h) => {
      const { POST } = await import("@/app/api/webhooks/meta/route");
      const { raw, msgId, phone } = waPayload(h, "idor-phone-desconocido");
      const send = (signature?: string) => h.callRoute(POST as never, { method: "POST", path: "/api/webhooks/meta", body: raw, headers: signature ? { "x-hub-signature-256": signature } : {} });
      await withMetaIntegration(h, LEGACY_INTEGRATION_TENANT_ID, { phone_number_id: IDOR_OWN_PHONE }, async () => {
        const before = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
        // firma ausente o inválida → exactamente 401
        for (const out of [await send(), await send(`sha256=${"0".repeat(64)}`), await send(sign(raw, "otro-secreto"))]) {
          if (statusOf(out) !== 401) fail("webhook legado: sin firma válida debe dar exactamente 401", out);
        }
        // firmado con el secreto correcto pero de una cuenta (phone_number_id) que no es la de la ONG → 200 y se descarta
        const dropped = await send(sign(raw));
        if (statusOf(dropped) !== 200) fail("webhook legado: firma válida con phone_number_id ajeno debe dar 200", dropped);
        // ninguna ONG recibió el contacto ni el mensaje
        await noRows(h, "select tenant_id from public.conversations where external_id = $1", [phone], "webhook: se creó una conversación para una cuenta desconocida");
        await noRows(h, "select tenant_id from public.messages where external_id = $1", [msgId], "webhook: se guardó un mensaje de una cuenta desconocida");
        const after = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
        if (JSON.stringify(before) !== JSON.stringify(after)) fail("webhook: un request sin efecto cambió datos de alguna ONG");
      });
    },
  },
  [`${WEBHOOK_KEYED}#GET`]: {
    kind: "public",
    reason: "verificación del webhook de Meta por ONG: la clave de la URL elige la integración y se compara hub.verify_token con su verify token (hash y timingSafeEqual); clave inexistente o ONG no activa dan 404 idéntico; no lee ni escribe datos de ninguna ONG",
  },
  [`${WEBHOOK_KEYED}#POST`]: {
    kind: "fixed-tenant",
    reason: "webhook de Meta por ONG, sin Host ni sesión: la clave de la URL elige la integración y verifica X-Hub-Signature-256 con el App Secret de ESA ONG antes de parsear; una clave inexistente da 404 y un payload de otra cuenta se descarta",
    assert: async (h) => {
      const { POST } = await import("@/app/api/webhooks/meta/[webhookKey]/route");
      const { raw, msgId, phone } = waPayload(h, "idor-phone-desconocido");
      const send = (key: string, signature?: string) =>
        h.callRoute(POST as never, { method: "POST", path: `/api/webhooks/meta/${key}`, params: { webhookKey: key }, body: raw, headers: signature ? { "x-hub-signature-256": signature } : {} });
      // la integración sembrada es la de B: el arnés es de A, y A no puede llegar a ella ni por su sesión ni por su Host
      await withMetaIntegration(h, h.tenantIdOf("B"), { phone_number_id: IDOR_OWN_PHONE }, async (key) => {
        const before = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
        const unknown = await send("0".repeat(48), sign(raw));
        if (statusOf(unknown) !== 404) fail("webhook por clave: una clave inexistente debe dar 404", unknown);
        for (const out of [await send(key), await send(key, `sha256=${"0".repeat(64)}`), await send(key, sign(raw, "secreto-de-otra-ong"))]) {
          if (statusOf(out) !== 401) fail("webhook por clave: sin firma válida debe dar exactamente 401", out);
        }
        // firma válida de la ONG dueña de la clave, pero de una cuenta ajena: 200 y se descarta
        const dropped = await send(key, sign(raw));
        if (statusOf(dropped) !== 200) fail("webhook por clave: firma válida con phone_number_id ajeno debe dar 200", dropped);
        await noRows(h, "select tenant_id from public.conversations where external_id = $1", [phone], "webhook por clave: se creó una conversación para una cuenta desconocida");
        await noRows(h, "select tenant_id from public.messages where external_id = $1", [msgId], "webhook por clave: se guardó un mensaje de una cuenta desconocida");
        const after = [await h.fingerprint("A"), await h.foreignFingerprint()] as const;
        if (JSON.stringify(before) !== JSON.stringify(after)) fail("webhook por clave: un request sin efecto cambió datos de alguna ONG");
      });
    },
  },

  // ── Crons: sin Host ni sesión; CRON_SECRET obligatorio y falla cerrado ──
  [`${CRON}/inactividad/route.ts#GET`]: {
    kind: "fixed-tenant",
    reason: "cron sin Host ni sesión: recorre las ONG activas con Meta conectada y procesa cada una aislada por getTenantDb(id) y sus credenciales; sin CRON_SECRET válido responde 401 sin tocar la base; la respuesta lleva solo conteos",
    assert: async (h) => {
      const { GET } = await import("@/app/api/cron/inactividad/route");
      await assertCron401(h, GET, "/api/cron/inactividad");
      // con el secret válido recorre las ONG con Meta conectada (ninguna en el arnés): las ONG y `_platform` quedan intactas (el arnés lo verifica)
      const out = await withCronSecret("idor-cron-secret", () => h.callRoute(GET as never, { method: "GET", path: "/api/cron/inactividad", headers: { authorization: "Bearer idor-cron-secret" } }));
      if (statusOf(out) !== 200) fail("inactividad: con el secret válido debe responder 200", out);
      const body = JSON.stringify(await (out as { value: Response }).value.json());
      if (!/^\{"nudged":\d+,"closed":\d+,"failed":\d+,"skipped":\d+\}$/.test(body)) fail("inactividad: la respuesta solo lleva contadores", body);
      if ((await rowsOf(h, "select id from public.conversations where tenant_id = $1 and bot_nudged_at is not null", [h.tenantId])).length) fail("inactividad: tocó conversaciones de A");
    },
  },
  [`${CRON}/instagram-sync/route.ts#GET`]: {
    kind: "fixed-tenant",
    reason: "cron sin Host ni sesión: sondea Instagram de las ONG activas con Meta conectada, cada una aislada y con sus propias credenciales, y escribe solo en cada ONG; sin CRON_SECRET válido responde 401; la respuesta lleva solo conteos",
    assert: async (h) => {
      const { GET } = await import("@/app/api/cron/instagram-sync/route");
      await assertCron401(h, GET, "/api/cron/instagram-sync");
      // sin red: una ONG con Meta conectada y el identificador de Instagram vacío se salta (no sondea) y la respuesta es exacta
      await withMetaIntegration(h, LEGACY_INTEGRATION_TENANT_ID, { phone_number_id: IDOR_OWN_PHONE, ig_user_id: "" }, async () => {
        const out = await withCronSecret("idor-cron-secret", () => h.callRoute(GET as never, { method: "GET", path: "/api/cron/instagram-sync", headers: { authorization: "Bearer idor-cron-secret" } }));
        if (statusOf(out) !== 200) fail("instagram-sync: con el secret válido debe responder exactamente 200", out);
        const body = JSON.stringify(await (out as { value: Response }).value.json());
        if (body !== '{"polled":0,"failed":0,"skipped":1}') fail("instagram-sync: una ONG sin igUserId se salta y no se sondea nadie", body);
      });
    },
  },
  [`${CRON}/limpiar-borradores/route.ts#GET`]: {
    kind: "fixed-tenant",
    reason: "cron sin Host ni sesión: lista las ONG activas desde el cliente de plataforma y limpia cada una con getTenantDb(id) (una que falla no frena a las demás); sin CRON_SECRET válido responde 401 sin tocar la base",
    assert: async (h) => {
      const { GET } = await import("@/app/api/cron/limpiar-borradores/route");
      await assertCron401(h, GET, "/api/cron/limpiar-borradores");
    },
  },
  [`${CRON}/purga/route.ts#GET`]: {
    kind: "fixed-tenant",
    reason: "cron sin Host ni sesión: lista las ONG canceladas con el plazo vencido desde el cliente de plataforma y purga cada una aislada por su tenantId (una que falla no frena a las demás); sin CRON_SECRET válido responde 401 sin tocar la base; la respuesta lleva solo conteos",
    assert: async (h) => {
      const { GET } = await import("@/app/api/cron/purga/route");
      await assertCron401(h, GET, "/api/cron/purga");
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Dominios (Task 22): tenant_domains es tabla de plataforma; el servicio filtra por la ONG de la sesión ──────
const DOM = "src/app/admin/ajustes/dominios/actions.ts";
const doms = () => import("@/app/admin/ajustes/dominios/actions");
const foreignDomainIds = () => [...DOMAIN_IDS];
Object.assign(IDOR_CASES, {
  [`${DOM}#checkDomainAction`]: { kind: "by-id", run: async (_h, id) => (await doms()).checkDomainAction(id), foreignIds: foreignDomainIds, expectDenied: expectNoEncontrado },
  [`${DOM}#setPrimaryDomainAction`]: { kind: "by-id", run: async (_h, id) => (await doms()).setPrimaryDomainAction(id), foreignIds: foreignDomainIds, expectDenied: expectNoEncontrado },
  [`${DOM}#removeDomainAction`]: { kind: "by-id", run: async (_h, id) => (await doms()).removeDomainAction(id), foreignIds: foreignDomainIds, expectDenied: expectNoEncontrado },
  [`${DOM}#addDomainAction`]: {
    kind: "no-id",
    // tenant_id/slug de B en el form: se ignoran; el dominio queda en A. Un hostname ya cargado por B se rechaza sin pistas.
    run: async (h) => {
      const f = new FormData();
      f.set("hostname", `idor-alta-${uniq()}.example.org`);
      for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v as string);
      const ok = await (await doms()).addDomainAction(f);
      const dup = new FormData();
      dup.set("hostname", "idor-dominio-b.example.org");
      return [ok, await (await doms()).addDomainAction(dup)];
    },
    assertScopedToA: async (h) => {
      const mine = await rowsOf(h, "select tenant_id from public.tenant_domains where hostname like 'idor-alta-%.example.org'", []);
      if (mine.length === 0 || mine.some((r) => r.tenant_id !== h.tenantId)) fail("addDomainAction: el dominio nuevo no quedó solo en la ONG de la sesión");
      const dup = await rowsOf(h, "select tenant_id from public.tenant_domains where hostname = 'idor-dominio-b.example.org'", []);
      if (dup.length !== 1 || dup[0].tenant_id !== h.tenantIdOf("B")) fail("addDomainAction: el dominio de B cambió de dueño");
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Integraciones (Task 10 de la F5): Ajustes → Integraciones, solo Presidente (permiso `integraciones`) ─────────
// tenant_integrations es tabla de plataforma: el tenantId sale de la sesión; el de B dentro del input se descarta y
// la huella de B/C/`_platform` no cambia. Un phone_number_id ya registrado por B se rechaza sin nombrar a la ONG.
// El rol sin permiso está en ROLE_DENIAL_CASES; la ONG suspendida, en app-idor.db.test.ts.
const INTEG = "src/app/admin/ajustes/integraciones/actions.ts";
const integ = () => import("@/app/admin/ajustes/integraciones/actions");
const useTestKek = () => {
  process.env.INTEGRATIONS_KEK_1 ??= Buffer.alloc(32, 7).toString("base64");
  process.env.INTEGRATIONS_KEK_CURRENT ??= "1";
};
const metaRow = async (h: Harness, k: "A" | "B" | "C") =>
  (await rowsOf(h, "select status, webhook_key, public_identifiers, secrets_encrypted is not null as has_secrets from public.tenant_integrations where tenant_id = $1 and provider = 'meta'", [h.tenantIdOf(k)]))[0];
const META_OK = { appSecret: "idor-app-secret-0001", verifyToken: "idor-verify-token", graphToken: "idor-graph-token-0001", phoneNumberId: "7700000000001" };
Object.assign(IDOR_CASES, {
  [`${INTEG}#saveMetaIntegration`]: {
    kind: "no-id",
    run: run("smi", async (h) => {
      useTestKek();
      const m = await integ();
      return {
        own: await m.saveMetaIntegration({ ...META_OK, ...spoofB(h) } as never),
        bad: await m.saveMetaIntegration({ appSecret: "con espacios no vale" }),
      };
    }),
    assertScopedToA: async (h) => {
      const r = last.smi as { own: unknown; bad: { ok: boolean } };
      if (JSON.stringify(r.own) !== JSON.stringify({ ok: true })) fail("saveMetaIntegration: control positivo", r.own);
      if (r.bad.ok) fail("saveMetaIntegration: un secreto con espacios no debe aceptarse", r.bad);
      const a = await metaRow(h, "A");
      if (a?.status !== "connected" || (a.public_identifiers as Record<string, string>).phone_number_id !== META_OK.phoneNumberId) fail("saveMetaIntegration: A no quedó con lo guardado", a);
      if (await metaRow(h, "B")) fail("saveMetaIntegration: apareció una integración de B");
    },
  },
  [`${INTEG}#disconnectMeta`]: {
    kind: "no-id",
    run: run("dm", async () => {
      useTestKek();
      const m = await integ();
      await m.saveMetaIntegration(META_OK);
      return m.disconnectMeta();
    }),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.dm) !== JSON.stringify({ ok: true })) fail("disconnectMeta: control positivo", last.dm);
      const a = await metaRow(h, "A");
      if (a?.status !== "disconnected" || a.has_secrets) fail("disconnectMeta: A conserva credenciales", a);
    },
  },
  [`${INTEG}#rotateMetaWebhookKey`]: {
    kind: "no-id",
    run: run("rwk", async (h) => {
      useTestKek();
      const m = await integ();
      await m.saveMetaIntegration(META_OK);
      const before = (await metaRow(h, "A"))?.webhook_key;
      return { before, res: await m.rotateMetaWebhookKey() };
    }),
    assertScopedToA: async (h) => {
      const r = last.rwk as { before: unknown; res: unknown };
      if (JSON.stringify(r.res) !== JSON.stringify({ ok: true })) fail("rotateMetaWebhookKey: control positivo", r.res);
      const a = await metaRow(h, "A");
      if (!a || a.webhook_key === r.before) fail("rotateMetaWebhookKey: la clave de A no cambió", a);
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Contraseña por enlace (Task 23): el enlace solo sirve en el host de su ONG o en el de plataforma ──────────────
// Los tokens sembrados de B, C y `_platform` entran en la huella (password_resets): ninguno se puede gastar desde A,
// ni uno de una ONG desde la plataforma. Las actions de /plataforma/* responden 404 fuera del host de plataforma.
const INV = "src/app/invitacion/[token]/actions.ts";
const PINV = "src/app/plataforma/invitacion/[token]/actions.ts";
const PREC = "src/app/plataforma/recuperar/actions.ts";
const pwForm = () => {
  const f = new FormData();
  f.set("password", "Idor-Clave-Nueva-2030!");
  f.set("confirm", "Idor-Clave-Nueva-2030!");
  return f;
};
const INVALID_LINK = { error: "El enlace no es válido o ya se usó. Pedí uno nuevo.", expired: true };
const isNotFound = (o: unknown) => (o as Outcome).kind === "not-found";
Object.assign(IDOR_CASES, {
  [`${INV}#setPassword`]: {
    kind: "no-id",
    // host de A: el enlace de B, de C o del superadmin no sirve (y no se gasta: lo verifica la huella)
    run: run("inv", async (h) => {
      const { setPassword } = await import("@/app/invitacion/[token]/actions");
      const out: Outcome[] = [];
      for (const t of [RESET_TOKEN_B, RESET_TOKEN_C, RESET_TOKEN_PLATFORM]) out.push(await h.invoke(() => setPassword(t, undefined, pwForm())));
      return out;
    }),
    assertScopedToA: async () => {
      for (const o of last.inv as Outcome[]) {
        if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify(INVALID_LINK)) fail("setPassword: un enlace ajeno no respondió 'no válido'", o);
      }
    },
  },
  [`${PINV}#setPlatformPassword`]: {
    kind: "no-id",
    run: run("pinv", async (h) => {
      const { setPlatformPassword } = await import("@/app/plataforma/invitacion/[token]/actions");
      const call = (t: string) => h.invoke(() => setPlatformPassword(t, undefined, pwForm()));
      return {
        // host de una ONG (el del arnés, el de otra ONG o con la firma copiada): 404, ni se mira el token
        ongHost: [await call(RESET_TOKEN_PLATFORM), await h.withRequest("foreign-host", () => call(RESET_TOKEN_PLATFORM)), await h.withRequest("copied-signature", () => call(RESET_TOKEN_PLATFORM))],
        // host de plataforma: un enlace de una ONG no sirve ni se gasta
        platformHost: [await h.withRequest("platform-host", () => call(RESET_TOKEN_B)), await h.withRequest("platform-host", () => call(RESET_TOKEN_C))],
      };
    }),
    assertScopedToA: async () => {
      const r = last.pinv as { ongHost: Outcome[]; platformHost: Outcome[] };
      if (!r.ongHost.every(isNotFound)) fail("setPlatformPassword: fuera del host de plataforma debe dar 404", r.ongHost);
      for (const o of r.platformHost) {
        if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify(INVALID_LINK)) fail("setPlatformPassword: un enlace de ONG en la plataforma no respondió 'no válido'", o);
      }
    },
  },
  [`${PREC}#requestPlatformPasswordReset`]: {
    kind: "no-id",
    run: run("prec", async (h) => {
      const { requestPlatformPasswordReset } = await import("@/app/plataforma/recuperar/actions");
      const f = new FormData();
      // email de un usuario de B y datos de B en el form: en la plataforma solo se busca en `_platform`
      f.set("email", seedEmail("B", "presidente"));
      for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v as string);
      // el pedido real corre en `_platform` (suma su fila de throttle): se borra solo la de este email y la '*' de la IP
      // vuelve a como estaba antes (nunca se borran las mfa:*:* ni otras filas de `_platform`): su huella no cambia
      return withPlatformThrottleRestored(h, [seedEmail("B", "presidente")], async () => {
        const onA = await h.invoke(() => requestPlatformPasswordReset(undefined, f));
        const onPlatform = await h.withRequest("platform-host", () => h.invoke(() => requestPlatformPasswordReset(undefined, f)));
        await drainAfter();
        const throttle = await rowsOf(h, "select login_email from public.login_throttle where tenant_id = $1 and login_email = $2", [PLATFORM_TENANT_ID, seedEmail("B", "presidente")]);
        return { onA, onPlatform, throttle };
      });
    }),
    assertScopedToA: async (h) => {
      const r = last.prec as { onA: Outcome; onPlatform: Outcome; throttle: { login_email: string }[] };
      if (!isNotFound(r.onA)) fail("requestPlatformPasswordReset: en el host de una ONG debe dar 404", r.onA);
      const { RESET_SENT_MESSAGE } = await import("@/app/recuperar/messages");
      if (r.onPlatform.kind !== "value" || JSON.stringify(r.onPlatform.value) !== JSON.stringify({ message: RESET_SENT_MESSAGE })) fail("requestPlatformPasswordReset: respuesta inesperada", r.onPlatform);
      if (!r.throttle.some((t) => t.login_email === seedEmail("B", "presidente"))) fail("requestPlatformPasswordReset: el pedido no corrió en `_platform`", r.throttle);
      // ningún enlace nuevo para B (la huella de B también lo cubre)
      const fresh = await rowsOf(h, "select tenant_id from public.password_resets where tenant_id = $1 and created_at > now() - interval '5 minutes' and token_hash <> $2", [h.tenantIdOf("B"), sha(RESET_TOKEN_B)]);
      if (fresh.length) fail("requestPlatformPasswordReset: se creó un enlace para un usuario de B", fresh);
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Marca (Task 9 de la F4): Ajustes → Marca, solo Presidente (permiso `marca`) ───────────────────────────────────
// El tenantId sale de la sesión: tenant_id/slug/logos de B en el input se descartan. Un logo de otra ONG no entra
// (saveBranding solo acepta rutas propias) y la huella de B, C y `_platform` (filas y objetos de Storage) no cambia.
// El rol sin permiso está en ROLE_DENIAL_CASES; la ONG suspendida, en app-idor.db.test.ts.

const MARCA = "src/app/admin/ajustes/marca/actions.ts";
const marca = () => import("@/app/admin/ajustes/marca/actions");
const brandRow = async (h: Harness, k: "A" | "B" | "C") =>
  (await rowsOf(h, "select display_name, tagline, color_primary, logo_mark_path, og_image_path from public.tenant_branding where tenant_id = $1", [h.tenantIdOf(k)]))[0];
/** PNG real de 8x8 (uploadBrandAsset ahora lo decodifica con sharp: una cabecera sola ya no alcanza). */
const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWPQqAjAihiGlgQAaCE8AU6H7qMAAAAASUVORK5CYII=", "base64");
const logoForm = (h: Harness, type = "image/png") => {
  const b = new Uint8Array(PNG_1X1);
  const f = new FormData();
  f.set("file", new File([b], "logo.png", { type }));
  for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v as string);
  return f;
};
/** Logos que subieron los casos (los borra cleanupIdorFixtures por la API de Storage). */
const uploadedBrandPaths: string[] = [];
const pathOfUrl = (url: unknown) => decodeURIComponent(String(url).split("/landing-media/")[1] ?? "");
const BRAND_OK = { displayName: "Marca IDOR A", tagline: "Lema de A" };

Object.assign(IDOR_CASES, {
  [`${MARCA}#saveBranding`]: {
    kind: "no-id",
    run: run("sb", async (h) => {
      const m = await marca();
      const { saveBranding: saveRow } = await import("@/lib/brand/branding");
      const { derivePalette } = await import("@/lib/brand/palette");
      const palette = derivePalette("#336699");
      const bPath = `${h.tenantIdOf("B")}/brand/mark-${h.tenantIdOf("B")}.png`;
      return {
        // tenant_id, slug y un logo de B dentro del input: se descartan; la marca queda en A
        own: await m.saveBranding({ ...BRAND_OK, palette, ...spoofB(h), logos: { mark: bPath } } as never),
        // contraste malo: no se escribe, y devuelve la sugerencia
        contrast: await m.saveBranding({ ...BRAND_OK, palette: { ...palette, night: "#102030", onNight: "#112131" } }),
        // la capa de datos tampoco acepta la ruta de logo de B para A
        foreignLogo: await saveRow(h.tenantId, { logos: { mark: bPath } }),
      };
    }),
    assertScopedToA: async (h) => {
      const r = last.sb as { own: unknown; contrast: { ok: boolean; error?: string; suggestion?: unknown }; foreignLogo: unknown };
      if (JSON.stringify(r.own) !== JSON.stringify({ ok: true })) fail("saveBranding: control positivo", r.own);
      if (r.contrast.ok || r.contrast.error !== "contraste" || !r.contrast.suggestion) fail("saveBranding: el contraste malo debe rechazarse con sugerencia", r.contrast);
      if (JSON.stringify(r.foreignLogo) !== JSON.stringify({ ok: false, error: "invalido" })) fail("saveBranding: la ruta de logo de B no debe aceptarse", r.foreignLogo);
      const a = await brandRow(h, "A");
      if (a?.display_name !== BRAND_OK.displayName || a.tagline !== BRAND_OK.tagline || a.color_primary !== "#336699") fail("saveBranding: A no quedó con lo guardado", a);
      if (String(a.logo_mark_path ?? "").includes(h.tenantIdOf("B"))) fail("saveBranding: A quedó con un logo de B", a);
      const b = await brandRow(h, "B");
      if (b?.display_name === BRAND_OK.displayName) fail("saveBranding: pisó la marca de B");
    },
  },
  [`${MARCA}#uploadBrandLogo`]: {
    kind: "no-id",
    run: run("ubl", async (h) => {
      const m = await marca();
      const ok = await m.uploadBrandLogo("mark", logoForm(h));
      if (ok.ok) uploadedBrandPaths.push(pathOfUrl(ok.url));
      return { ok, badType: await m.uploadBrandLogo("mark", logoForm(h, "image/svg+xml")), badKind: await m.uploadBrandLogo("hack" as never, logoForm(h)) };
    }),
    assertScopedToA: async (h) => {
      const r = last.ubl as { ok: { ok: boolean; url?: string }; badType: { ok: boolean }; badKind: { ok: boolean } };
      if (!r.ok.ok || !r.ok.url?.includes(`/landing-media/${h.tenantId}/brand/mark-`)) fail("uploadBrandLogo: no quedó en la carpeta de A", r.ok);
      if (r.badType.ok || r.badKind.ok) fail("uploadBrandLogo: un SVG o un tipo de logo inventado no deben aceptarse", r);
      const name = pathOfUrl(r.ok.url);
      if ((await rowsOf(h, "select name from storage.objects where bucket_id = 'landing-media' and name = $1", [name])).length !== 1) fail("uploadBrandLogo: no existe el objeto subido", name);
      if ((await brandRow(h, "A"))?.logo_mark_path !== name) fail("uploadBrandLogo: la fila de A no apunta al logo subido");
    },
  },
  [`${MARCA}#removeBrandLogo`]: {
    kind: "no-id",
    run: run("rbl", async () => {
      const m = await marca();
      return { og: await m.removeBrandLogo("og"), badKind: await m.removeBrandLogo("hack" as never) };
    }),
    assertScopedToA: async (h) => {
      const r = last.rbl as { og: unknown; badKind: { ok: boolean } };
      if (JSON.stringify(r.og) !== JSON.stringify({ ok: true })) fail("removeBrandLogo: control positivo", r.og);
      if (r.badKind.ok) fail("removeBrandLogo: un tipo de logo inventado no debe aceptarse", r.badKind);
      if ((await brandRow(h, "A"))?.og_image_path !== null) fail("removeBrandLogo: A conserva el logo");
      if ((await brandRow(h, "B"))?.logo_mark_path !== `${h.tenantIdOf("B")}/brand/mark-${h.tenantIdOf("B")}.png`) fail("removeBrandLogo: tocó el logo de B");
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Cierre del inventario (Task 24 de la F3) y módulos de 0043 (Task 1 de la F4) ──────────────────────────────────
// Dispensario, finanzas, expedientes, bandeja y conversión pasaron a getTenantDb con la ONG de la sesión verificada
// (migración 0043). Solo las RPC que necesitan auth.uid() siguen con el cliente de sesión (SESSION_RPC_EXCEPTIONS).
// El caso corre con la sesión real de A: ids de B, C y `_platform` → denegado, y la huella de las tres no cambia. Con
// TENANT_DB_MODE=filter el mismo caso prueba el plan B (filtro inyectado). ROLE_DENIAL_CASES (abajo) prueba que el
// permiso de rol que antes también frenaba la RLS ahora lo frena el código.

const DISP = "src/app/admin/dispensario/actions.ts";
const EXP = "src/app/admin/expedientes/actions.ts";
const EXP_NEW = "src/app/admin/expedientes/nuevo/page.tsx#NuevoExpedientePage";
const FIN = "src/app/admin/finanzas/actions.ts";
const CONVERT = "src/app/admin/socios/convert-actions.ts";
const ASSIGN = "src/app/admin/leads/assign-actions.ts";
const DECL = "src/app/admin/leads/[id]/declaracion/route.ts#GET";
const BADGES = "src/app/api/admin/badges/route.ts#GET";
const disp = () => import("@/app/admin/dispensario/actions");
const exps = () => import("@/app/admin/expedientes/actions");
const fin = () => import("@/app/admin/finanzas/actions");
const convert = () => import("@/app/admin/socios/convert-actions");
const assign = () => import("@/app/admin/leads/assign-actions");
const DECL_TEXT = "Declaración jurada IDOR: texto firmado de la ONG";
const today = () => new Date().toISOString().slice(0, 10);
const expectAll = (expected: unknown[]) => (o: Outcome) => {
  if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify(expected)) fail(`se esperaba ${JSON.stringify(expected)}`, o);
};
const noForeign = (label: string, got: unknown, ids: string[]) => {
  const text = JSON.stringify(got);
  const leaked = ids.filter((x) => text.includes(x));
  if (leaked.length) fail(`${label}: devolvió ids de otra ONG`, leaked);
};
const foreignRowIds = (h: Harness, ...tables: string[]) => (["B", "C"] as const).flatMap((k) => tables.map((t) => h.seeded.rowIds[k][t]));

/** Deja firmada la declaración jurada de los leads sembrados de A, B y C (antes de las huellas: el PDF de B tiene datos). */
export async function seedDeclaraciones(h: Harness): Promise<void> {
  await h.db.query(
    `update public.leads set dj_firma = $1, dj_texto = $2, dj_firmada_at = now(), dj_version = 'v1', dj_hash = repeat('a', 64), dni = '30999888'
      where tenant_id = any($3::uuid[])`,
    [FIRMA, DECL_TEXT, [h.tenantIdOf("A"), h.tenantIdOf("B"), h.tenantIdOf("C")]],
  );
}

Object.assign(IDOR_CASES, {
  // ── Dispensario ──
  [`${DISP}#searchMembers`]: {
    kind: "no-id",
    run: run("dsm", async () => (await disp()).searchMembers("Socio")),
    assertScopedToA: async (h) => {
      const hits = last.dsm as { id: string }[];
      if (!hits.some((m) => m.id === h.seeded.rowIds.A.members)) fail("searchMembers: control positivo: el socio de A debería aparecer", hits);
      noForeign("searchMembers", hits, foreignRowIds(h, "members"));
    },
  },
  [`${DISP}#listStrainOptions`]: {
    kind: "no-id",
    run: run("dso", async () => (await disp()).listStrainOptions()),
    assertScopedToA: (h) => expectOnlyA(h, "listStrainOptions", "strains", last.dso),
  },
  [`${DISP}#listDispensations`]: {
    kind: "no-id",
    run: run("dld", async (h) => {
      const m = await disp();
      return { all: await m.listDispensations(), byForeignMember: await m.listDispensations({ memberId: h.seeded.rowIds.B.members }), own: await m.listDispensations({ memberId: h.seeded.rowIds.A.members }) };
    }),
    assertScopedToA: async (h) => {
      const r = last.dld as { all: unknown[]; byForeignMember: unknown[]; own: unknown[] };
      await expectOnlyA(h, "listDispensations", "dispensations", r.all);
      if (r.byForeignMember.length) fail("listDispensations: filtrar por el socio de B devolvió dispensas", r.byForeignMember);
      if (r.own.length === 0) fail("listDispensations: control positivo: el socio de A tiene una dispensa");
    },
  },
  [`${DISP}#getMemberSummary`]: {
    kind: "by-id",
    run: async (h, id) => {
      const m = await disp();
      return { foreign: await m.getMemberSummary(id), own: await m.getMemberSummary(h.seeded.rowIds.A.members) };
    },
    foreignIds: foreignOf("members"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { foreign: unknown; own: { count: number } }) : null;
      if (!v || JSON.stringify(v.foreign) !== JSON.stringify({ month: {}, total: {}, count: 0, last: null })) fail("getMemberSummary: un socio ajeno debe dar el resumen vacío", o);
      if (v!.own.count < 1) fail("getMemberSummary: control positivo: el socio de A tiene una dispensa", v!.own);
    },
  },
  [`${DISP}#createDispensation`]: {
    kind: "by-id",
    // el id ajeno como socio, y como genética de un socio de A (una dispensa de A no puede colgarse de una cepa ajena)
    run: async (h, id) => {
      const m = await disp();
      return [
        await m.createDispensation({ member_id: id, strain_id: null, custom_name: "Producto IDOR", product: "Flor", quantity: 1, unit: "g", notes: null }),
        await m.createDispensation({ member_id: h.seeded.rowIds.A.members, strain_id: id, custom_name: null, product: "Flor", quantity: 1, unit: "g", notes: null }),
      ];
    },
    foreignIds: foreignOfMany("members", "strains"),
    expectDenied: expectAll([{ ok: false, error: "socio_no_encontrado" }, { ok: false, error: "genetica_no_encontrada" }]),
  },
  [`${DISP}#voidDispensation`]: {
    kind: "by-id",
    run: async (_h, id) => (await disp()).voidDispensation(id, "anulada por IDOR"),
    foreignIds: foreignOf("dispensations"),
    expectDenied: expectNoEncontrado,
  },

  // ── Expedientes ──
  [`${EXP}#listCases`]: {
    kind: "no-id",
    run: run("ecl", async () => (await exps()).listCases()),
    assertScopedToA: (h) => expectOnlyA(h, "listCases", "reprocann_cases", last.ecl),
  },
  [`${EXP}#listPendingEvents`]: {
    kind: "no-id",
    run: run("epe", async () => (await exps()).listPendingEvents()),
    assertScopedToA: async (h) => noForeign("listPendingEvents", last.epe, foreignRowIds(h, "case_events", "reprocann_cases")),
  },
  [`${EXP}#getCase`]: { kind: "by-id", run: async (_h, id) => (await exps()).getCase(id), foreignIds: foreignOf("reprocann_cases"), expectDenied: expectNull },
  [`${EXP}#advanceCaseStatus`]: {
    kind: "by-id",
    run: async (_h, id) => (await exps()).advanceCaseStatus(id, "avanzar"),
    foreignIds: foreignOf("reprocann_cases"),
    expectDenied: expectJson({ ok: false, error: "no_encontrado" }),
  },
  [`${EXP}#updateCaseDetails`]: {
    kind: "by-id",
    run: async (_h, id) => (await exps()).updateCaseDetails(id, { notes: "pisado", rejection_reason: "pisado" }),
    foreignIds: foreignOf("reprocann_cases"),
    expectDenied: expectJson({ ok: false, error: "no_encontrado" }),
  },
  [`${EXP}#createCase`]: {
    kind: "by-id",
    // el id ajeno como contacto, socio, médico y turno de un expediente nuevo de A (con un contacto fresco de A)
    run: async (h, id) => createCaseWith(h, id),
    foreignIds: foreignOfMany("contacts", "members", "doctors", "appointments"),
    expectDenied: expectCreateCaseDenied,
  },
  [`${EXP_NEW}.onSubmit`]: {
    kind: "by-id",
    run: async (h, id) => createCaseWith(h, id),
    foreignIds: foreignOfMany("contacts", "members", "doctors", "appointments"),
    expectDenied: expectCreateCaseDenied,
  },

  // ── Finanzas ──
  [`${FIN}#getCaja`]: {
    kind: "by-id",
    run: async (_h, id) => {
      const m = await fin();
      return { byAccount: await m.getCaja({ account: id }), byCategory: await m.getCaja({ category: id }), own: await m.getCaja() };
    },
    foreignIds: foreignOfMany("finance_accounts", "finance_categories"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as Record<"byAccount" | "byCategory" | "own", { movements: unknown[]; accounts: { id: string }[]; categories: { id: string }[] }>) : null;
      if (!v) return fail("getCaja", o);
      if (v.byAccount.movements.length || v.byCategory.movements.length) fail("getCaja: filtrar por una caja o categoría ajena devolvió movimientos", v);
      if (v.own.movements.length === 0 || v.own.accounts.length !== 1 || v.own.categories.length < 1) fail("getCaja: control positivo con las cajas de A", v.own);
    },
  },
  [`${FIN}#createMovement`]: {
    kind: "by-id",
    run: async (h, id) => {
      const m = await fin();
      const base = { kind: "ingreso" as const, amount: "10", occurred_on: today(), description: "IDOR" };
      return [
        await m.createMovement({ ...base, account_id: id, category_id: h.seeded.rowIds.A.finance_categories }),
        await m.createMovement({ ...base, account_id: h.seeded.rowIds.A.finance_accounts, category_id: id }),
      ];
    },
    foreignIds: foreignOfMany("finance_accounts", "finance_categories"),
    expectDenied: expectNotOk(2),
  },
  [`${FIN}#createTransfer`]: {
    kind: "by-id",
    run: async (h, id) => {
      const m = await fin();
      const own = h.seeded.rowIds.A.finance_accounts;
      return [await m.createTransfer({ from: id, to: own, amount: "5", occurred_on: today() }), await m.createTransfer({ from: own, to: id, amount: "5", occurred_on: today() })];
    },
    foreignIds: foreignOf("finance_accounts"),
    expectDenied: expectNotOk(2),
  },
  [`${FIN}#registerPayment`]: {
    kind: "by-id",
    run: async (h, id) => {
      const m = await fin();
      const base = { period: "2031-02", amount: "5", paid_on: today() };
      return [
        await m.registerPayment({ ...base, member_id: id, account_id: h.seeded.rowIds.A.finance_accounts }),
        await m.registerPayment({ ...base, member_id: h.seeded.rowIds.A.members, account_id: id }),
      ];
    },
    foreignIds: foreignOfMany("members", "finance_accounts"),
    expectDenied: expectNotOk(2),
  },
  [`${FIN}#listAccounts`]: {
    kind: "no-id",
    run: run("fla", async () => (await fin()).listAccounts()),
    assertScopedToA: (h) => expectOnlyA(h, "listAccounts", "finance_accounts", last.fla),
  },
  [`${FIN}#listCuotas`]: {
    kind: "no-id",
    run: run("flc", async () => (await fin()).listCuotas()),
    assertScopedToA: async (h) => {
      const r = last.flc as { rows: { member_id: string }[]; accounts: { id: string }[] };
      if (r.rows.length === 0 || !r.rows.some((x) => x.member_id === h.seeded.rowIds.A.members)) fail("listCuotas: control positivo: el socio activo de A", r.rows);
      noForeign("listCuotas", r, foreignRowIds(h, "members", "finance_accounts"));
    },
  },

  // ── Bandeja, conversión de leads, declaración jurada y badges ──
  "src/app/admin/inbox-data.ts#getInbox": {
    kind: "no-id",
    run: run("gib", async () => (await import("@/app/admin/inbox-data")).getInbox({ page: 1 })),
    assertScopedToA: async (h) => {
      const r = last.gib as { items: { id: string }[]; staff: { id: string }[] };
      if (!JSON.stringify(r).includes(h.seeded.rowIds.A.conversations)) fail("getInbox: control positivo: la conversación de A", r.items);
      noForeign("getInbox", r, [...foreignRowIds(h, "conversations", "leads", "contacts"), ...foreignUserIds(h.seeded, h)]);
    },
  },
  [`${ASSIGN}#assignTo`]: {
    kind: "by-id",
    run: async (h, id) => {
      const m = await assign();
      return [await m.assignTo(id, h.userId), await m.assignTo(h.seeded.rowIds.A.conversations, id)];
    },
    foreignIds: (s, h) => [...foreignConvs(s), ...foreignUserIds(s, h)],
    expectDenied: expectAll([undefined, undefined]),
  },
  [`${ASSIGN}#claimConversation`]: {
    kind: "by-id",
    run: async (_h, id) => (await assign()).claimConversation(id),
    foreignIds: foreignConvs,
    expectDenied: expectJson({ ok: false, error: "No se pudo tomar la conversación." }),
  },
  [`${CONVERT}#convertLeadToMember`]: {
    kind: "by-id",
    run: async (_h, id) => (await convert()).convertLeadToMember(id, { first_name: "Convertido", last_name: "Intruso", dni: "40111222" }),
    foreignIds: foreignOf("leads"),
    expectDenied: expectJson({ ok: false, error: "lead_inexistente" }),
  },
  [`${CONVERT}#getConvertPrefill`]: {
    kind: "by-id",
    run: async (_h, id) => (await convert()).getConvertPrefill(id),
    foreignIds: foreignOf("leads"),
    expectDenied: expectJson({ display_name: null, phone: null, email: null, contact_id: null, dni: null }),
  },
  [DECL]: {
    kind: "by-id",
    // la declaración firmada de B/C existe (seedDeclaraciones): con la sesión de A es 404 y sin rastro de su texto ni su DNI.
    run: async (h, id) => {
      const { GET } = await import("@/app/admin/leads/[id]/declaracion/route");
      const call = async (rid: string) => {
        const res = unwrap(await h.callRoute(GET as never, { path: `/admin/leads/${rid}/declaracion`, params: { id: rid } })) as Response;
        return { status: res.status, type: res.headers.get("content-type"), text: res.status === 200 ? "" : await res.text() };
      };
      return { foreign: await call(id), own: await call(h.seeded.rowIds.A.leads) };
    },
    foreignIds: foreignOf("leads"),
    expectDenied: (o) => {
      const v = o.kind === "value" ? (o.value as { foreign: { status: number; text: string }; own: { status: number; type: string | null } }) : null;
      if (!v || v.foreign.status !== 404 || v.foreign.text.includes(DECL_TEXT) || v.foreign.text.includes("30999888")) return fail("declaración: un lead ajeno debe dar 404 sin su contenido", o);
      if (v.own.status !== 200 || v.own.type !== "application/pdf") return fail("declaración: control positivo: la de A se entrega como PDF", v.own);
    },
  },
  [BADGES]: {
    kind: "no-id",
    run: run("bdg", async (h) => {
      const { GET } = await import("@/app/api/admin/badges/route");
      const res = unwrap(await h.callRoute(GET as never, { path: "/api/admin/badges" })) as Response;
      return { status: res.status, body: await res.json() };
    }),
    assertScopedToA: async (h) => {
      const r = last.bdg as { status: number; body: Record<string, number> };
      if (r.status !== 200) fail("badges: con la sesión de A debe responder 200", r);
      const n = async (sql: string) => Number((await rowsOf(h, sql, [h.tenantId]))[0].n);
      const bandeja =
        (await n("select count(*) n from public.leads where tenant_id = $1 and channel_source in ('web','asociacion') and status = 'nuevo'")) +
        (await n("select count(*) n from public.conversations where tenant_id = $1 and unread > 0"));
      const expedientes = await n("select count(*) n from public.reprocann_cases where tenant_id = $1 and status = 'nuevo'");
      if (r.body.bandeja !== bandeja || r.body.expedientes !== expedientes) fail("badges: los conteos no son los de A (B y C tienen conversaciones sin leer)", { got: r.body, bandeja, expedientes });
    },
  },

  // ── Identidad: login, recuperación y MFA. Sin sesión de ONG: el Host firmado decide la ONG ──
  "src/app/login/actions.ts#signIn": {
    kind: "no-id",
    // sin sesión previa (modo anonymous): las credenciales de B en el Host de A no entran; las de un usuario de A abren una sesión de A
    run: run("sin", async (h) =>
      withLoginUser(h, async (u) => {
        const { signIn } = await import("@/app/login/actions");
        const { requireUser } = await import("@/lib/auth/roles");
        const form = (email: string) => {
          const f = new FormData();
          f.set("email", email);
          f.set("password", SEED_PASSWORD);
          for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v as string);
          return f;
        };
        return h.withRequest("anonymous", async () => {
          const foreign = await h.invoke(() => signIn(undefined, form(seedEmail("B", "presidente"))));
          const own = await h.invoke(() => signIn(undefined, form(u.email)));
          const session = await h.invoke(() => requireUser());
          return { foreign, own, session, userId: u.id };
        });
      }),
    ),
    assertScopedToA: async (h) => {
      const r = last.sin as { foreign: Outcome; own: Outcome; session: Outcome };
      if (JSON.stringify(r.foreign) !== JSON.stringify({ kind: "value", value: { error: "Email o contraseña incorrectos." } })) fail("signIn: las credenciales de B en el Host de A no deben entrar", r.foreign);
      if (JSON.stringify(r.own) !== JSON.stringify({ kind: "value", value: { success: true } })) fail("signIn: control positivo: el usuario de A entra", r.own);
      if (r.session.kind !== "value" || (r.session.value as { tenantId: string }).tenantId !== h.tenantId) fail("signIn: la sesión creada no es de la ONG del Host", r.session);
    },
  },
  "src/app/login/actions.ts#signOut": {
    kind: "no-id",
    // cierra la sesión del usuario que la tiene (uno de A abierto por signIn) y nada más: la huella de B, C y `_platform` lo verifica
    run: run("sout", async (h) =>
      withLoginUser(h, async (u) => {
        const { signIn, signOut } = await import("@/app/login/actions");
        const f = new FormData();
        f.set("email", u.email);
        f.set("password", SEED_PASSWORD);
        const out = await h.withRequest("anonymous", async () => {
          const login = await h.invoke(() => signIn(undefined, f));
          return { login, out: await h.invoke(() => signOut()) };
        });
        return { ...out, left: await rowsOf(h, "select id from auth.sessions where user_id = $1", [u.id]) };
      }),
    ),
    assertScopedToA: async (h) => {
      const r = last.sout as { login: Outcome; out: Outcome; left: unknown[] };
      if (JSON.stringify(r.login) !== JSON.stringify({ kind: "value", value: { success: true } })) fail("signOut: control positivo: el usuario de A entró", r.login);
      if (r.out.kind !== "redirect" || r.out.location !== "/login") fail("signOut: debe redirigir a /login", r.out);
      if (r.left.length) fail("signOut: la sesión del usuario quedó abierta", r.left);
      if ((await rowsOf(h, "select id from auth.sessions where user_id = $1", [h.userId])).length === 0) fail("signOut: cerró la sesión de otro usuario de A");
    },
  },
  "src/app/recuperar/actions.ts#requestPasswordReset": {
    kind: "no-id",
    // el pedido se resuelve por el Host (A): el email de un usuario de B no recibe enlace y el de A sí
    run: run("rpr", async (h) => {
      const { requestPasswordReset } = await import("@/app/recuperar/actions");
      const call = async (email: string) => {
        const f = new FormData();
        f.set("email", email);
        for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v as string);
        return h.invoke(() => requestPasswordReset(undefined, f));
      };
      const out = { foreign: await call(seedEmail("B", "presidente")), own: await call(seedEmail("A", "administracion")) };
      await drainAfter();
      return out;
    }),
    assertScopedToA: async (h) => {
      const r = last.rpr as { foreign: Outcome; own: Outcome };
      const { RESET_SENT_MESSAGE } = await import("@/app/recuperar/messages");
      for (const o of [r.foreign, r.own]) if (o.kind !== "value" || JSON.stringify(o.value) !== JSON.stringify({ message: RESET_SENT_MESSAGE })) fail("requestPasswordReset: la respuesta debe ser siempre la misma", o);
      const fresh = await rowsOf(h, "select tenant_id from public.password_resets where auth_user_id = $1 and token_hash <> $2", [h.seeded.users["B:presidente"].id, sha(RESET_TOKEN_B)]);
      if (fresh.length) fail("requestPasswordReset: se creó un enlace para un usuario de B", fresh);
      const own = await rowsOf(h, "select tenant_id from public.password_resets where auth_user_id = $1", [h.seeded.users["A:administracion"].id]);
      if (own.length === 0 || own.some((x) => x.tenant_id !== h.tenantId)) fail("requestPasswordReset: control positivo: el enlace de A en la ONG de A", own);
    },
  },
  "src/app/plataforma/login/actions.ts#platformSignIn": {
    kind: "no-id",
    // en `_platform` solo existe el superadmin: ni el usuario de B ni el de A entran, y no queda sesión
    run: run("psi", async (h) => {
      const { platformSignIn } = await import("@/app/plataforma/login/actions");
      const emails = [seedEmail("B", "presidente"), seedEmail("A", "presidente")];
      const outs: Outcome[] = [];
      // el intento fallido corre en `_platform` (suma su fila de throttle): se borra solo la de estos emails y la '*'
      // de la IP vuelve a como estaba, para no mover su huella
      await withPlatformThrottleRestored(h, emails, () =>
        h.withRequest("anonymous", async () => {
          for (const email of emails) {
            const f = new FormData();
            f.set("email", email);
            f.set("password", SEED_PASSWORD);
            outs.push(await h.invoke(() => platformSignIn(undefined, f)));
          }
        }),
      );
      return outs;
    }),
    assertScopedToA: async () => {
      for (const o of last.psi as Outcome[]) {
        if (JSON.stringify(o) !== JSON.stringify({ kind: "value", value: { error: "Email o contraseña incorrectos." } })) fail("platformSignIn: un usuario de ONG no entra a la plataforma", o);
      }
    },
  },
  "src/app/plataforma/login/actions.ts#platformSignOut": {
    kind: "no-id",
    run: run("pso", async (h) =>
      withLoginUser(h, async (u) => {
        const { signIn } = await import("@/app/login/actions");
        const { platformSignOut } = await import("@/app/plataforma/login/actions");
        const f = new FormData();
        f.set("email", u.email);
        f.set("password", SEED_PASSWORD);
        const out = await h.withRequest("anonymous", async () => {
          const login = await h.invoke(() => signIn(undefined, f));
          return { login, out: await h.invoke(() => platformSignOut()) };
        });
        return { ...out, left: await rowsOf(h, "select id from auth.sessions where user_id = $1", [u.id]) };
      }),
    ),
    assertScopedToA: async (h) => {
      const r = last.pso as { login: Outcome; out: Outcome; left: unknown[] };
      if (JSON.stringify(r.login) !== JSON.stringify({ kind: "value", value: { success: true } })) fail("platformSignOut: control positivo: el usuario de A entró", r.login);
      if (r.out.kind !== "redirect" || r.out.location !== "/plataforma/login") fail("platformSignOut: debe redirigir a /plataforma/login", r.out);
      if (r.left.length) fail("platformSignOut: la sesión del usuario quedó abierta", r.left);
      if ((await rowsOf(h, "select id from auth.sessions where user_id = $1", [h.userId])).length === 0) fail("platformSignOut: cerró la sesión de otro usuario de A");
    },
  },
  "src/app/plataforma/mfa/actions.ts#startEnroll": {
    kind: "no-id",
    // con la sesión de una ONG (y en su Host) no hay sesión de plataforma: redirige a /plataforma/login y no enrola ningún factor
    run: run("mfs", async (h) => {
      const { startEnroll } = await import("@/app/plataforma/mfa/actions");
      return { onOng: await h.invoke(() => startEnroll()), onPlatform: await h.withRequest("platform-host", () => h.invoke(() => startEnroll())) };
    }),
    assertScopedToA: async (h) => {
      const r = last.mfs as { onOng: Outcome; onPlatform: Outcome };
      for (const o of [r.onOng, r.onPlatform]) if (o.kind !== "redirect" || o.location !== "/plataforma/login") fail("startEnroll: sin sesión de plataforma debe redirigir a /plataforma/login", o);
      const f = await rowsOf(h, "select id from auth.mfa_factors where user_id = $1", [h.userId]);
      if (f.length) fail("startEnroll: se enroló un factor para un usuario de ONG", f);
    },
  },
  "src/app/plataforma/mfa/actions.ts#verifyMfa": {
    kind: "no-id",
    run: run("mfv", async (h) => {
      const { verifyMfa } = await import("@/app/plataforma/mfa/actions");
      const f = new FormData();
      f.set("code", "123456");
      f.set("factorId", "99999999-9999-4999-8999-999999999999");
      return { onOng: await h.invoke(() => verifyMfa(undefined, f)), onPlatform: await h.withRequest("platform-host", () => h.invoke(() => verifyMfa(undefined, f))) };
    }),
    assertScopedToA: async (h) => {
      const r = last.mfv as { onOng: Outcome; onPlatform: Outcome };
      for (const o of [r.onOng, r.onPlatform]) if (o.kind !== "redirect" || o.location !== "/plataforma/login") fail("verifyMfa: sin sesión de plataforma debe redirigir a /plataforma/login", o);
      // no corrió ni el límite de códigos: no hay filas mfa:* nuevas
      const t = await rowsOf(h, "select login_email from public.login_throttle where login_email like 'mfa:%' and login_email like $1", [`%${h.userId}%`]);
      if (t.length) fail("verifyMfa: registró un intento de MFA de un usuario de ONG", t);
    },
  },
} satisfies Record<string, IdorCase>);

// ─── Panel de plataforma (Fase 6, Task 5) ─────────────────────────────────────────────────────────────────────────
// Acciones solo del host de plataforma: cada una empieza con requirePlatformCapability, que sin host de plataforma
// o sin sesión aal2 de un superadmin redirige a /plataforma/login (o /plataforma/mfa) o responde 404 antes de leer
// el input; ninguna toma el tenantId de la sesión de una ONG.
const PANEL = "src/app/plataforma/(panel)";
const panelReason = (what: string) =>
  `${what}: fuera del host de plataforma o sin sesión aal2 de superadmin con la capacidad responde redirect/404 antes de leer el input, así que B, C y _platform quedan intactos. Se ejecuta de verdad en supabase/tests/isolation/platform-roles.db.test.ts ("matriz rol × acción"): un support y un readonly reales (h.platformAdmin) reciben 404 y el estado completo de plataforma no cambia (ni una fila de auditoría); con la capacidad, anda y audita con su rol`;
Object.assign(IDOR_CASES, {
  [`${PANEL}/ong/[id]/actions.ts#changeStatusAction`]: { kind: "platform", reason: panelReason("changeStatusAction (tenants:write)") },
  [`${PANEL}/ong/[id]/actions.ts#assignPlanAction`]: { kind: "platform", reason: panelReason("assignPlanAction (tenants:write)") },
  [`${PANEL}/ong/[id]/actions.ts#setLimitsAction`]: { kind: "platform", reason: panelReason("setLimitsAction (tenants:write)") },
  [`${PANEL}/ong/[id]/actions.ts#exportTenantAction`]: { kind: "platform", reason: panelReason("exportTenantAction (tenants:write)") },
  [`${PANEL}/ong/[id]/actions.ts#resyncBansAction`]: { kind: "platform", reason: panelReason("resyncBansAction (tenants:write)") },
  [`${PANEL}/ong/nueva/actions.ts#provisionTenantAction`]: { kind: "platform", reason: panelReason("provisionTenantAction (tenants:write)") },
  [`${PANEL}/planes/actions.ts#savePlanAction`]: { kind: "platform", reason: panelReason("savePlanAction (plans:write)") },
  [`${PANEL}/alertas/actions.ts#resolveAlertAction`]: { kind: "platform", reason: panelReason("resolveAlertAction (alerts:resolve)") },
} satisfies Record<string, IdorCase>);

// ─── Soporte con acceso temporal (Fase 6, Task 6) ─────────────────────────────────────────────────────────────────
// Ajustes → Soporte (solo Presidente, permiso `soporte`): el tenantId sale de la sesión; revocar el acceso de otra ONG
// responde no_encontrado y la huella de B/C/`_platform` (incluye support_access_grants) no cambia.
const SOP = "src/app/admin/ajustes/soporte/actions.ts";
const sop = () => import("@/app/admin/ajustes/soporte/actions");
Object.assign(IDOR_CASES, {
  [`${SOP}#setSupportEnabledAction`]: {
    kind: "no-id",
    run: run("sse", async () => (await sop()).setSupportEnabledAction(true)),
    assertScopedToA: async (h) => {
      const r = await rowsOf(h, "select tenant_id, enabled from public.support_access_settings where tenant_id = any($1::uuid[])", [[h.tenantId, h.tenantIdOf("B"), h.tenantIdOf("C"), PLATFORM_TENANT_ID]]);
      if (r.length !== 1 || r[0].tenant_id !== h.tenantId || r[0].enabled !== true) fail("setSupportEnabledAction: solo A debe quedar con soporte habilitado", r);
      await h.db.query("delete from public.support_access_settings where tenant_id = $1", [h.tenantId]); // vuelve al estado de arranque
    },
  },
  [`${SOP}#revokeSupportGrantAction`]: {
    kind: "by-id",
    run: async (_h, id) => (await sop()).revokeSupportGrantAction(id),
    foreignIds: () => [...SUPPORT_GRANT_IDS],
    expectDenied: expectNoEncontrado,
  },
  // Panel de plataforma: ver el bloque de arriba (acciones solo del host de plataforma)
  [`${PANEL}/ong/[id]/soporte/actions.ts#requestSupportGrantAction`]: { kind: "platform", reason: panelReason("requestSupportGrantAction (support:invite)") },
  [`${PANEL}/ong/[id]/soporte/actions.ts#revokeSupportGrantPanelAction`]: { kind: "platform", reason: panelReason("revokeSupportGrantPanelAction (support:invite)") },
} satisfies Record<string, IdorCase>);

/**
 * Usuario descartable de A que entra por el login real: el catálogo sembrado usa el email directo en Auth, pero
 * `authenticate` busca el alias de la ONG (como los usuarios reales), así que se crea uno con alias + tenant_users + perfil.
 * Lo borra al terminar (también sus sesiones).
 */
async function withLoginUser<T>(h: Harness, fn: (u: { id: string; email: string }) => Promise<T>): Promise<T> {
  const env = localEnv();
  const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const email = `idor-login-${uniq()}@ong.test`;
  const { data, error } = await admin.auth.admin.createUser({ email: `idor-login-${uniq()}@isolation.invalid`, password: SEED_PASSWORD, email_confirm: true, app_metadata: { tenant_id: h.tenantId } });
  if (error || !data.user) throw new Error(`withLoginUser: ${error?.message}`);
  const id = data.user.id;
  try {
    await admin.auth.admin.updateUserById(id, { email: buildAlias(h.tenantId, id), email_confirm: true });
    await h.db.query("insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email) values ($1, $2, $3, $4)", [id, h.tenantId, email, buildAlias(h.tenantId, id)]);
    await h.db.query("update public.profiles set tenant_id = $2, active = true where id = $1", [id, h.tenantId]);
    return await fn({ id, email });
  } finally {
    await admin.auth.admin.deleteUser(id);
  }
}
/**
 * Corre `fn` (que pega contra el límite de intentos de `_platform` desde la IP del arnés, 0.0.0.0) y después deja
 * `login_throttle` de `_platform` como estaba, pero SOLO en las filas de esos emails y en la '*' de esa IP: vuelven a su
 * valor de antes (o se borran si no existían). Ninguna otra fila de `_platform` se toca (ni las mfa:*:*).
 */
async function withPlatformThrottleRestored<T>(h: Harness, emails: string[], fn: () => Promise<T>): Promise<T> {
  // solo estas claves (los emails del caso y la '*' de la IP del arnés); se guardan antes y se devuelven tal cual
  const keys = [...emails.map((e) => e.toLowerCase()), "*"];
  const SCOPE = "from public.login_throttle where tenant_id = $1 and ip = '0.0.0.0' and login_email = any($2::text[])";
  const before = await rowsOf(h, `select * ${SCOPE}`, [PLATFORM_TENANT_ID, keys]);
  try {
    return await fn();
  } finally {
    await h.db.query(`delete ${SCOPE}`, [PLATFORM_TENANT_ID, keys]);
    for (const r of before) {
      await h.db.query(
        "insert into public.login_throttle (tenant_id, login_email, ip, failures, window_start, last_failure_at, locked_until) values ($1, $2, $3, $4, $5, $6, $7)",
        [r.tenant_id, r.login_email, r.ip, r.failures, r.window_start, r.last_failure_at, r.locked_until],
      );
    }
  }
}

/** Crea un expediente de A con el id ajeno como contacto, socio, médico y turno, uno por vez (con un contacto fresco de A). */
async function createCaseWith(h: Harness, id: string): Promise<unknown[]> {
  const m = await exps();
  const fresh = async () => String((await rowsOf(h, "insert into public.contacts (tenant_id, display_name) values ($1, 'Contacto IDOR') returning id", [h.tenantId]))[0].id);
  const out: unknown[] = [await m.createCase({ contact: { contactId: id } })];
  for (const field of ["memberId", "doctorId", "appointmentId"] as const) out.push(await m.createCase({ contact: { contactId: await fresh() }, [field]: id }));
  return out;
}
function expectCreateCaseDenied(o: Outcome): void {
  const v = o.kind === "value" ? (o.value as { ok: boolean; caseId?: string }[]) : null;
  if (!v || v.length !== 4 || v.some((x) => x.ok || x.caseId)) fail("createCase: un contacto, socio, médico o turno ajeno no debe crear un expediente", o);
}
function expectNotOk(n: number) {
  return (o: Outcome) => {
    const v = o.kind === "value" ? (o.value as { ok: boolean }[]) : null;
    if (!v || v.length !== n || v.some((x) => x.ok)) fail("se esperaba { ok: false } en cada intento con el id ajeno", o);
  };
}

/**
 * Casos por rol (Task 1 de la F4): con getTenantDb, tenant_service no mira el rol, así que el permiso que antes también
 * frenaba la RLS de `authenticated` (0025/0029) ahora lo frena SOLO el código. Cada caso corre con la sesión de A y
 * filas de A, con un rol al que la matriz de permissions.ts se lo niega (`deniedTo`): tiene que rechazar
 * (expectAnyDenial, salvo `expectDenied` propio) y la huella de A no cambia. El médico tiene ficha (la de A) pero el
 * expediente sembrado no es suyo: para él es "no encontrado".
 */
export type RoleDenialCase = {
  id: string;
  deniedTo: (role: Role) => boolean;
  run: (h: Harness) => Promise<unknown>;
  expectDenied?: (o: Outcome) => void;
};
const nullOrDenied = (o: Outcome) => {
  if (!isDenied(o) && !(o.kind === "value" && o.value === null)) fail("se esperaba null o una denegación", o);
};
const own = (h: Harness, t: string) => h.seeded.rowIds.A[t];
const not = (p: Permission) => (r: Role) => !can(r, p);
const notAny = (...ps: Permission[]) => (r: Role) => !canAny(r, ps);
export const ROLE_DENIAL_CASES: readonly RoleDenialCase[] = [
  // dispensario: Presidente y Administración
  { id: `${DISP}#searchMembers`, deniedTo: not("dispensario"), run: async () => (await disp()).searchMembers("Socio") },
  { id: `${DISP}#getMemberSummary`, deniedTo: not("dispensario"), run: async (h) => (await disp()).getMemberSummary(own(h, "members")) },
  { id: `${DISP}#listStrainOptions`, deniedTo: not("dispensario"), run: async () => (await disp()).listStrainOptions() },
  { id: `${DISP}#listDispensations`, deniedTo: not("dispensario"), run: async () => (await disp()).listDispensations() },
  {
    id: `${DISP}#createDispensation`,
    deniedTo: not("dispensario"),
    run: async (h) => (await disp()).createDispensation({ member_id: own(h, "members"), strain_id: null, custom_name: "Rol IDOR", product: "Flor", quantity: 1, unit: "g", notes: null }),
  },
  { id: `${DISP}#voidDispensation`, deniedTo: not("dispensario"), run: async (h) => (await disp()).voidDispensation(own(h, "dispensations"), "anulada por rol sin permiso") },
  // finanzas: Presidente y Tesorería
  { id: `${FIN}#getCaja`, deniedTo: not("finanzas"), run: async () => (await fin()).getCaja() },
  { id: `${FIN}#listAccounts`, deniedTo: not("finanzas"), run: async () => (await fin()).listAccounts() },
  { id: `${FIN}#listCuotas`, deniedTo: not("finanzas"), run: async () => (await fin()).listCuotas() },
  {
    id: `${FIN}#createMovement`,
    deniedTo: not("finanzas"),
    run: async (h) => (await fin()).createMovement({ account_id: own(h, "finance_accounts"), category_id: own(h, "finance_categories"), kind: "ingreso", amount: "10", occurred_on: today() }),
  },
  {
    id: `${FIN}#createTransfer`,
    deniedTo: not("finanzas"),
    run: async (h) => (await fin()).createTransfer({ from: own(h, "finance_accounts"), to: own(h, "finance_accounts"), amount: "5", occurred_on: today() }),
  },
  {
    id: `${FIN}#registerPayment`,
    deniedTo: not("finanzas"),
    run: async (h) => (await fin()).registerPayment({ member_id: own(h, "members"), account_id: own(h, "finance_accounts"), period: "2031-03", amount: "5", paid_on: today() }),
  },
  // expedientes: gestión (Presidente y Administración); el médico solo los de su ficha
  { id: `${EXP}#createCase`, deniedTo: not("expedientes.todos"), run: async (h) => (await exps()).createCase({ contact: { contactId: own(h, "contacts") } }) },
  { id: `${EXP}#listCases`, deniedTo: notAny("expedientes.todos", "expedientes.propios"), run: async () => (await exps()).listCases() },
  { id: `${EXP}#listPendingEvents`, deniedTo: notAny("expedientes.todos", "expedientes.propios"), run: async () => (await exps()).listPendingEvents() },
  { id: `${EXP}#getCase`, deniedTo: not("expedientes.todos"), run: async (h) => (await exps()).getCase(own(h, "reprocann_cases")), expectDenied: nullOrDenied },
  { id: `${EXP}#advanceCaseStatus`, deniedTo: not("expedientes.todos"), run: async (h) => (await exps()).advanceCaseStatus(own(h, "reprocann_cases"), "avanzar") },
  { id: `${EXP}#updateCaseDetails`, deniedTo: not("expedientes.todos"), run: async (h) => (await exps()).updateCaseDetails(own(h, "reprocann_cases"), { notes: "pisado por rol" }) },
  // bandeja y conversión de leads: Presidente y Administración
  { id: "src/app/admin/inbox-data.ts#getInbox", deniedTo: not("bandeja"), run: async () => (await import("@/app/admin/inbox-data")).getInbox({ page: 1 }) },
  { id: `${CONVERT}#convertLeadToMember`, deniedTo: not("socios.editar"), run: async (h) => (await convert()).convertLeadToMember(own(h, "leads"), { first_name: "Rol", last_name: "SinPermiso", dni: "40999888" }) },
  // marca: solo Presidente (permiso `marca`); la fila de marca de A no cambia (la huella de A lo verifica)
  {
    id: `${MARCA}#saveBranding`,
    deniedTo: not("marca"),
    run: async () => (await marca()).saveBranding({ ...BRAND_OK, palette: (await import("@/lib/brand/palette")).derivePalette("#336699") }),
  },
  { id: `${MARCA}#uploadBrandLogo`, deniedTo: not("marca"), run: async (h) => (await marca()).uploadBrandLogo("mark", logoForm(h)) },
  { id: `${MARCA}#removeBrandLogo`, deniedTo: not("marca"), run: async () => (await marca()).removeBrandLogo("mark") },
  // integraciones: solo Presidente (permiso `integraciones`); tenant_integrations de A no cambia (la huella lo verifica)
  { id: `${INTEG}#saveMetaIntegration`, deniedTo: not("integraciones"), run: async () => (await integ()).saveMetaIntegration({ phoneNumberId: "7700000000009" }) },
  { id: `${INTEG}#disconnectMeta`, deniedTo: not("integraciones"), run: async () => (await integ()).disconnectMeta() },
  { id: `${INTEG}#rotateMetaWebhookKey`, deniedTo: not("integraciones"), run: async () => (await integ()).rotateMetaWebhookKey() },
  // soporte: solo Presidente (permiso `soporte`); support_access_* de A no cambia (la huella de A lo verifica)
  { id: `${SOP}#setSupportEnabledAction`, deniedTo: not("soporte"), run: async () => (await sop()).setSupportEnabledAction(true) },
  { id: `${SOP}#revokeSupportGrantAction`, deniedTo: not("soporte"), run: async () => (await sop()).revokeSupportGrantAction("99999999-9999-4999-8999-999999999999") },
  { id: `${CONVERT}#getConvertPrefill`, deniedTo: not("socios.editar"), run: async (h) => (await convert()).getConvertPrefill(own(h, "leads")), expectDenied: (o) => {
    if (!isDenied(o)) fail("getConvertPrefill: un rol sin socios.editar debe ser rechazado", o);
  } },
];

// ── Módulo clínico (0051) y fichas por contacto ──
// El Presidente de A no escribe clínica (solo el médico) y lee la de sus socios: con ids de B/C toda action tiene que
// negar (denegación, null o { ok: false }) y no filtrar nada; las listas solo traen filas de A.
const CLI = "src/app/admin/clinica/actions.ts";
const cli = () => import("@/app/admin/clinica/actions");
const deniedLike = (label: string) => (o: Outcome) => {
  if (isDenied(o)) return;
  const v = o.kind === "value" ? o.value : undefined;
  if (v === null || (v && typeof v === "object" && (v as { ok?: unknown }).ok === false)) return;
  fail(`${label}: se esperaba una denegación con un id ajeno`, o);
};
const foreignMembers = foreignOf("members");
const foreignEvolutions = foreignOf("clinical_evolutions");
const foreignTemplates = foreignOf("clinical_templates");
const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const clinInput = { title: "x", evolved_on: "2030-01-01", eva_score: 3, adverse_effects: "", notes: "", template_id: null, template_data: {}, follow_up_months: null, ai_summary: null };
// si la action fue denegada (el Presidente no escribe clínica) no hay valor: nada que filtrar
const noClinicalLeak = (h: Harness, label: string, got: unknown): void => {
  if (got !== undefined) noForeign(label, got, foreignRowIds(h, "members", "contacts", "clinical_evolutions", "clinical_documents", "clinical_templates", "clinical_admissions"));
};

Object.assign(IDOR_CASES, {
  [`${CLI}#getClinicalFile`]: { kind: "by-id", run: async (_h, id) => (await cli()).getClinicalFile(id), foreignIds: foreignMembers, expectDenied: deniedLike("getClinicalFile") },
  [`${CLI}#getDocumentVars`]: { kind: "by-id", run: async (_h, id) => (await cli()).getDocumentVars(id), foreignIds: foreignMembers, expectDenied: deniedLike("getDocumentVars") },
  [`${CLI}#saveAdmission`]: { kind: "by-id", run: async (_h, id) => (await cli()).saveAdmission(id, { diagnosis: "x", medications: "", baseline_qol: "", baseline_pain_avg: "", baseline_pain_worst: "", notes: "" } as never), foreignIds: foreignMembers, expectDenied: deniedLike("saveAdmission") },
  [`${CLI}#createEvolution`]: { kind: "by-id", run: async (_h, id) => (await cli()).createEvolution(id, clinInput as never), foreignIds: foreignMembers, expectDenied: deniedLike("createEvolution") },
  [`${CLI}#createDocument`]: { kind: "by-id", run: async (_h, id) => (await cli()).createDocument(id, { kind: "receta", title: "x", body: "y" } as never), foreignIds: foreignMembers, expectDenied: deniedLike("createDocument") },
  [`${CLI}#updateEvolution`]: { kind: "by-id", run: async (_h, id) => (await cli()).updateEvolution(id, clinInput as never), foreignIds: foreignEvolutions, expectDenied: deniedLike("updateEvolution") },
  [`${CLI}#addAttachment`]: {
    kind: "by-id",
    run: async (_h, id) => {
      const fd = new FormData();
      fd.set("file", new File([new Uint8Array([37, 80, 68, 70])], "a.pdf", { type: "application/pdf" }));
      return (await cli()).addAttachment(id, fd);
    },
    foreignIds: foreignEvolutions,
    expectDenied: deniedLike("addAttachment"),
  },
  [`${CLI}#getAttachmentUrl`]: { kind: "by-id", run: async (_h, id) => (await cli()).getAttachmentUrl(id, "x/clinical/y/z.pdf"), foreignIds: foreignEvolutions, expectDenied: deniedLike("getAttachmentUrl") },
  [`${CLI}#removeAttachment`]: { kind: "by-id", run: async (_h, id) => (await cli()).removeAttachment(id, "x/clinical/y/z.pdf"), foreignIds: foreignEvolutions, expectDenied: deniedLike("removeAttachment") },
  [`${CLI}#saveTemplate`]: { kind: "by-id", run: async (_h, id) => (await cli()).saveTemplate(id, { kind: "evolucion", name: "Pisada", description: "", fields: [], body: "" } as never), foreignIds: foreignTemplates, expectDenied: deniedLike("saveTemplate") },
  [`${CLI}#setTemplateActive`]: { kind: "by-id", run: async (_h, id) => (await cli()).setTemplateActive(id, false), foreignIds: foreignTemplates, expectDenied: deniedLike("setTemplateActive") },
  [`${CLI}#listTemplates`]: {
    kind: "no-id",
    run: run("clt", async () => (await cli()).listTemplates()),
    assertScopedToA: async (h) => noClinicalLeak(h, "listTemplates", last.clt),
  },
  [`${CLI}#getPanelData`]: {
    kind: "no-id",
    run: run("cpd", async () => (await cli()).getPanelData()),
    assertScopedToA: async (h) => noClinicalLeak(h, "getPanelData", last.cpd),
  },
  [`${CLI}#getSignatureState`]: {
    kind: "no-id",
    run: run("css", async () => (await cli()).getSignatureState()),
    assertScopedToA: async (h) => noClinicalLeak(h, "getSignatureState", last.css),
  },
  [`${CLI}#saveSignature`]: {
    kind: "no-id",
    run: run("csv", async () => (await cli()).saveSignature(PNG_1PX)),
    assertScopedToA: async (h) => noClinicalLeak(h, "saveSignature", last.csv),
  },
  "src/app/admin/clinica/audio/route.ts#POST": {
    kind: "no-id",
    run: run("cau", async (h) => {
      const { POST } = await import("@/app/admin/clinica/audio/route");
      const res = unwrap(await h.callRoute(POST as never, { path: "/admin/clinica/audio", method: "POST" })) as Response;
      return { status: res.status };
    }),
    // sin archivo ni claves de IA: nunca 200, y no toca datos de ninguna ONG
    assertScopedToA: async () => {
      const r = last.cau as { status: number };
      if (r.status === 200) fail("audio: sin archivo no puede dar 200", r);
    },
  },
  "src/app/admin/clinica/documentos/[id]/pdf/route.ts#GET": {
    kind: "by-id",
    run: async (h, id) => {
      const { GET } = await import("@/app/admin/clinica/documentos/[id]/pdf/route");
      return unwrap(await h.callRoute(GET as never, { path: `/admin/clinica/documentos/${id}/pdf`, params: { id } }));
    },
    foreignIds: foreignOf("clinical_documents"),
    expectDenied: (o) => {
      if (!isDenied(o)) fail("pdf clínico: un documento ajeno debe dar 404", o);
    },
  },
  "src/app/admin/expedientes/actions.ts#getCaseForContact": { kind: "by-id", run: async (_h, id) => (await exps()).getCaseForContact(id), foreignIds: foreignOf("contacts"), expectDenied: expectNull },
  "src/app/admin/expedientes/actions.ts#getCaseStatusByContact": {
    kind: "no-id",
    run: run("gcs", async (h) => (await exps()).getCaseStatusByContact([h.seeded.rowIds.B.contacts, h.seeded.rowIds.C.contacts, h.seeded.rowIds.A.contacts])),
    assertScopedToA: async (h) => {
      const got = last.gcs as Record<string, unknown>;
      if (h.seeded.rowIds.B.contacts in got || h.seeded.rowIds.C.contacts in got) fail("getCaseStatusByContact: devolvió el estado de contactos de otra ONG", got);
    },
  },
} satisfies Record<string, IdorCase>);

// ── Configuración del médico (0054): siempre la ficha del usuario de la sesión ──
const CFG = "src/app/admin/configuracion/actions.ts";
const cfg = () => import("@/app/admin/configuracion/actions");
const foreignDocIdsOfDoctors = (s: Seeded) => [s.rowIds.B.doctors, s.rowIds.C.doctors, RANDOM_ID];
const cfgLeak = (h: Harness, label: string, got: unknown): void => {
  if (got !== undefined) noForeign(label, got, foreignRowIds(h, "doctors", "members", "contacts"));
};

Object.assign(IDOR_CASES, {
  [`${CFG}#getMyProfile`]: { kind: "no-id", run: run("cgp", async () => (await cfg()).getMyProfile()), assertScopedToA: async (h) => cfgLeak(h, "getMyProfile", last.cgp) },
  [`${CFG}#saveMyProfile`]: {
    kind: "no-id",
    run: run("csp", async (h) => (await cfg()).saveMyProfile({ full_name: "Pisado", ...spoofB(h) } as never)),
    assertScopedToA: async (h) => cfgLeak(h, "saveMyProfile", last.csp),
  },
  [`${CFG}#addMyDocument`]: {
    kind: "no-id",
    run: run("cad", async (h) => {
      const fd = new FormData();
      fd.set("type", "titulo");
      fd.set("file", new File([new Uint8Array([37, 80, 68, 70])], "a.pdf", { type: "application/pdf" }));
      fd.set("doctor_id", h.seeded.rowIds.B.doctors);
      return (await cfg()).addMyDocument(fd);
    }),
    assertScopedToA: async (h) => cfgLeak(h, "addMyDocument", last.cad),
  },
  [`${CFG}#setMyDocumentExpiry`]: { kind: "by-id", run: async (_h, id) => (await cfg()).setMyDocumentExpiry(id, "2031-01-01"), foreignIds: foreignDocIdsOfDoctors, expectDenied: deniedLike("setMyDocumentExpiry") },
  [`${CFG}#getMyDocumentUrl`]: { kind: "by-id", run: async (_h, id) => (await cfg()).getMyDocumentUrl(id), foreignIds: foreignDocIdsOfDoctors, expectDenied: deniedLike("getMyDocumentUrl") },
  [`${CFG}#removeMyDocument`]: { kind: "by-id", run: async (_h, id) => (await cfg()).removeMyDocument(id), foreignIds: foreignDocIdsOfDoctors, expectDenied: deniedLike("removeMyDocument") },
} satisfies Record<string, IdorCase>);

/** Entrypoints sin caso todavía: ninguno. La Task 24 cerró el inventario; un entrypoint nuevo exige su caso. */
export const IDOR_PENDING: Record<string, number> = {};
