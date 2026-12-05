import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getDb } from "./db";
import { asUser, cleanupTenants, seedTenants, TENANTS, type RoleKey, type Seeded, type TenantKey } from "./fixtures";
import { collectIsolationGaps, DEFINER_TENANT_PARAM_ALLOWED } from "./guard";
import { restAs, signJwt, signTenantServiceJwt, type Rest, type RestResult } from "./rest";

// Funciones de rol, RPC y triggers por ONG (spec §6.2, migración 0030).
// Cada RPC se llama con ids de otra ONG: debe fallar igual que con un id inexistente y no tocar nada.

const T = 240_000;
let db: Client;
let seeded: Seeded;

const tid = (k: TenantKey) => TENANTS[k].id;
const idOf = (k: TenantKey, t: string) => seeded.rowIds[k][t];
const userId = (k: TenantKey, r: RoleKey) => seeded.users[`${k}:${r}`].id;
const as = (k: TenantKey, r: RoleKey): Rest => asUser(seeded, k, r);

/** Foto de todo lo de una ONG en las tablas que tocan las RPC (lectura como dueño, sin RLS). */
const WATCHED = [
  "reprocann_cases",
  "case_events",
  "members",
  "member_payments",
  "finance_movements",
  "purchases",
  "purchase_items",
  "stock_movements",
  "leads",
  "profiles",
];
async function snapshot(k: TenantKey): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const t of WATCHED) {
    const { rows } = await db.query(`select to_jsonb(x) as j from public.${t} x where tenant_id = $1 order by id`, [tid(k)]);
    out[t] = rows.map((r) => r.j);
  }
  return out;
}

/** Contacto + expediente nuevos de una ONG (el índice reprocann_cases_one_active pide un contacto por expediente activo). */
async function newCase(k: TenantKey, status = "nuevo", doctorId: string | null = null): Promise<{ caseId: string; contactId: string }> {
  const contactId = randomUUID();
  const caseId = randomUUID();
  await db.query("insert into public.contacts (id, tenant_id, display_name) values ($1, $2, 'Expediente de prueba')", [contactId, tid(k)]);
  await db.query("insert into public.reprocann_cases (id, tenant_id, contact_id, status, doctor_id) values ($1, $2, $3, $4, $5)", [
    caseId,
    tid(k),
    contactId,
    status,
    doctorId,
  ]);
  return { caseId, contactId };
}

async function newContact(k: TenantKey): Promise<string> {
  const id = randomUUID();
  await db.query("insert into public.contacts (id, tenant_id, display_name) values ($1, $2, 'Contacto de prueba')", [id, tid(k)]);
  return id;
}

async function caseRow(id: string) {
  const { rows } = await db.query("select status, tenant_id from public.reprocann_cases where id = $1", [id]);
  return rows[0];
}

/** Mismo resultado visible (status + mensaje) que con un id inexistente: no revela que la fila existe en otra ONG. */
/** Valor escalar de una RPC (PostgREST devuelve `null` sin envolver: el cliente lo deja como filas vacías). */
const val = (r: RestResult): unknown => {
  expect(r.error).toBeUndefined();
  return r.rows[0] ?? null;
};

function expectSameFailure(foreign: RestResult, missing: RestResult) {
  expect(foreign.error, "el id de otra ONG debe fallar").toBeTruthy();
  expect({ status: foreign.status, error: foreign.error }).toEqual({ status: missing.status, error: missing.error });
}

