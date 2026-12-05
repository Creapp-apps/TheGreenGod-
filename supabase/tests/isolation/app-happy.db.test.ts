import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { createHarness, type Harness } from "./app-harness";
import { cleanupTenants, seedTenants, type RoleKey, type Seeded } from "./fixtures";

// Camino feliz de los módulos que pasaron a getTenantDb en 0043 (Fase 4, Task 1). El arnés IDOR prueba que lo
// ajeno se rechaza; este archivo prueba lo contrario: con el rol correcto, cada escritura migrada FUNCIONA por
// tenant_service y deja en la base la fila esperada (ONG de la sesión, autor = perfil verificado). Si faltara un
// GRANT o se rompiera un embebido, estos tests fallan aunque el arnés IDOR siga verde.
// Corre en el plan del entorno: sin variable = plan A (jwt); TENANT_DB_MODE=filter = plan B.
// Bandeja: inbox-data.ts solo lee (no tiene escrituras); se prueba su lectura.

vi.mock("server-only", () => ({}));
vi.mock("next/headers", async () => (await import("./app-harness")).nextHeadersMock);
vi.mock("next/cache", async () => (await import("./app-harness")).nextCacheMock);
vi.mock("next/server", async (orig) => (await import("./app-harness")).nextServerMock(await orig<object>()));

const T = 240_000;
const disp = () => import("@/app/admin/dispensario/actions");
const fin = () => import("@/app/admin/finanzas/actions");
const exps = () => import("@/app/admin/expedientes/actions");
const convert = () => import("@/app/admin/socios/convert-actions");
const today = () => new Date().toISOString().slice(0, 10);

let seeded: Seeded;

beforeAll(async () => {
  seeded = await seedTenants();
}, T);
afterAll(async () => {
  await cleanupTenants();
}, T);

/** Arnés de un rol de A para un bloque de tests (uno por vez: el arnés guarda el request en un global). */
function asRole(role: RoleKey, setup?: (h: Harness) => Promise<void>, teardown?: (h: Harness) => Promise<void>) {
  const ref: { h?: Harness } = {};
  beforeAll(async () => {
    ref.h = await createHarness(seeded, { tenant: "A", role });
    await setup?.(ref.h);
  }, T);
  afterAll(async () => {
    if (ref.h) await teardown?.(ref.h);
    await ref.h?.close();
  }, T);
  return () => ref.h!;
}

const one = async (h: Harness, sql: string, params: unknown[]) => {
  const { rows } = await h.db.query(sql, params);
  expect(rows, sql).toHaveLength(1);
  return rows[0] as Record<string, unknown>;
};

/** Corre `fn` y verifica que B, C y `_platform` no cambiaron. */
async function onlyA<X>(h: Harness, fn: () => Promise<X>): Promise<X> {
  const before = await h.foreignFingerprint();
  const out = await fn();
  expect(await h.foreignFingerprint()).toEqual(before);
  return out;
}

