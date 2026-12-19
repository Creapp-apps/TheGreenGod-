"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { getTenantDb } from "@/lib/tenant/db";
import {
  CUOTAS_MEMBER_STATUSES,
  feeStatus,
  financeErrorMessage,
  isIsoDate,
  isPeriod,
  parseAmount,
  parseCashAmount,
  periodOf,
  type FeeStatus,
} from "@/lib/finanzas/rules";

// Todo el módulo pide el permiso `finanzas` (Presidente y Tesorería) ANTES de tocar la base: getTenantDb no mira
// el rol (antes también lo frenaba la RLS con can_finance()). Las tablas van por getTenantDb con la ONG de la sesión
// verificada. Las RPC finance_transfer y finance_register_member_payment siguen con el cliente de sesión: validan
// can_finance() y created_by = auth.uid(), y tenant_service no tiene usuario (SESSION_RPC_EXCEPTIONS en
// src/lib/platform/allowlist.ts).
async function db() {
  const me = await requirePermission("finanzas");
  return { supabase: getTenantDb(me.tenantId), userId: me.id };
}

type Result = { ok: boolean; error?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `balance` es null si los saldos no se pudieron calcular: la pantalla muestra "no disponible", nunca un $0 inventado. */
export type Account = { id: string; name: string; kind: string; balance: number | null };
export type Category = { id: string; name: string; kind: "ingreso" | "egreso"; system: boolean; active: boolean };
export type Movement = {
  id: string;
  kind: "ingreso" | "egreso";
  amount: number;
  occurred_on: string;
  description: string | null;
  transfer_group_id: string | null;
  account: string;
  category: string | null;
  member: string | null;
};
export type CajaFilters = { account?: string; category?: string; kind?: string; from?: string; to?: string };

export async function getCaja(f: CajaFilters = {}): Promise<{ accounts: Account[]; categories: Category[]; movements: Movement[]; truncated: boolean }> {
  const { supabase } = await db();
  const LIMIT = 200;

  let q = supabase
    .from("finance_movements")
    .select("id,kind,amount,occurred_on,description,transfer_group_id,account:finance_accounts(name),category:finance_categories(name),member:members(first_name,last_name)")
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(LIMIT + 1);
  if (f.account && UUID.test(f.account)) q = q.eq("account_id", f.account);
  if (f.category && UUID.test(f.category)) q = q.eq("category_id", f.category);
  if (f.kind === "ingreso" || f.kind === "egreso") q = q.eq("kind", f.kind);
  if (f.from && isIsoDate(f.from)) q = q.gte("occurred_on", f.from);
  if (f.to && isIsoDate(f.to)) q = q.lte("occurred_on", f.to);

  // Saldos exactos calculados en SQL (finance_account_balances()): ya no se traen todos los movimientos anidados de cada caja.
  // Va por el cliente de sesión (RLS de la ONG): tenant_service no expone rpc (SESSION_RPC_EXCEPTIONS).
  const [accs, bal, cats, mov] = await Promise.all([
    supabase.from("finance_accounts").select("id,name,kind").order("name"),
    (async () => (await createServerClient()).rpc("finance_account_balances"))(),
    supabase.from("finance_categories").select("id,name,kind,system,active").order("name"),
    q,
  ]);
  if (accs.error || bal.error || cats.error || mov.error) console.error("[finanzas] getCaja falló");

  type Row = {
    id: string; kind: "ingreso" | "egreso"; amount: number | string; occurred_on: string; description: string | null;
    transfer_group_id: string | null; account: { name: string } | { name: string }[] | null;
    category: { name: string } | { name: string }[] | null;
    member: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
  };
  const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
  const rows = (mov.data ?? []) as Row[];
  const balances = new Map(((bal.data ?? []) as { account_id: string; balance: number | string }[]).map((r) => [r.account_id, Math.round(Number(r.balance) * 100) / 100]));

  return {
    accounts: ((accs.data ?? []) as { id: string; name: string; kind: string }[]).map((a) => ({ id: a.id, name: a.name, kind: a.kind, balance: bal.error ? null : (balances.get(a.id) ?? 0) })),
    categories: (cats.data ?? []) as Category[],
    movements: rows.slice(0, LIMIT).map((r) => {
      const m = one(r.member);
      return {
        id: r.id,
        kind: r.kind,
        amount: Number(r.amount),
        occurred_on: r.occurred_on,
        description: r.description,
        transfer_group_id: r.transfer_group_id,
        account: one(r.account)?.name ?? "—",
        category: one(r.category)?.name ?? null,
        member: m ? `${m.first_name} ${m.last_name}` : null,
      };
    }),
    truncated: rows.length > LIMIT,
  };
}

export type MovementInput = {
  account_id: string;
  kind: "ingreso" | "egreso";
  amount: string;
  category_id: string;
  occurred_on: string;
  description?: string;
};

export async function createMovement(input: MovementInput): Promise<Result> {
  const { supabase, userId } = await db();
  const amount = parseAmount(input.amount);
  if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
  if (!UUID.test(input.account_id)) return { ok: false, error: "Elegí una caja." };
  if (!UUID.test(input.category_id)) return { ok: false, error: "Elegí una categoría." };
  if (input.kind !== "ingreso" && input.kind !== "egreso") return { ok: false, error: "Tipo inválido." };
  if (!isIsoDate(input.occurred_on)) return { ok: false, error: "Elegí una fecha." };

  // La categoría tiene que ser del mismo tipo que el movimiento.
  const { data: cat } = await supabase.from("finance_categories").select("kind,active,accounting_account_id").eq("id", input.category_id).maybeSingle();
  if (!cat || cat.kind !== input.kind || !cat.active) return { ok: false, error: "La categoría no corresponde." };
  const { data: acc } = await supabase.from("finance_accounts").select("channel").eq("id", input.account_id).maybeSingle();

  const { error } = await supabase.from("finance_movements").insert({
    account_id: input.account_id,
    kind: input.kind,
    amount,
    category_id: input.category_id,
    occurred_on: input.occurred_on,
    description: input.description?.trim().slice(0, 300) || null,
    created_by: userId,
    // Libro contable: carga manual, con el canal de la caja y la imputación por defecto de la categoría.
    source_type: "manual",
    channel: (acc?.channel as "digital" | "sede" | null | undefined) ?? null,
    accounting_account_id: cat.accounting_account_id ?? null,
  });
  if (error) {
    console.error("[finanzas] createMovement falló", error.code);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath("/admin/finanzas");
  return { ok: true };
}

export type TransferInput = { from: string; to: string; amount: string; occurred_on: string; description?: string };

export async function createTransfer(input: TransferInput): Promise<Result> {
  await db();
  const amount = parseAmount(input.amount);
  if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
  if (!UUID.test(input.from) || !UUID.test(input.to)) return { ok: false, error: "Elegí las dos cajas." };
  if (!isIsoDate(input.occurred_on)) return { ok: false, error: "Elegí una fecha." };

  const { error } = await (await createServerClient()).rpc("finance_transfer", {
    p_from: input.from,
    p_to: input.to,
    p_amount: amount,
    p_occurred_on: input.occurred_on,
    p_description: input.description?.trim().slice(0, 300) || "Transferencia entre cajas",
  });
  if (error) {
    console.error("[finanzas] createTransfer falló", error.code);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath("/admin/finanzas");
  return { ok: true };
}

export async function listAccounts(): Promise<{ id: string; name: string }[]> {
  const { supabase } = await db();
  const { data } = await supabase.from("finance_accounts").select("id,name").order("name");
  return (data ?? []) as { id: string; name: string }[];
}

export type FeeRow = {
  member_id: string;
  name: string;
  fee_amount: number | null;
  next_due_date: string | null;
  paid: boolean;
  paid_amount: number | null;
  status: FeeStatus;
  /** Crédito del alta que todavía no se descontó de ninguna expensa. */
  credit_available: number;
};

export async function listCuotas(period?: string): Promise<{ period: string; rows: FeeRow[]; accounts: { id: string; name: string }[] }> {
  const { supabase } = await db();
  const p = period && isPeriod(period) ? period : periodOf();

  const [members, payments, accounts, onboarding] = await Promise.all([
    supabase.from("members").select("id,first_name,last_name,fee_amount,next_due_date").in("status", [...CUOTAS_MEMBER_STATUSES]).order("last_name"),
    supabase.from("member_payments").select("member_id,amount").eq("period", p),
    supabase.from("finance_accounts").select("id,name").order("name"),
    supabase.from("member_onboarding").select("member_id,alta_credit,alta_credit_used").in("step", ["condiciones_aceptadas", "alta_pagada", "activa"]),
  ]);
  if (members.error || payments.error) console.error("[finanzas] listCuotas falló");

  const credit = new Map<string, number>();
  for (const o of (onboarding.data ?? []) as { member_id: string | null; alta_credit: number | string; alta_credit_used: number | string }[]) {
    if (!o.member_id) continue;
    credit.set(o.member_id, (credit.get(o.member_id) ?? 0) + Math.max(Number(o.alta_credit) - Number(o.alta_credit_used), 0));
  }

  const paid = new Map(((payments.data ?? []) as { member_id: string; amount: number | string }[]).map((x) => [x.member_id, Number(x.amount)]));
  const rows = ((members.data ?? []) as { id: string; first_name: string; last_name: string; fee_amount: number | string | null; next_due_date: string | null }[]).map((m) => {
    const fee = m.fee_amount === null ? null : Number(m.fee_amount);
    const isPaid = paid.has(m.id);
    return {
      member_id: m.id,
      name: `${m.last_name}, ${m.first_name}`,
      fee_amount: fee,
      next_due_date: m.next_due_date,
      paid: isPaid,
      paid_amount: paid.get(m.id) ?? null,
      status: feeStatus({ paid: isPaid, feeAmount: fee, nextDueDate: m.next_due_date }),
      credit_available: credit.get(m.id) ?? 0,
    };
  });
  return { period: p, rows, accounts: (accounts.data ?? []) as { id: string; name: string }[] };
}

export type PaymentInput = { member_id: string; period: string; account_id: string; amount: string; paid_on: string; note?: string };

export async function registerPayment(input: PaymentInput): Promise<Result> {
  await db();
  const amount = parseCashAmount(input.amount);
  if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
  if (!UUID.test(input.member_id)) return { ok: false, error: "Socio inválido." };
  if (!UUID.test(input.account_id)) return { ok: false, error: "Elegí una caja." };
  if (!isPeriod(input.period)) return { ok: false, error: "El período no es válido." };
  if (!isIsoDate(input.paid_on)) return { ok: false, error: "Elegí la fecha de pago." };

  const { error } = await (await createServerClient()).rpc("finance_register_member_payment", {
    p_member_id: input.member_id,
    p_period: input.period,
    p_account: input.account_id,
    p_amount: amount,
    p_paid_on: input.paid_on,
    p_note: input.note?.trim().slice(0, 300) ?? "",
  });
  if (error) {
    console.error("[finanzas] registerPayment falló", error.code);
    return { ok: false, error: financeErrorMessage(error) };
  }
  revalidatePath("/admin/finanzas");
  revalidatePath("/admin/finanzas/cuotas");
  revalidatePath(`/admin/socios/${input.member_id}`);
  return { ok: true };
}