beforeAll(async () => {
  db = await getDb();
  seeded = await seedTenants();
  // categorías de sistema que usan las RPC de finanzas (en TGG las crea 0021; en las ONG de prueba no existen)
  for (const k of ["A", "B", "C"] as TenantKey[]) {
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

// ---------------------------------------------------------------- advance_case
describe("advance_case", () => {
  const args = (caseId: string, to = "rechazado", from = "nuevo") => ({
    p_case_id: caseId,
    p_new_status: to,
    p_approved_at: null,
    p_expires_at: null,
    p_events: [{ type: "cambio_estado", from_status: from, to_status: to, message: "x" }],
    p_omit_pending: true,
    p_from_status: from,
  });

  test("con un expediente de B, A falla igual que con uno inexistente y B queda intacta", async () => {
    const { caseId } = await newCase("B");
    const before = await snapshot("B");
    const foreign = await as("A", "presidente").rpc("advance_case", args(caseId));
    const missing = await as("A", "presidente").rpc("advance_case", args(randomUUID()));
    expectSameFailure(foreign, missing);
    // sin eventos (el insert no frena nada): el update solo no debe tocar B
    const noEvents = await as("A", "presidente").rpc("advance_case", { ...args(caseId), p_events: [] });
    expect(noEvents.error).toBeTruthy();
    expect(await snapshot("B")).toEqual(before);
  });

  test("dentro de la ONG sigue funcionando (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const { caseId } = await newCase(k);
      const r = await as(k, "presidente").rpc("advance_case", args(caseId, "datos_mi_argentina", "nuevo"));
      expect(r.error).toBeUndefined();
      expect(await caseRow(caseId)).toEqual({ status: "datos_mi_argentina", tenant_id: tid(k) });
      const { rows } = await db.query("select tenant_id from public.case_events where case_id = $1", [caseId]);
      expect(rows.map((x) => x.tenant_id)).toEqual([tid(k)]);
    }
  });

  test("sin ONG en el token falla y no toca nada", async () => {
    const { caseId } = await newCase("A");
    const noTenant = signJwt({ sub: userId("A", "presidente"), role: "authenticated", aud: "authenticated" });
    const r = await restAs(noTenant).rpc("advance_case", args(caseId));
    expect(r.error).toBeTruthy();
    expect((await caseRow(caseId)).status).toBe("nuevo");
  });

  test("con la ONG suspendida (C) falla y no toca nada", async () => {
    const { caseId } = await newCase("C");
    const r = await as("C", "presidente").rpc("advance_case", args(caseId));
    expect(r.error).toBeTruthy();
    expect((await caseRow(caseId)).status).toBe("nuevo");
  });
});

// ---------------------------------------------------------------- create_case
describe("create_case", () => {
  const args = (c: Record<string, string | null>) => ({ p_case: { notes: null, ...c }, p_event: { message: "alta" } });

  test("con ids de B (contacto, socio, médico, turno, autor), A falla igual que con ids inexistentes y B queda intacta", async () => {
    const before = await snapshot("B");
    const beforeA = await snapshot("A");
    const ownContact = await newContact("A");
    const cases: [Record<string, string | null>, Record<string, string | null>][] = [
      [{ contact_id: idOf("B", "contacts") }, { contact_id: randomUUID() }],
      [{ contact_id: ownContact, member_id: idOf("B", "members") }, { contact_id: ownContact, member_id: randomUUID() }],
      [{ contact_id: ownContact, doctor_id: idOf("B", "doctors") }, { contact_id: ownContact, doctor_id: randomUUID() }],
      [{ contact_id: ownContact, appointment_id: idOf("B", "appointments") }, { contact_id: ownContact, appointment_id: randomUUID() }],
      [{ contact_id: ownContact, created_by: userId("B", "presidente") }, { contact_id: ownContact, created_by: randomUUID() }],
    ];
    for (const [foreignCase, missingCase] of cases) {
      const foreign = await as("A", "presidente").rpc("create_case", args(foreignCase));
      const missing = await as("A", "presidente").rpc("create_case", args(missingCase));
      expectSameFailure(foreign, missing);
    }
    expect(await snapshot("B")).toEqual(before);
    expect((await snapshot("A")).reprocann_cases).toEqual(beforeA.reprocann_cases);
  });

  test("dentro de la ONG sigue funcionando (A y B) y el expediente queda en su ONG", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const contact = await newContact(k);
      const r = await as(k, "presidente").rpc("create_case", args({ contact_id: contact, created_by: userId(k, "presidente"), doctor_id: idOf(k, "doctors") }));
      expect(r.error).toBeUndefined();
      const id = r.rows[0] as string;
      expect(await caseRow(id)).toEqual({ status: "nuevo", tenant_id: tid(k) });
      const { rows } = await db.query("select tenant_id from public.case_events where case_id = $1", [id]);
      expect(rows.map((x) => x.tenant_id)).toEqual([tid(k)]);
    }
  });

  test("con la ONG suspendida (C) falla", async () => {
    const contact = await newContact("C");
    const r = await as("C", "presidente").rpc("create_case", args({ contact_id: contact }));
    expect(r.error).toBeTruthy();
    const { rows } = await db.query("select 1 from public.reprocann_cases where contact_id = $1", [contact]);
    expect(rows).toEqual([]);
  });
});