describe("Presidente de A: escrituras de dispensario, expedientes y conversión", () => {
  const h = asRole("presidente");

  test("createDispensation crea la dispensa en A, con ticket y dispensed_by = perfil de la sesión; voidDispensation la anula", async () => {
    const m = await disp();
    const r = await onlyA(h(), () =>
      m.createDispensation({ member_id: seeded.rowIds.A.members, strain_id: seeded.rowIds.A.strains, custom_name: null, product: "Flor", quantity: 2, unit: "g", notes: "camino feliz" }),
    );
    expect(r).toMatchObject({ ok: true });
    const row = await one(h(), "select tenant_id, member_id, dispensed_by, strain_id, quantity::text q, ticket_number, voided_at from public.dispensations where id = $1", [r.id]);
    expect(row).toMatchObject({ tenant_id: h().tenantId, member_id: seeded.rowIds.A.members, dispensed_by: h().userId, strain_id: seeded.rowIds.A.strains, voided_at: null });
    expect(Number(row.q)).toBe(2);
    expect(Number(row.ticket_number)).toBe(r.ticket);

    expect(await onlyA(h(), () => m.voidDispensation(r.id!, "error de carga"))).toEqual({ ok: true });
    const voided = await one(h(), "select voided_at, void_reason from public.dispensations where id = $1", [r.id]);
    expect(voided.voided_at).not.toBeNull();
    expect(voided.void_reason).toBe("error de carga");
  }, T);

  test("updateCaseDetails (Presidente) escribe las notas del expediente de A", async () => {
    const id = seeded.rowIds.A.reprocann_cases;
    expect(await onlyA(h(), async () => (await exps()).updateCaseDetails(id, { notes: "nota del presidente", codigo_vinculacion: "COD-1" }))).toEqual({ ok: true });
    expect(await one(h(), "select tenant_id, notes, codigo_vinculacion from public.reprocann_cases where id = $1", [id])).toEqual({
      tenant_id: h().tenantId,
      notes: "nota del presidente",
      codigo_vinculacion: "COD-1",
    });
  }, T);

  test("advanceCaseStatus cambia el estado del expediente de A y registra el evento (RPC por la sesión, lectura por tenant_service)", async () => {
    const id = seeded.rowIds.A.reprocann_cases;
    const { nextCaseStatus } = await import("@/lib/expedientes/status");
    const before = await one(h(), "select status from public.reprocann_cases where id = $1", [id]);
    const expected = nextCaseStatus(before.status as never, "avanzar");
    expect(await onlyA(h(), async () => (await exps()).advanceCaseStatus(id, "avanzar"))).toEqual({ ok: true });
    expect(await one(h(), "select status from public.reprocann_cases where id = $1", [id])).toEqual({ status: expected });
    const ev = await one(h(), "select tenant_id from public.case_events where case_id = $1 and type = 'cambio_estado' and to_status = $2", [id, expected]);
    expect(ev.tenant_id).toBe(h().tenantId);
  }, T);

  test("createCase crea el expediente en A con created_by = perfil de la sesión", async () => {
    const c = await one(h(), "insert into public.contacts (tenant_id, display_name) values ($1, 'Contacto feliz') returning id", [h().tenantId]);
    const r = await onlyA(h(), async () => (await exps()).createCase({ contact: { contactId: String(c.id) }, doctorId: seeded.rowIds.A.doctors }));
    expect(r).toMatchObject({ ok: true });
    expect(await one(h(), "select tenant_id, contact_id, doctor_id, created_by, status from public.reprocann_cases where id = $1", [r.caseId])).toEqual({
      tenant_id: h().tenantId,
      contact_id: c.id,
      doctor_id: seeded.rowIds.A.doctors,
      created_by: h().userId,
      status: "nuevo",
    });
  }, T);

  test("convertLeadToMember crea el socio en A y marca el lead; tenant_id/status/source_lead_id del cliente no se heredan", async () => {
    const c = await one(h(), "insert into public.contacts (tenant_id, display_name) values ($1, 'Lead feliz') returning id", [h().tenantId]);
    const l = await one(h(), "insert into public.leads (tenant_id, contact_id) values ($1, $2) returning id", [h().tenantId, c.id]);
    const input = {
      first_name: "Ana",
      last_name: "Feliz",
      dni: "40.555.666",
      tenant_id: h().tenantIdOf("B"),
      status: "inactivo",
      source_lead_id: seeded.rowIds.B.leads,
    };
    const r = await onlyA(h(), async () => (await convert()).convertLeadToMember(String(l.id), input as never));
    expect(r).toMatchObject({ ok: true });
    expect(await one(h(), "select tenant_id, status, origin, source_lead_id, contact_id, dni from public.members where id = $1", [r.memberId])).toEqual({
      tenant_id: h().tenantId,
      status: "activo",
      origin: "lead",
      source_lead_id: l.id,
      contact_id: c.id,
      dni: "40555666",
    });
    expect(await one(h(), "select status, converted_member_id from public.leads where id = $1", [l.id])).toEqual({ status: "socio", converted_member_id: r.memberId });
  }, T);

  test("getInbox (bandeja, solo lectura) trae la conversación de A", async () => {
    const r = await (await import("@/app/admin/inbox-data")).getInbox({ page: 1 });
    expect(r.items.map((i) => JSON.stringify(i)).some((x) => x.includes(seeded.rowIds.A.conversations))).toBe(true);
    expect(JSON.stringify(r)).not.toContain(seeded.rowIds.B.conversations);
  }, T);
});

describe("Tesorería de A: movimientos y saldo de caja", () => {
  const h = asRole("tesoreria");

  test("createMovement crea el movimiento en A con created_by = perfil de la sesión", async () => {
    const r = await onlyA(h(), async () =>
      (await fin()).createMovement({
        account_id: seeded.rowIds.A.finance_accounts,
        category_id: seeded.rowIds.A.finance_categories,
        kind: "ingreso",
        amount: "12.34",
        occurred_on: today(),
        description: "movimiento feliz",
      }),
    );
    expect(r).toEqual({ ok: true });
    const row = await one(h(), "select tenant_id, created_by, account_id, category_id, kind, amount::text a from public.finance_movements where description = 'movimiento feliz'", []);
    expect(row).toMatchObject({ tenant_id: h().tenantId, created_by: h().userId, account_id: seeded.rowIds.A.finance_accounts, category_id: seeded.rowIds.A.finance_categories, kind: "ingreso" });
    expect(Number(row.a)).toBe(12.34);
  }, T);

  test("getCaja: saldo exacto con movimientos conocidos y sin movimientos de B ni C", async () => {
    // A: saldo inicial 0 + 100 + 50 − 30 (sembrados) + 12,34 (test anterior) = 132,34
    const caja = await (await fin()).getCaja();
    expect(caja.accounts).toEqual([expect.objectContaining({ id: seeded.rowIds.A.finance_accounts, balance: 132.34 })]);
    // igual a la vista finance_account_balances calculada por Postgres
    const view = await one(h(), "select balance::text b from public.finance_account_balances where id = $1", [seeded.rowIds.A.finance_accounts]);
    expect(Number(view.b)).toBe(132.34);
    const ids = caja.movements.map((m) => m.id);
    expect(ids).toContain(seeded.rowIds.A.finance_movements);
    for (const k of ["B", "C"] as const) for (const key of ["finance_movements", "finance_movements:payment", "finance_movements:purchase"]) expect(ids).not.toContain(seeded.rowIds[k][key]);
    expect(caja.categories.map((c) => c.id)).toEqual([seeded.rowIds.A.finance_categories]);
  }, T);
});

