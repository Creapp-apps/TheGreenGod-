// Casos de IDOR de la app (spec §12.5) y lista de pendientes. Lo consume app-idor.db.test.ts junto con el
// inventario generado (app-inventory.ts): TODO entrypoint (Server Action o route handler) tiene que estar acá,
// o en IDOR_CASES (con su caso) o en IDOR_PENDING (con la tarea del plan de la Fase 3 que lo cubre).
// Cada tarea que migra un módulo (Tasks 11–18, 22, 23) saca sus filas de IDOR_PENDING, agrega sus casos a
// IDOR_CASES y sube IDOR_CURRENT_TASK. La Task 24 deja IDOR_PENDING vacío.
import { createHash } from "node:crypto";
import type { Harness, Outcome } from "./app-harness";
import { expectNoEncontrado, spoofBody } from "./app-harness";
import { ROLE_KEYS, type Seeded } from "./fixtures";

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
export const IDOR_CURRENT_TASK = 14;

/** Tareas del plan de la Fase 3 que cubren IDOR (las únicas válidas en IDOR_PENDING). */
export const IDOR_ALLOWED_TASKS: readonly number[] = [11, 12, 13, 14, 15, 16, 17, 18, 22, 23, 24];

/** Usuarios de B y C (todos los roles) y el usuario de `_platform`: víctimas de las actions que reciben un userId. */
const foreignUserIds = (s: Seeded, h: Harness) => [
  ...(["B", "C"] as const).flatMap((k) => ROLE_KEYS.map((r) => s.users[`${k}:${r}`].id)),
  h.platformUserId,
];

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
  const { ORG_SETTINGS_KEY } = await import("@/lib/org/settings");
  for (const [k, org] of [["A", ORG_A], ["B", ORG_B]] as const) {
    await h.db.query(
      `insert into public.business_settings (tenant_id, key, value) values ($1, $2, $3::jsonb)
       on conflict (tenant_id, key) do update set value = excluded.value`,
      [h.tenantIdOf(k), ORG_SETTINGS_KEY, JSON.stringify(org)],
    );
  }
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
  if (idorCreatedUserIds.length === 0) return;
  await h.db.query("delete from auth.identities where user_id = any($1::uuid[])", [idorCreatedUserIds]);
  await h.db.query("delete from auth.users where id = any($1::uuid[])", [idorCreatedUserIds]);
}
let newUsers = 0;
const settingOf = async (h: Harness, k: "A" | "B" | "C", key: string) =>
  (await rowsOf(h, "select value from public.business_settings where tenant_id = $1 and key = $2", [h.tenantIdOf(k), key]))[0]?.value as Record<string, unknown> | undefined;