// ---------------------------------------------------------------- requeue_reminders
describe("requeue_reminders", () => {
  async function pendingReminder(caseId: string, k: TenantKey) {
    await db.query(
      "insert into public.case_events (tenant_id, case_id, type, status, scheduled_for) values ($1, $2, 'recordatorio_renovacion', 'pendiente', '2031-01-01')",
      [tid(k), caseId],
    );
  }
  const args = (caseId: string) => ({ p_case_id: caseId, p_events: [{ scheduled_for: "2031-06-01", message: "renová" }] });

  test("con un expediente de B, A falla igual que con uno inexistente y los eventos de B quedan intactos", async () => {
    const { caseId } = await newCase("B", "aprobado");
    await pendingReminder(caseId, "B");
    const before = await snapshot("B");
    const foreign = await as("A", "presidente").rpc("requeue_reminders", args(caseId));
    const missing = await as("A", "presidente").rpc("requeue_reminders", args(randomUUID()));
    expectSameFailure(foreign, missing);
    const noEvents = await as("A", "presidente").rpc("requeue_reminders", { p_case_id: caseId, p_events: [] });
    expect(noEvents.error).toBeTruthy();
    expect(await snapshot("B")).toEqual(before);
  });

  test("dentro de la ONG sigue funcionando (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const { caseId } = await newCase(k, "aprobado");
      await pendingReminder(caseId, k);
      const r = await as(k, "presidente").rpc("requeue_reminders", args(caseId));
      expect(r.error).toBeUndefined();
      const { rows } = await db.query("select status, scheduled_for::text as d, tenant_id from public.case_events where case_id = $1 order by scheduled_for", [caseId]);
      expect(rows).toEqual([
        { status: "omitido", d: "2031-01-01", tenant_id: tid(k) },
        { status: "pendiente", d: "2031-06-01", tenant_id: tid(k) },
      ]);
    }
  });

  test("con la ONG suspendida (C) falla y no toca nada", async () => {
    const { caseId } = await newCase("C", "aprobado");
    await pendingReminder(caseId, "C");
    const r = await as("C", "presidente").rpc("requeue_reminders", args(caseId));
    expect(r.error).toBeTruthy();
    const { rows } = await db.query("select status from public.case_events where case_id = $1", [caseId]);
    expect(rows).toEqual([{ status: "pendiente" }]);
  });
});

// ---------------------------------------------------------------- finance_register_member_payment
describe("finance_register_member_payment", () => {
  const args = (member: string, account: string, period = "2031-03") => ({
    p_member_id: member,
    p_period: period,
    p_account: account,
    p_amount: 1000,
    p_paid_on: "2031-03-05",
    p_note: "",
  });

  test("con socio o caja de B, A falla igual que con ids inexistentes y B queda intacta", async () => {
    const before = await snapshot("B");
    const beforeA = await snapshot("A");
    const t = as("A", "tesoreria");
    expectSameFailure(
      await t.rpc("finance_register_member_payment", args(idOf("B", "members"), idOf("A", "finance_accounts"))),
      await t.rpc("finance_register_member_payment", args(randomUUID(), idOf("A", "finance_accounts"))),
    );
    expectSameFailure(
      await t.rpc("finance_register_member_payment", args(idOf("A", "members"), idOf("B", "finance_accounts"))),
      await t.rpc("finance_register_member_payment", args(idOf("A", "members"), randomUUID())),
    );
    expect(await snapshot("B")).toEqual(before);
    expect(await snapshot("A")).toEqual(beforeA);
  });

  test("dentro de la ONG sigue funcionando (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const r = await as(k, "tesoreria").rpc("finance_register_member_payment", args(idOf(k, "members"), idOf(k, "finance_accounts"), "2031-04"));
      expect(r.error).toBeUndefined();
      const { rows } = await db.query(
        `select m.tenant_id as mt, p.tenant_id as pt, c.name as cat
           from public.finance_movements m
           join public.member_payments p on p.movement_id = m.id
           join public.finance_categories c on c.id = m.category_id
          where m.id = $1`,
        [r.rows[0]],
      );
      expect(rows).toEqual([{ mt: tid(k), pt: tid(k), cat: "Cuotas de socios" }]);
      const { rows: mem } = await db.query("select next_due_date::text as d from public.members where id = $1", [idOf(k, "members")]);
      expect(mem[0].d).toBe("2031-05-01");
    }
  });

  test("con la ONG suspendida (C) falla", async () => {
    const before = await snapshot("C");
    const r = await as("C", "tesoreria").rpc("finance_register_member_payment", args(idOf("C", "members"), idOf("C", "finance_accounts")));
    expect(r.error).toBeTruthy();
    expect(await snapshot("C")).toEqual(before);
  });
});

