import "server-only";
import type { TenantDb } from "@/lib/tenant/db";
import { CATEGORY_ACCOUNTING, DEFAULT_PLAN } from "./accounting-plan";

// Lecturas y altas a demanda del módulo contable por getTenantDb (la ONG sale de la sesión). El permiso lo pide quien llama.
export type LedgerDb = Pick<TenantDb, "from">;

export type AccountOption = { id: string; name: string; kind: string; channel: "digital" | "sede" | null; institution: string | null };

export async function listActiveAccounts(db: LedgerDb): Promise<AccountOption[]> {
  const { data } = await db.from("finance_accounts").select("id,name,kind,channel,institution,active").order("name");
  return ((data ?? []) as unknown as (AccountOption & { active: boolean })[]).filter((a) => a.active !== false).map(({ id, name, kind, channel, institution }) => ({ id, name, kind, channel, institution }));
}

/** Imputaciones de la ONG por código; siembra el plan borrador la primera vez (las ONG nuevas no traen nada sembrado). */
export async function ensureAccountingPlan(db: LedgerDb): Promise<Map<string, string>> {
  const read = async () => {
    const { data } = await db.from("accounting_accounts").select("id,code");
    return new Map(((data ?? []) as unknown as { id: string; code: string }[]).map((a) => [a.code, a.id]));
  };
  const have = await read();
  const missing = DEFAULT_PLAN.filter((a) => !have.has(a.code));
  if (missing.length === 0) return have;
  await db.from("accounting_accounts").insert(missing.map((a) => ({ code: a.code, name: a.name, kind: a.kind })) as never);
  return read();
}

/** Id de la categoría (la crea si falta, con su imputación por defecto). Devuelve null si no se pudo. */
export async function ensureCategory(db: LedgerDb, kind: "ingreso" | "egreso", name: string): Promise<{ id: string; accountingAccountId: string | null } | null> {
  const find = async () => {
    const { data } = await db.from("finance_categories").select("id,accounting_account_id").eq("kind", kind).eq("name", name).maybeSingle();
    const r = data as { id: string; accounting_account_id: string | null } | null;
    return r ? { id: r.id, accountingAccountId: r.accounting_account_id } : null;
  };
  const existing = await find();
  if (existing) return existing;
  const mapped = CATEGORY_ACCOUNTING[name];
  const plan = mapped && mapped.kind === kind ? await ensureAccountingPlan(db) : null;
  const { error } = await db.from("finance_categories").insert({ name, kind, system: true, accounting_account_id: mapped && plan ? (plan.get(mapped.code) ?? null) : null } as never);
  if (error) console.error("[contable] no se pudo crear la categoría", name, error.code);
  return find();
}
