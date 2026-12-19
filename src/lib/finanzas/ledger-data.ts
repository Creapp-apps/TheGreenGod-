import "server-only";
import { classifyOrigin, type Channel, type DeliveryMode, type PaymentMethod, type SourceType } from "./ledger";
import type { LedgerDb } from "./ledger-db";
import type { LedgerRow } from "./metrics";

/** Tope de movimientos por consulta: si se alcanza, las pantallas avisan que el período está incompleto. */
export const LEDGER_LIMIT = 5000;
const CHUNK = 300;

type MovRow = {
  id: string; account_id: string; kind: "ingreso" | "egreso"; amount: number | string; category_id: string | null; occurred_on: string;
  description: string | null; member_id: string | null; transfer_group_id: string | null; source_type: SourceType | null; source_id: string | null;
  channel: Channel | null; delivery_mode: DeliveryMode | null; payment_method: PaymentMethod | null; province: string | null; locality: string | null; accounting_account_id: string | null;
};

const chunks = <T,>(xs: T[]): T[][] => Array.from({ length: Math.ceil(xs.length / CHUNK) }, (_, i) => xs.slice(i * CHUNK, (i + 1) * CHUNK));

/** Filas del libro de un período, con nombres de caja, categoría, imputación y socio, y el origen deducido para lo anterior al módulo. */
export async function loadLedger(db: LedgerDb, range: { from: string; to: string }): Promise<LedgerRow[]> {
  const { data } = await db
    .from("finance_movements")
    .select("id,account_id,kind,amount,category_id,occurred_on,description,member_id,transfer_group_id,source_type,source_id,channel,delivery_mode,payment_method,province,locality,accounting_account_id")
    .gte("occurred_on", range.from)
    .lte("occurred_on", range.to)
    .order("occurred_on", { ascending: false })
    .limit(LEDGER_LIMIT);
  const movs = (data ?? []) as unknown as MovRow[];
  if (movs.length === 0) return [];

  const ids = movs.map((m) => m.id);
  const memberIds = [...new Set(movs.map((m) => m.member_id).filter((x): x is string => !!x))];
  const [accs, cats, imps] = await Promise.all([
    db.from("finance_accounts").select("id,name"),
    db.from("finance_categories").select("id,name,accounting_account_id"),
    db.from("accounting_accounts").select("id,code,name"),
  ]);
  const accName = new Map(((accs.data ?? []) as unknown as { id: string; name: string }[]).map((a) => [a.id, a.name]));
  const cat = new Map(((cats.data ?? []) as unknown as { id: string; name: string; accounting_account_id: string | null }[]).map((c) => [c.id, c]));
  const imp = new Map(((imps.data ?? []) as unknown as { id: string; code: string; name: string }[]).map((a) => [a.id, a]));

  const memberName = new Map<string, string>();
  for (const part of chunks(memberIds)) {
    const { data: ms } = await db.from("members").select("id,first_name,last_name").in("id", part);
    for (const m of (ms ?? []) as unknown as { id: string; first_name: string; last_name: string }[]) memberName.set(m.id, `${m.first_name} ${m.last_name}`.trim());
  }
  const cuotaIds = new Set<string>();
  const compraIds = new Set<string>();
  for (const part of chunks(ids)) {
    const [p, c] = await Promise.all([db.from("member_payments").select("movement_id").in("movement_id", part), db.from("purchases").select("movement_id").in("movement_id", part)]);
    for (const r of (p.data ?? []) as unknown as { movement_id: string }[]) cuotaIds.add(r.movement_id);
    for (const r of (c.data ?? []) as unknown as { movement_id: string }[]) compraIds.add(r.movement_id);
  }

  return movs.map((m) => {
    const c = m.category_id ? cat.get(m.category_id) : undefined;
    // La imputación guardada en el movimiento manda; si no hay, la de la categoría.
    const a = imp.get(m.accounting_account_id ?? c?.accounting_account_id ?? "");
    return {
      id: m.id,
      occurredOn: m.occurred_on,
      kind: m.kind,
      amount: Number(m.amount),
      accountId: m.account_id,
      accountName: accName.get(m.account_id) ?? "—",
      categoryName: c?.name ?? null,
      accountingCode: a?.code ?? null,
      accountingName: a?.name ?? null,
      origin: classifyOrigin({ id: m.id, source_type: m.source_type, transfer_group_id: m.transfer_group_id, category_name: c?.name ?? null }, { cuotaMovementIds: cuotaIds, compraMovementIds: compraIds }),
      memberId: m.member_id,
      memberName: m.member_id ? (memberName.get(m.member_id) ?? null) : null,
      description: m.description,
      channel: m.channel,
      deliveryMode: m.delivery_mode,
      paymentMethod: m.payment_method,
      province: m.province,
      locality: m.locality,
      sourceId: m.source_id,
    };
  });
}