// ---------------------------------------------------------------- finance_transfer
describe("finance_transfer", () => {
  const args = (from: string, to: string) => ({ p_from: from, p_to: to, p_amount: 10, p_occurred_on: "2031-01-02", p_description: "t" });

  // una caja por tipo y ONG (finance_accounts_kind_key): la segunda se crea una vez y se reutiliza
  const second: Partial<Record<TenantKey, string>> = {};
  async function secondAccount(k: TenantKey): Promise<string> {
    if (second[k]) return second[k];
    const id = randomUUID();
    await db.query("insert into public.finance_accounts (id, tenant_id, name, kind) values ($1, $2, $3, 'banco')", [id, tid(k), `Banco ${id.slice(0, 6)}`]);
    second[k] = id;
    return id;
  }

  test("entre cajas de B, o de A hacia B, A falla igual que con cajas inexistentes y B queda intacta", async () => {
    const b2 = await secondAccount("B");
    const before = await snapshot("B");
    const beforeA = await snapshot("A");
    const t = as("A", "tesoreria");
    expectSameFailure(
      await t.rpc("finance_transfer", args(idOf("B", "finance_accounts"), b2)),
      await t.rpc("finance_transfer", args(randomUUID(), randomUUID())),
    );
    expectSameFailure(
      await t.rpc("finance_transfer", args(idOf("A", "finance_accounts"), b2)),
      await t.rpc("finance_transfer", args(idOf("A", "finance_accounts"), randomUUID())),
    );
    expectSameFailure(
      await t.rpc("finance_transfer", args(b2, idOf("A", "finance_accounts"))),
      await t.rpc("finance_transfer", args(randomUUID(), idOf("A", "finance_accounts"))),
    );
    expect(await snapshot("B")).toEqual(before);
    expect(await snapshot("A")).toEqual(beforeA);
  });

  test("dentro de la ONG sigue funcionando (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const other = await secondAccount(k);
      const r = await as(k, "tesoreria").rpc("finance_transfer", args(idOf(k, "finance_accounts"), other));
      expect(r.error).toBeUndefined();
      const { rows } = await db.query("select tenant_id from public.finance_movements where transfer_group_id = $1", [r.rows[0]]);
      expect(rows.map((x) => x.tenant_id)).toEqual([tid(k), tid(k)]);
    }
  });
});