const pdfForm = (h: Harness) => {
  const f = new FormData();
  f.set("doc_key", "estatuto");
  f.set("file", new File([new TextEncoder().encode("%PDF-1.4 idor")], "idor.pdf", { type: "application/pdf" }));
  for (const [k, v] of Object.entries(spoofB(h))) f.set(k, v);
  return f;
};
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
    run: run("sos", async (h) => (await ajustes()).saveOrgSettings({ ...ORG_AJ, ...spoofB(h) } as never)),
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
  [`${AJ}/documentos/actions.ts#uploadOrgDocument`]: {
    kind: "no-id",
    run: run("uod", async (h) => (await documentos()).uploadOrgDocument(pdfForm(h))),
    assertScopedToA: async (h) => {
      if (JSON.stringify(last.uod) !== JSON.stringify({ ok: true })) fail("uploadOrgDocument", last.uod);
      const docs = await rowsOf(h, "select tenant_id, file_path from public.org_documents where file_name = 'idor.pdf'", []);
      if (docs.length === 0) fail("uploadOrgDocument: no se guardó el registro");
      for (const d of docs) {
        if (d.tenant_id !== h.tenantId || !String(d.file_path).startsWith(`${h.tenantId}/estatuto/`)) fail("uploadOrgDocument: registro fuera de A", d);
        const o = await rowsOf(h, "select name from storage.objects where bucket_id = 'org-documents' and name = $1", [d.file_path]);
        if (o.length !== 1) fail("uploadOrgDocument: falta el objeto en la carpeta de A", d);
      }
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

/**
 * Entrypoints sin caso todavía, con la tarea del plan que los cubre (tabla "Inventario de service_role" y
 * Task 24 del plan). Se generó del inventario el 2026-12-04; cada tarea borra sus filas al agregar los casos.
 */
export const IDOR_PENDING: Record<string, number> = {
  // src/app/admin/actions.ts
  "src/app/admin/actions.ts#assignConversation": 16,
  "src/app/admin/actions.ts#getConversationMessages": 16,
  "src/app/admin/actions.ts#markConversationRead": 16,
  "src/app/admin/actions.ts#sendReply": 16,
  // src/app/admin/conversation-actions.ts
  "src/app/admin/conversation-actions.ts#closeConversation": 16,
  "src/app/admin/conversation-actions.ts#deleteConversation": 16,
  "src/app/admin/conversation-actions.ts#getDeleteChatInfo": 16,
  // src/app/admin/dispensario/[id]/ticket/route.ts
  "src/app/admin/dispensario/[id]/ticket/route.ts#GET": 15,
  // src/app/admin/dispensario/actions.ts
  "src/app/admin/dispensario/actions.ts#createDispensation": 24,
  "src/app/admin/dispensario/actions.ts#getMemberSummary": 24,
  "src/app/admin/dispensario/actions.ts#listDispensations": 24,
  "src/app/admin/dispensario/actions.ts#listStrainOptions": 24,
  "src/app/admin/dispensario/actions.ts#monthStartUtc": 24,
  "src/app/admin/dispensario/actions.ts#searchMembers": 24,
  "src/app/admin/dispensario/actions.ts#voidDispensation": 24,
  // src/app/admin/expedientes/actions.ts
  "src/app/admin/expedientes/actions.ts#advanceCaseStatus": 24,
  "src/app/admin/expedientes/actions.ts#createCase": 24,
  "src/app/admin/expedientes/actions.ts#getCase": 24,
  "src/app/admin/expedientes/actions.ts#listCases": 24,
  "src/app/admin/expedientes/actions.ts#listPendingEvents": 24,
  "src/app/admin/expedientes/actions.ts#updateCaseDetails": 24,
  // src/app/admin/expedientes/nuevo/page.tsx
  "src/app/admin/expedientes/nuevo/page.tsx#NuevoExpedientePage.onSubmit": 24,
  // src/app/admin/finanzas/actions.ts
  "src/app/admin/finanzas/actions.ts#createMovement": 24,
  "src/app/admin/finanzas/actions.ts#createTransfer": 24,
  "src/app/admin/finanzas/actions.ts#getCaja": 24,
  "src/app/admin/finanzas/actions.ts#listAccounts": 24,
  "src/app/admin/finanzas/actions.ts#listCuotas": 24,
  "src/app/admin/finanzas/actions.ts#registerPayment": 24,
  // src/app/admin/finanzas/insumos/actions.ts
  "src/app/admin/finanzas/insumos/actions.ts#adjustStock": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createPurchase": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createSupplier": 15,
  "src/app/admin/finanzas/insumos/actions.ts#createSupply": 15,
  "src/app/admin/finanzas/insumos/actions.ts#getReceiptUrl": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listPurchases": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listSuppliers": 15,
  "src/app/admin/finanzas/insumos/actions.ts#listSupplies": 15,
  "src/app/admin/finanzas/insumos/actions.ts#setSupplyActive": 15,
  "src/app/admin/finanzas/insumos/actions.ts#updateSupplyMin": 15,
  // src/app/admin/inbox-data.ts
  "src/app/admin/inbox-data.ts#getInbox": 24,
  // src/app/admin/leads-lista/actions.ts
  "src/app/admin/leads-lista/actions.ts#addLeadNote": 15,
  "src/app/admin/leads-lista/actions.ts#assignLead": 15,
  "src/app/admin/leads-lista/actions.ts#deleteLead": 15,
  "src/app/admin/leads-lista/actions.ts#getAssignableUsers": 15,
  "src/app/admin/leads-lista/actions.ts#getLeadDetail": 15,
  "src/app/admin/leads-lista/actions.ts#getLeadDrawerData": 15,
  "src/app/admin/leads-lista/actions.ts#getLeads": 15,
  "src/app/admin/leads-lista/actions.ts#setLeadStatus": 15,
  "src/app/admin/leads-lista/actions.ts#updateLead": 15,
  // src/app/admin/leads/[id]/declaracion/route.ts
  "src/app/admin/leads/[id]/declaracion/route.ts#GET": 24,
  // src/app/admin/leads/assign-actions.ts
  "src/app/admin/leads/assign-actions.ts#assignTo": 24,
  "src/app/admin/leads/assign-actions.ts#claimConversation": 24,
  // src/app/admin/socios/[id]/page.tsx
  "src/app/admin/socios/[id]/page.tsx#SocioDetallePage.onSubmit": 15,
  "src/app/admin/socios/[id]/page.tsx#SocioDetallePage.toggleStatus": 15,
  // src/app/admin/socios/actions.ts
  "src/app/admin/socios/actions.ts#createMember": 15,
  "src/app/admin/socios/actions.ts#deleteMember": 15,
  "src/app/admin/socios/actions.ts#getMember": 15,
  "src/app/admin/socios/actions.ts#listMembers": 15,
  "src/app/admin/socios/actions.ts#setMemberStatus": 15,
  "src/app/admin/socios/actions.ts#updateMember": 15,
  // src/app/admin/socios/convert-actions.ts
  "src/app/admin/socios/convert-actions.ts#convertLeadToMember": 24,
  "src/app/admin/socios/convert-actions.ts#getConvertPrefill": 24,
  // src/app/admin/socios/nuevo/page.tsx
  "src/app/admin/socios/nuevo/page.tsx#NuevoSocioPage.onSubmit": 15,
  // src/app/admin/turnos/actions.ts
  "src/app/admin/turnos/actions.ts#bookAppointment": 15,
  "src/app/admin/turnos/actions.ts#deleteAppointment": 15,
  "src/app/admin/turnos/actions.ts#getAppointment": 15,
  "src/app/admin/turnos/actions.ts#getContactNames": 15,
  "src/app/admin/turnos/actions.ts#getDoctorAgenda": 15,
  "src/app/admin/turnos/actions.ts#getFreeSlots": 15,
  "src/app/admin/turnos/actions.ts#getLinkCodes": 15,
  "src/app/admin/turnos/actions.ts#getRescheduleSlots": 15,
  "src/app/admin/turnos/actions.ts#listAppointments": 15,
  "src/app/admin/turnos/actions.ts#rescheduleAppointment": 15,
  "src/app/admin/turnos/actions.ts#searchContacts": 15,
  "src/app/admin/turnos/actions.ts#setAppointmentStatus": 15,
  "src/app/admin/turnos/actions.ts#updateAppointmentDetails": 15,
  // src/app/api/admin/badges/route.ts
  "src/app/api/admin/badges/route.ts#GET": 24,
  // src/app/api/cron/inactividad/route.ts
  "src/app/api/cron/inactividad/route.ts#GET": 17,
  // src/app/api/cron/instagram-sync/route.ts
  "src/app/api/cron/instagram-sync/route.ts#GET": 17,
  // src/app/api/cron/limpiar-borradores/route.ts
  "src/app/api/cron/limpiar-borradores/route.ts#GET": 17,
  // src/app/api/webhooks/meta/route.ts
  "src/app/api/webhooks/meta/route.ts#GET": 16,
  "src/app/api/webhooks/meta/route.ts#POST": 16,
  // src/app/invitacion/[token]/actions.ts
  "src/app/invitacion/[token]/actions.ts#setPassword": 24,
  // src/app/login/actions.ts
  "src/app/login/actions.ts#signIn": 24,
  "src/app/login/actions.ts#signOut": 24,
  // src/app/plataforma/login/actions.ts
  "src/app/plataforma/login/actions.ts#platformSignIn": 24,
  "src/app/plataforma/login/actions.ts#platformSignOut": 24,
  // src/app/plataforma/mfa/actions.ts
  "src/app/plataforma/mfa/actions.ts#startEnroll": 24,
  "src/app/plataforma/mfa/actions.ts#verifyMfa": 24,
  // src/app/recuperar/actions.ts
  "src/app/recuperar/actions.ts#requestPasswordReset": 24,
};