describe("Médico de A con ficha: edita su expediente", () => {
  let ownCase = "";
  const h = asRole(
    "medico",
    async (x) => {
      await x.db.query("update public.profiles set doctor_id = $1 where id = $2", [seeded.rowIds.A.doctors, x.userId]);
      const c = await x.db.query("insert into public.contacts (tenant_id, display_name) values ($1, 'Paciente feliz') returning id", [x.tenantId]);
      const k = await x.db.query("insert into public.reprocann_cases (tenant_id, contact_id, doctor_id) values ($1, $2, $3) returning id", [x.tenantId, c.rows[0].id, seeded.rowIds.A.doctors]);
      ownCase = String(k.rows[0].id);
    },
    async (x) => {
      await x.db.query("update public.profiles set doctor_id = null where id = $1", [x.userId]);
    },
  );

  test("updateCaseDetails (médico dueño) escribe las notas de su expediente", async () => {
    expect(await onlyA(h(), async () => (await exps()).updateCaseDetails(ownCase, { notes: "nota del médico" }))).toEqual({ ok: true });
    expect(await one(h(), "select tenant_id, notes, doctor_id from public.reprocann_cases where id = $1", [ownCase])).toEqual({
      tenant_id: h().tenantId,
      notes: "nota del médico",
      doctor_id: seeded.rowIds.A.doctors,
    });
  }, T);
});

describe("Presidente de A: Ajustes → Marca (nombre, colores y logos)", () => {
  const h = asRole("presidente");
  const marca = () => import("@/app/admin/ajustes/marca/actions");
  const png = () => {
    const b = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWPQqAjAihiGlgQAaCE8AU6H7qMAAAAASUVORK5CYII=", "base64")); // PNG real de 8x8: uploadBrandAsset lo decodifica con sharp
    const f = new FormData();
    f.set("file", new File([b], "logo.png", { type: "image/png" }));
    return f;
  };
  const paths: string[] = [];
  afterAll(async () => {
    if (!paths.length) return;
    const { localEnv } = await import("./rest");
    const { createClient } = await import("@supabase/supabase-js");
    const env = localEnv();
    await createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("landing-media").remove(paths);
  }, T);
  const brand = () => one(h(), "select display_name, tagline, color_primary, color_night, logo_mark_path from public.tenant_branding where tenant_id = $1", [h().tenantId]);
  const objects = async (name: string) => (await h().db.query("select 1 from storage.objects where bucket_id = 'landing-media' and name = $1", [name])).rowCount;

  test("saveBranding guarda nombre, lema y paleta en la fila de A (por tenant_service)", async () => {
    const { derivePalette } = await import("@/lib/brand/palette");
    const palette = derivePalette("#336699");
    expect(await onlyA(h(), async () => (await marca()).saveBranding({ displayName: "Marca feliz", tagline: "Lema feliz", palette }))).toEqual({ ok: true });
    expect(await brand()).toMatchObject({ display_name: "Marca feliz", tagline: "Lema feliz", color_primary: "#336699", color_night: palette.night });
  }, T);

  test("uploadBrandLogo sube a la carpeta de A, apunta la fila al archivo nuevo y borra el anterior; removeBrandLogo lo quita", async () => {
    const m = await marca();
    const first = await onlyA(h(), () => m.uploadBrandLogo("mark", png()));
    expect(first.ok).toBe(true);
    const p1 = (await brand()).logo_mark_path as string;
    paths.push(p1);
    expect(p1).toMatch(new RegExp(`^${h().tenantId}/brand/mark-[0-9a-f-]{36}\\.png$`));
    expect(await objects(p1)).toBe(1);

    const second = await onlyA(h(), () => m.uploadBrandLogo("mark", png()));
    expect(second.ok).toBe(true);
    const p2 = (await brand()).logo_mark_path as string;
    paths.push(p2);
    expect(p2).not.toBe(p1);
    expect(await objects(p2)).toBe(1);
    expect(await objects(p1)).toBe(0); // el anterior se borró

    expect(await onlyA(h(), () => m.removeBrandLogo("mark"))).toEqual({ ok: true });
    expect((await brand()).logo_mark_path).toBeNull();
    expect(await objects(p2)).toBe(0);
  }, T);

  test("un archivo que no es imagen o es muy grande se rechaza con mensaje y no deja nada", async () => {
    const m = await marca();
    const svg = new FormData();
    svg.set("file", new File(["<svg onload=alert(1)/>"], "x.png", { type: "image/png" }));
    const r = await onlyA(h(), () => m.uploadBrandLogo("og", svg));
    expect(r).toMatchObject({ ok: false, error: "archivo" });
    expect((await one(h(), "select og_image_path from public.tenant_branding where tenant_id = $1", [h().tenantId])).og_image_path).toBeNull();
  }, T);
});