// ---------------------------------------------------------------- finance_register_purchase
describe("finance_register_purchase", () => {
  const args = (supplier: string | null, account: string, supply: string) => ({
    p_supplier: supplier,
    p_account: account,
    p_purchased_on: "2031-01-03",
    p_notes: "",
    p_items: [{ supply_id: supply, quantity: 2, unit_price: 5 }],
    p_receipt_path: null,
  });

  test("con proveedor, caja o insumo de B, A falla igual que con ids inexistentes y B queda intacta", async () => {
    const before = await snapshot("B");
    const beforeA = await snapshot("A");
    const t = as("A", "tesoreria");
    const [sA, aA, iA] = [idOf("A", "suppliers"), idOf("A", "finance_accounts"), idOf("A", "supplies")];
    expectSameFailure(
      await t.rpc("finance_register_purchase", args(idOf("B", "suppliers"), aA, iA)),
      await t.rpc("finance_register_purchase", args(randomUUID(), aA, iA)),
    );
    expectSameFailure(
      await t.rpc("finance_register_purchase", args(sA, idOf("B", "finance_accounts"), iA)),
      await t.rpc("finance_register_purchase", args(sA, randomUUID(), iA)),
    );
    expectSameFailure(
      await t.rpc("finance_register_purchase", args(sA, aA, idOf("B", "supplies"))),
      await t.rpc("finance_register_purchase", args(sA, aA, randomUUID())),
    );
    expect(await snapshot("B")).toEqual(before);
    expect(await snapshot("A")).toEqual(beforeA);
  });

  test("dentro de la ONG sigue funcionando (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const r = await as(k, "tesoreria").rpc("finance_register_purchase", args(idOf(k, "suppliers"), idOf(k, "finance_accounts"), idOf(k, "supplies")));
      expect(r.error).toBeUndefined();
      const { rows } = await db.query(
        `select p.tenant_id as pt, m.tenant_id as mt, c.name as cat,
                (select array_agg(distinct i.tenant_id) from public.purchase_items i where i.purchase_id = p.id) as it,
                (select array_agg(distinct s.tenant_id) from public.stock_movements s where s.purchase_id = p.id) as st
           from public.purchases p join public.finance_movements m on m.id = p.movement_id
           join public.finance_categories c on c.id = m.category_id
          where p.id = $1`,
        [r.rows[0]],
      );
      expect(rows).toEqual([{ pt: tid(k), mt: tid(k), cat: "Insumos", it: [tid(k)], st: [tid(k)] }]);
    }
  });
});

// ---------------------------------------------------------------- lead_drawer
describe("lead_drawer", () => {
  test("con un lead de B, A recibe lo mismo que con uno inexistente y la lista de usuarios es solo de A", async () => {
    const foreign = await as("A", "presidente").rpc("lead_drawer", { p_lead_id: idOf("B", "leads") });
    const missing = await as("A", "presidente").rpc("lead_drawer", { p_lead_id: randomUUID() });
    expect(foreign.error).toBeUndefined();
    expect(foreign.rows).toEqual(missing.rows);
    const body = foreign.rows[0] as { detail: unknown; users: { id: string }[] };
    expect(body.detail).toBeNull();
    const ids = body.users.map((u) => u.id).sort();
    expect(ids).toEqual([userId("A", "administracion"), userId("A", "presidente")].sort());
  });

  test("dentro de la ONG trae el detalle (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      const r = await as(k, "presidente").rpc("lead_drawer", { p_lead_id: idOf(k, "leads") });
      expect(r.error).toBeUndefined();
      expect((r.rows[0] as { detail: { id: string } }).detail.id).toBe(idOf(k, "leads"));
    }
  });
});

// ---------------------------------------------------------------- tenant_service
describe("RPC con JWT de tenant_service", () => {
  // Decisión: ninguna RPC de negocio se llama hoy con credenciales de servidor (todas desde la sesión del staff
  // y todas exigen un rol de staff vía auth.uid()), así que tenant_service NO recibe EXECUTE sobre ellas.
  const RPCS: [string, object][] = [
    ["advance_case", { p_case_id: randomUUID(), p_new_status: "rechazado", p_approved_at: null, p_expires_at: null, p_events: [], p_omit_pending: false, p_from_status: "nuevo" }],
    ["create_case", { p_case: { contact_id: randomUUID() }, p_event: {} }],
    ["requeue_reminders", { p_case_id: randomUUID(), p_events: [] }],
    ["finance_register_member_payment", { p_member_id: randomUUID(), p_period: "2031-01", p_account: randomUUID(), p_amount: 1, p_paid_on: null, p_note: "" }],
    ["finance_transfer", { p_from: randomUUID(), p_to: randomUUID(), p_amount: 1, p_occurred_on: null, p_description: "" }],
    ["finance_register_purchase", { p_supplier: null, p_account: randomUUID(), p_purchased_on: null, p_notes: "", p_items: [], p_receipt_path: null }],
    ["lead_drawer", { p_lead_id: randomUUID() }],
    ["current_app_role", {}],
    ["is_my_patient", { p_contact: randomUUID() }],
  ];
  test.each(RPCS)("%s: tenant_service no la puede ejecutar", async (fn, a) => {
    const r = await restAs(signTenantServiceJwt(tid("A"))).rpc(fn, a);
    expect(r.error).toMatch(/permission denied/);
  });

  test("tenant_service sí puede escribir donde corre un trigger de guardia (no depende de EXECUTE de las funciones de rol)", async () => {
    const { caseId } = await newCase("A");
    const r = await restAs(signTenantServiceJwt(tid("A"))).update("reprocann_cases", `id=eq.${caseId}`, { notes: "desde el servidor" });
    expect(r.error).toBeUndefined();
    expect(r.rows.length).toBe(1);
  });
});

