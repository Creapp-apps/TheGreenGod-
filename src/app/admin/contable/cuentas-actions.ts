"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { getTenantDb } from "@/lib/tenant/db";
import { SUGGESTED_ACCOUNTS } from "@/lib/finanzas/accounting-plan";
import { ensureAccountingPlan } from "@/lib/finanzas/ledger-db";

// Configuración de cajas e imputaciones. Leer es del módulo contable; cambiar la configuración es de Finanzas
// (Presidente y Tesorería), como el resto de la caja.
export type Result = { ok: boolean; error?: string };
const PAGE = "/admin/contable/cuentas";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ["efectivo", "banco", "mercadopago"] as const;
type Kind = (typeof KINDS)[number];

export type AccountRow = { id: string; name: string; kind: string; channel: "digital" | "sede" | null; institution: string | null; active: boolean };
export type CategoryRow = { id: string; name: string; kind: "ingreso" | "egreso"; accountingAccountId: string | null };
export type AccountingRow = { id: string; code: string; name: string; kind: string };

export async function listCuentas(): Promise<{ accounts: AccountRow[]; categories: CategoryRow[]; accounting: AccountingRow[] }> {
  const me = await requirePermission("contabilidad");
  const db = getTenantDb(me.tenantId);
  const [a, c, p] = await Promise.all([
    db.from("finance_accounts").select("id,name,kind,channel,institution,active").order("name"),
    db.from("finance_categories").select("id,name,kind,accounting_account_id").eq("active", true).order("name"),
    db.from("accounting_accounts").select("id,code,name,kind").eq("active", true).order("code"),
  ]);
  const accounts = (a.data ?? []) as unknown as AccountRow[];
  return {
    accounts,
    categories: ((c.data ?? []) as unknown as { id: string; name: string; kind: "ingreso" | "egreso"; accounting_account_id: string | null }[]).map((x) => ({ id: x.id, name: x.name, kind: x.kind, accountingAccountId: x.accounting_account_id })),
    accounting: (p.data ?? []) as unknown as AccountingRow[],
  };
}

export async function createAccount(input: { name: string; kind: Kind; channel: "digital" | "sede" | null; institution?: string }): Promise<Result> {
  const me = await requirePermission("finanzas");
  const name = String(input?.name ?? "").trim().slice(0, 80);
  if (!name) return { ok: false, error: "Poné un nombre para la caja." };
  if (!KINDS.includes(input.kind)) return { ok: false, error: "Elegí el tipo de caja." };
  if (input.channel !== null && input.channel !== "digital" && input.channel !== "sede") return { ok: false, error: "Elegí el canal." };
  const { error } = await getTenantDb(me.tenantId).from("finance_accounts").insert({ name, kind: input.kind, channel: input.channel, institution: input.institution?.trim().slice(0, 80) || null } as never);
  if (error) return { ok: false, error: error.code === "23505" ? "Ya existe una caja con ese nombre." : "No se pudo crear la caja." };
  revalidatePath(PAGE);
  return { ok: true };
}

/** Crea las cajas del juego sugerido que todavía no existen (por nombre). */
export async function createSuggestedAccounts(): Promise<Result & { created?: number }> {
  const me = await requirePermission("finanzas");
  const db = getTenantDb(me.tenantId);
  const { data } = await db.from("finance_accounts").select("name");
  const have = new Set(((data ?? []) as unknown as { name: string }[]).map((r) => r.name));
  const missing = SUGGESTED_ACCOUNTS.filter((s) => !have.has(s.name));
  if (missing.length) {
    const { error } = await db.from("finance_accounts").insert(missing.map((m) => ({ name: m.name, kind: m.kind, channel: m.channel, institution: m.institution })) as never);
    if (error) return { ok: false, error: "No se pudieron crear las cajas." };
  }
  revalidatePath(PAGE);
  return { ok: true, created: missing.length };
}

/** Desactivar una caja con saldo la dejaría escondiendo plata: se pide dejarla en cero antes. */
export async function setAccountActive(id: string, active: boolean): Promise<Result> {
  const me = await requirePermission("finanzas");
  if (!UUID.test(id)) return { ok: false, error: "Caja inválida." };
  if (!active) {
    const bal = await (await createServerClient()).rpc("finance_account_balances");
    const row = ((bal.data ?? []) as { account_id: string; balance: number | string }[]).find((r) => r.account_id === id);
    if (bal.error || !row) return { ok: false, error: "No pudimos comprobar el saldo de la caja." };
    if (Math.abs(Number(row.balance)) > 0.004) return { ok: false, error: "La caja tiene saldo: transferilo a otra antes de desactivarla." };
  }
  const { error } = await getTenantDb(me.tenantId).from("finance_accounts").update({ active } as never).eq("id", id);
  if (error) return { ok: false, error: "No se pudo actualizar la caja." };
  revalidatePath(PAGE);
  return { ok: true };
}

/** Siembra el plan de cuentas borrador si la ONG todavía no tiene uno. */
export async function seedAccountingPlan(): Promise<Result> {
  const me = await requirePermission("finanzas");
  await ensureAccountingPlan(getTenantDb(me.tenantId));
  revalidatePath(PAGE);
  return { ok: true };
}

export async function setCategoryAccounting(categoryId: string, accountingAccountId: string | null): Promise<Result> {
  const me = await requirePermission("finanzas");
  const db = getTenantDb(me.tenantId);
  if (accountingAccountId !== null) {
    const { data } = await db.from("accounting_accounts").select("id").eq("id", accountingAccountId).maybeSingle();
    if (!data) return { ok: false, error: "Esa imputación no existe." };
  }
  const { data: cat } = await db.from("finance_categories").select("id").eq("id", categoryId).maybeSingle();
  if (!cat) return { ok: false, error: "Esa categoría no existe." };
  const { error } = await db.from("finance_categories").update({ accounting_account_id: accountingAccountId } as never).eq("id", categoryId);
  if (error) return { ok: false, error: "No se pudo guardar." };
  revalidatePath(PAGE);
  return { ok: true };
}
