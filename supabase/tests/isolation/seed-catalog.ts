import { buildAlias } from "@/lib/identity/alias";
import type { RoleKey } from "./fixtures";

export type SeedCtx = {
  tenantId: string;
  /** clave (tabla o `tabla:variante`) → id preasignado de la fila sembrada */
  ids: Record<string, string>;
  /** rol → id de usuario (auth.users / profiles) de esa ONG */
  users: Record<RoleKey, string>;
};

export type SeedEntry = { table: string; key?: string; build(ctx: SeedCtx): Record<string, unknown> };

const sfx = (c: SeedCtx) => c.tenantId.slice(0, 8);

/**
 * Una fila mínima válida por tabla de `public` (salvo tenants, tenant_domains y tenant_counters),
 * en orden de dependencias de FK. `profiles` la crea el trigger de auth: el sembrador solo la completa.
 * Las filas extra (`key`) existen porque `member_payments` y `purchases` exigen su propio movimiento.
 * `tenant_id` lo agrega el sembrador cuando la columna existe.
 */
export const SEED_ORDER: SeedEntry[] = [
  { table: "profiles", build: (c) => ({ id: c.users.presidente }) },
  {
    table: "tenant_users",
    build: (c) => ({
      auth_user_id: c.users.presidente,
      login_email: `presidente-${sfx(c)}@ong.test`,
      alias_email: buildAlias(c.tenantId, c.users.presidente),
    }),
  },
  { table: "contacts", build: (c) => ({ id: c.ids.contacts, display_name: `Contacto ${sfx(c)}` }) },
  { table: "leads", build: (c) => ({ id: c.ids.leads, contact_id: c.ids.contacts }) },
  { table: "doctors", build: (c) => ({ id: c.ids.doctors, full_name: `Dra. ${sfx(c)}` }) },
  { table: "strains", build: (c) => ({ id: c.ids.strains, name: `Cepa ${sfx(c)}`, slug: `cepa-${sfx(c)}`, type: "hibrida" }) },
  { table: "suppliers", build: (c) => ({ id: c.ids.suppliers, name: `Proveedor ${sfx(c)}` }) },
  { table: "supplies", build: (c) => ({ id: c.ids.supplies, name: `Insumo ${sfx(c)}`, unit: "unidad" }) },
  {
    table: "finance_accounts",
    build: (c) => ({ id: c.ids.finance_accounts, name: `Cuenta ${sfx(c)}`, kind: "efectivo" }),
  },
  { table: "finance_categories", build: (c) => ({ id: c.ids.finance_categories, name: `Categoría ${sfx(c)}`, kind: "ingreso" }) },
  {
    table: "members",
    build: (c) => ({
      id: c.ids.members,
      contact_id: c.ids.contacts,
      first_name: "Socio",
      last_name: sfx(c),
      dni: `D${sfx(c)}`,
      origin: "directa",
    }),
  },
  { table: "conversations", build: (c) => ({ id: c.ids.conversations, channel: "whatsapp", external_id: `conv-${c.tenantId}`, contact_id: c.ids.contacts }) },
  { table: "messages", build: (c) => ({ id: c.ids.messages, conversation_id: c.ids.conversations, direction: "in", external_id: `msg-${c.tenantId}` }) },
  { table: "asociacion_borradores", build: (c) => ({ id: c.ids.asociacion_borradores, conversation_id: c.ids.conversations }) },
  { table: "consents", build: (c) => ({ id: c.ids.consents, contact_id: c.ids.contacts, kind: "datos" }) },
  {
    table: "appointments",
    build: (c) => ({
      id: c.ids.appointments,
      contact_id: c.ids.contacts,
      doctor_id: c.ids.doctors,
      starts_at: "2030-01-01T10:00:00Z",
      ends_at: "2030-01-01T10:30:00Z",
    }),
  },
  { table: "reprocann_cases", build: (c) => ({ id: c.ids.reprocann_cases, contact_id: c.ids.contacts }) },
  { table: "case_events", build: (c) => ({ id: c.ids.case_events, case_id: c.ids.reprocann_cases, type: "cambio_estado" }) },
  { table: "lead_events", build: (c) => ({ id: c.ids.lead_events, lead_id: c.ids.leads, kind: "nota" }) },
  { table: "doctor_availability", build: (c) => ({ id: c.ids.doctor_availability, doctor_id: c.ids.doctors, weekday: 1, start_time: "09:00", end_time: "12:00" }) },
  { table: "doctor_time_off", build: (c) => ({ id: c.ids.doctor_time_off, doctor_id: c.ids.doctors, date: "2030-02-01" }) },
  {
    table: "finance_movements",
    build: (c) => ({ id: c.ids.finance_movements, account_id: c.ids.finance_accounts, category_id: c.ids.finance_categories, kind: "ingreso", amount: 100 }),
  },
  {
    table: "finance_movements",
    key: "finance_movements:payment",
    build: (c) => ({ id: c.ids["finance_movements:payment"], account_id: c.ids.finance_accounts, category_id: c.ids.finance_categories, kind: "ingreso", amount: 50 }),
  },
  {
    table: "finance_movements",
    key: "finance_movements:purchase",
    build: (c) => ({ id: c.ids["finance_movements:purchase"], account_id: c.ids.finance_accounts, category_id: c.ids.finance_categories, kind: "egreso", amount: 30 }),
  },
  {
    table: "member_payments",
    build: (c) => ({ id: c.ids.member_payments, member_id: c.ids.members, period: "2030-01", amount: 50, movement_id: c.ids["finance_movements:payment"] }),
  },
  {
    table: "purchases",
    build: (c) => ({ id: c.ids.purchases, account_id: c.ids.finance_accounts, movement_id: c.ids["finance_movements:purchase"], supplier_id: c.ids.suppliers, total: 30 }),
  },
  { table: "purchase_items", build: (c) => ({ id: c.ids.purchase_items, purchase_id: c.ids.purchases, supply_id: c.ids.supplies, quantity: 1, unit_price: 30 }) },
  { table: "stock_movements", build: (c) => ({ id: c.ids.stock_movements, supply_id: c.ids.supplies, purchase_id: c.ids.purchases, quantity: 1, reason: "compra" }) },
  {
    table: "dispensations",
    build: (c) => ({
      id: c.ids.dispensations,
      member_id: c.ids.members,
      member_dni: `D${sfx(c)}`,
      member_name: `Socio ${sfx(c)}`,
      strain_id: c.ids.strains,
      strain_name: `Cepa ${sfx(c)}`,
      quantity: 1,
    }),
  },
  {
    table: "org_documents",
    build: (c) => ({ id: c.ids.org_documents, doc_key: "estatuto", file_name: "estatuto.pdf", file_path: `${c.tenantId}/estatuto.pdf`, mime: "application/pdf", size_bytes: 10 }),
  },
  { table: "public_submissions", build: (c) => ({ id: c.ids.public_submissions, kind: "contacto" }) },
  { table: "business_settings", build: (c) => ({ key: `seed_${c.tenantId}`, value: { seed: true } }) },
  { table: "clinical_admissions", build: (c) => ({ id: c.ids.clinical_admissions, member_id: c.ids.members, diagnosis: `Dx ${sfx(c)}` }) },
  { table: "clinical_templates", build: (c) => ({ id: c.ids.clinical_templates, kind: "evolucion", name: `Plantilla ${sfx(c)}` }) },
  { table: "clinical_evolutions", build: (c) => ({ id: c.ids.clinical_evolutions, member_id: c.ids.members, title: `Evolución ${sfx(c)}` }) },
  { table: "clinical_documents", build: (c) => ({ id: c.ids.clinical_documents, member_id: c.ids.members, kind: "receta", title: `Receta ${sfx(c)}`, body: "Texto" }) },
  // 1:1 con la ONG (pk tenant_id). Paleta distinta por ONG para que una mezcla se note.
  {
    table: "tenant_branding",
    build: (c) => ({
      display_name: `Marca ${sfx(c)}`,
      color_primary: `#${c.tenantId.slice(0, 6).replace(/-/g, "0")}`,
      color_night: "#101820",
      color_on_night: "#f0f4f8",
      logo_mark_path: `${c.tenantId}/brand/mark-${c.tenantId}.png`,
    }),
  },
];

/** Tablas que cubre el catálogo (sin repetidos). */
export const SEEDED_TABLES = [...new Set(SEED_ORDER.map((e) => e.table))];