// ---------------------------------------------------------------- funciones de rol
describe("funciones de rol por ONG", () => {
  const ROLE_FNS = ["is_staff", "is_admin", "can_finance", "can_clinical", "can_front_office"];

  test("cada usuario ve su propio rol en su ONG (A y B)", async () => {
    for (const k of ["A", "B"] as TenantKey[]) {
      expect(val(await as(k, "administracion").rpc("current_app_role", {}))).toEqual("administracion");
      expect(val(await as(k, "presidente").rpc("is_admin", {}))).toEqual(true);
      expect(val(await as(k, "tesoreria").rpc("can_finance", {}))).toEqual(true);
    }
  });

  test("sin ONG en el token o con la ONG suspendida, el rol es null y los can_* son false", async () => {
    const noTenant = restAs(signJwt({ sub: userId("A", "presidente"), role: "authenticated", aud: "authenticated" }));
    for (const client of [noTenant, as("C", "presidente")]) {
      expect(val(await client.rpc("current_app_role", {}))).toEqual(null);
      for (const fn of ROLE_FNS) expect(val(await client.rpc(fn, {})), fn).toEqual(false);
    }
  });

  test("doble verificación: un perfil con tenant_id alterado a B no gana acceso en ninguna ONG", async () => {
    const victim = userId("A", "administracion");
    const setTenant = async (t: string) => {
      // forbid_tenant_change impide el cambio: se hace con los triggers apagados (solo para la prueba)
      await db.query("begin");
      await db.query("set local session_replication_role = replica");
      await db.query("update public.profiles set tenant_id = $1 where id = $2", [t, victim]);
      await db.query("commit");
    };
    await setTenant(tid("B"));
    try {
      const c = as("A", "administracion"); // su token real: app_metadata.tenant_id = A
      expect(val(await c.rpc("current_app_role", {}))).toEqual(null);
      for (const fn of ROLE_FNS) expect(val(await c.rpc(fn, {})), fn).toEqual(false);
      expect(val(await c.rpc("my_doctor_id", {}))).toEqual(null);
      // no lee filas de A (su rol no vale en A) ni de B (la restrictiva lo frena)
      const members = await c.select("members", "select=id,tenant_id");
      expect(members.rows).toEqual([]);
      const cases = await c.select("reprocann_cases", "select=id");
      expect(cases.rows).toEqual([]);
      const rpc = await c.rpc("create_case", { p_case: { contact_id: idOf("A", "contacts") }, p_event: {} });
      expect(rpc.error).toBeTruthy();
    } finally {
      await setTenant(tid("A"));
    }
  });

  test("is_my_patient: el médico de A solo ve a sus pacientes (no a los de otro médico ni a los de B)", async () => {
    const medico = userId("A", "medico");
    await db.query("update public.profiles set doctor_id = $1 where id = $2", [idOf("A", "doctors"), medico]);
    const otherDoctor = randomUUID();
    await db.query("insert into public.doctors (id, tenant_id, full_name) values ($1, $2, 'Dr. Otro')", [otherDoctor, tid("A")]);
    const { contactId: otherPatient } = await newCase("A", "nuevo", otherDoctor);
    try {
      const m = as("A", "medico");
      expect(val(await m.rpc("my_doctor_id", {}))).toEqual(idOf("A", "doctors"));
      expect(val(await m.rpc("is_my_patient", { p_contact: idOf("A", "contacts") }))).toEqual(true);
      expect(val(await m.rpc("is_my_patient", { p_contact: otherPatient }))).toEqual(false);
      expect(val(await m.rpc("is_my_patient", { p_contact: idOf("B", "contacts") }))).toEqual(false);
      // un médico de B atado al médico de B no ve pacientes de A
      await db.query("update public.profiles set doctor_id = $1 where id = $2", [idOf("B", "doctors"), userId("B", "medico")]);
      expect(val(await as("B", "medico").rpc("is_my_patient", { p_contact: idOf("A", "contacts") }))).toEqual(false);
      expect(val(await as("B", "medico").rpc("is_my_patient", { p_contact: idOf("B", "contacts") }))).toEqual(true);
    } finally {
      await db.query("update public.profiles set doctor_id = null where id = any($1::uuid[])", [[medico, userId("B", "medico")]]);
    }
  });
});

// ---------------------------------------------------------------- último presidente por ONG
describe("guard_last_presidente por ONG", () => {
  async function inTx<T>(fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: Error) => e.message);

  test("no se puede dejar a A sin presidente aunque B (y TGG) tengan presidentes", async () => {
    const pres = userId("A", "presidente");
    expect(await inTx(() => errorOf(db.query("update public.profiles set role = 'administracion' where id = $1", [pres])))).toMatch(/ultimo_presidente/);
    expect(await inTx(() => errorOf(db.query("update public.profiles set active = false where id = $1", [pres])))).toMatch(/ultimo_presidente/);
    expect(await inTx(() => errorOf(db.query("delete from public.profiles where id = $1", [pres])))).toMatch(/ultimo_presidente/);
  });

  test("el único presidente de A no impide bajar a un presidente de B que tiene otro", async () => {
    const err = await inTx(async () => {
      await db.query("update public.profiles set role = 'presidente' where id = $1", [userId("B", "administracion")]);
      return errorOf(db.query("update public.profiles set role = 'administracion' where id = $1", [userId("B", "presidente")]));
    });
    expect(err).toBeNull();
  });

  test("con dos presidentes en A se puede bajar uno", async () => {
    const err = await inTx(async () => {
      await db.query("update public.profiles set role = 'presidente' where id = $1", [userId("A", "administracion")]);
      return errorOf(db.query("update public.profiles set role = 'administracion' where id = $1", [userId("A", "presidente")]));
    });
    expect(err).toBeNull();
  });
});

// ---------------------------------------------------------------- catálogo
describe("catálogo de funciones", () => {
  test("la guardia no reporta funciones definer sin search_path ni con parámetro de tenant", async () => {
    const gaps = (await collectIsolationGaps(db)).filter((g) => g.kind === "definer_no_search_path" || g.kind === "definer_takes_tenant_param");
    expect(gaps).toEqual([]);
  });

  test("toda función de public fija search_path = public, pg_temp y ninguna definer toma un tenant por parámetro", async () => {
    const { rows } = await db.query<{ sig: string; definer: boolean; config: string[] | null; args: string[] | null }>(`
      select p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosecdef as definer, p.proconfig as config, p.proargnames as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f'`);
    const bad = rows.filter((r) => !(r.config ?? []).includes("search_path=public, pg_temp")).map((r) => r.sig);
    expect(bad).toEqual([]);
    const tenantParam = rows
      .filter((r) => r.definer && !DEFINER_TENANT_PARAM_ALLOWED.includes(r.sig) && (r.args ?? []).some((a) => /tenant/i.test(a)))
      .map((r) => r.sig);
    expect(tenantParam).toEqual([]);
  });

  test("anon no ejecuta ninguna función de public; tenant_service solo las de contexto de ONG", async () => {
    const { rows } = await db.query<{ sig: string; anon: boolean; ts: boolean }>(`
      select p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig,
             has_function_privilege('anon', p.oid, 'execute') as anon,
             has_function_privilege('tenant_service', p.oid, 'execute') as ts
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prokind = 'f'`);
    expect(rows.filter((r) => r.anon).map((r) => r.sig)).toEqual([]);
    expect(rows.filter((r) => r.ts).map((r) => r.sig).sort()).toEqual(["current_tenant_id()", "finance_account_balances()", "tenant_is_active(uuid)"]);
  });
});
