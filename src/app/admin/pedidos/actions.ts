"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import type { ProofFlag } from "@/lib/paciente/proof-flag";
import { PROOF_BUCKET } from "@/lib/turnos/payment-proof";
import { buildOrderIncome, buildReversal, channelFor, methodsFor, todayAR, type PaymentMethod } from "@/lib/finanzas/ledger";
import { normalizeProvince, parseAddressJurisdiction, provinceName } from "@/lib/finanzas/jurisdiction";
import { ensureCategory, listActiveAccounts, type AccountOption, type LedgerDb } from "@/lib/finanzas/ledger-db";
import { canTransition, formatOrderNumber, ORDER_STATUSES, type OrderStatus } from "@/lib/paciente/orders";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = "/admin/pedidos";

export type AdminOrder = {
  id: string;
  number: string;
  status: OrderStatus;
  total: number;
  patient: string;
  dni: string;
  submittedAt: string | null;
  hasProof: boolean;
  proofName: string | null;
  proofFlag: ProofFlag | null;
  rejectReason: string | null;
  /** «envio» = a domicilio (pago por adelantado); «retiro» = lo busca en la sede. */
  delivery: "retiro" | "envio";
  deliveryAddress: string | null;
  /** Fecha del último pedido con pago verificado que hizo este socio ANTES de este (null si es el primero). */
  lastPaidAt: string | null;
  /** Plan contratado (null en pedidos libres anteriores a los planes). */
  plan: { nombre: string; gramos: number } | null;
  items: { name: string; quantity: number; unitPrice: number }[];
};

/** Pedidos de los pacientes (sin los borradores que nunca se finalizaron), los más nuevos primero. */
export async function listPedidos(): Promise<AdminOrder[]> {
  const { tenantId } = await requirePermission("pedidos");
  const db = getTenantDb(tenantId);
  const query = (cols: string) => db.from("patient_orders").select(cols).neq("status", "borrador").order("submitted_at", { ascending: false }).limit(200);
  const base = "id,member_id,order_number,status,total,proof_file,proof_name,proof_check,submitted_at,reject_reason,member:members(first_name,last_name,dni)";
  // Sin las columnas de entrega (migración 0095 sin aplicar) se lee igual: todos figuran como retiro.
  let { data } = await query(`${base},delivery,delivery_address,plan_name,plan_gramos`);
  if (!data) ({ data } = await query(`${base},delivery,delivery_address`));
  if (!data) ({ data } = await query(base));
  const orders = (data ?? []) as unknown as { id: string; member_id: string | null; order_number: number; status: string; total: number; proof_file: string | null; proof_name: string | null; proof_check: ProofFlag | null; submitted_at: string | null; reject_reason: string | null; delivery?: string; delivery_address?: string | null; plan_name?: string | null; plan_gramos?: number | null; member: { first_name: string; last_name: string; dni: string } | null }[];
  if (orders.length === 0) return [];
  const { data: items } = await db.from("patient_order_items").select("order_id,strain_name,unit_price,quantity").in("order_id", orders.map((o) => o.id));
  const by = new Map<string, AdminOrder["items"]>();
  for (const i of (items ?? []) as { order_id: string; strain_name: string; unit_price: number; quantity: number }[]) {
    by.set(i.order_id, [...(by.get(i.order_id) ?? []), { name: i.strain_name, quantity: Number(i.quantity), unitPrice: Number(i.unit_price) }]);
  }
  // Último pago de cada socio: se cruza por member_id con sus otros pedidos ya pagados (verificados en adelante).
  const memberIds = [...new Set(orders.map((o) => o.member_id).filter((x): x is string => !!x))];
  const paid = new Map<string, { id: string; at: string }[]>();
  if (memberIds.length) {
    const { data: rows } = await db.from("patient_orders").select("id,member_id,submitted_at").in("member_id", memberIds).in("status", ["pago_verificado", "preparado", "en_camino", "entregado"]).not("submitted_at", "is", null);
    for (const r of (rows ?? []) as { id: string; member_id: string; submitted_at: string }[]) paid.set(r.member_id, [...(paid.get(r.member_id) ?? []), { id: r.id, at: r.submitted_at }]);
  }
  const lastPaidBefore = (o: { id: string; member_id: string | null; submitted_at: string | null }): string | null => {
    if (!o.member_id || !o.submitted_at) return null;
    const prev = (paid.get(o.member_id) ?? []).filter((p) => p.id !== o.id && p.at < o.submitted_at!).map((p) => p.at).sort();
    return prev.length ? prev[prev.length - 1] : null;
  };
  return orders.map((o) => ({
    id: o.id,
    lastPaidAt: lastPaidBefore(o),
    number: formatOrderNumber(o.order_number),
    status: (ORDER_STATUSES as readonly string[]).includes(o.status) ? (o.status as OrderStatus) : "pago_por_verificar",
    total: Number(o.total),
    patient: o.member ? `${o.member.first_name} ${o.member.last_name}`.trim() : "—",
    dni: o.member?.dni ?? "",
    submittedAt: o.submitted_at,
    hasProof: !!o.proof_file,
    proofName: o.proof_name,
    proofFlag: o.proof_check ?? null,
    rejectReason: o.reject_reason,
    delivery: o.delivery === "envio" ? "envio" : "retiro",
    deliveryAddress: o.delivery_address ?? null,
    plan: o.plan_name ? { nombre: o.plan_name, gramos: Number(o.plan_gramos ?? 0) } : null,
    items: by.get(o.id) ?? [],
  }));
}

/** Cajas donde se puede cobrar un pedido y la última que se usó (para proponerla). Lo piden quienes atienden pedidos, no solo Tesorería. */
export async function cuentasParaCobro(): Promise<{ accounts: AccountOption[]; lastAccountId: string | null }> {
  const { tenantId } = await requirePermission("pedidos");
  const db = getTenantDb(tenantId);
  const [accounts, last] = await Promise.all([
    listActiveAccounts(db),
    db.from("finance_movements").select("account_id").eq("source_type", "pedido").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return { accounts, lastAccountId: (last.data as { account_id: string } | null)?.account_id ?? null };
}

/** Enlace de corta vida al comprobante de pago del pedido. */
export async function comprobanteUrl(orderId: string): Promise<{ ok: true; url: string } | { ok: false }> {
  const { tenantId } = await requirePermission("pedidos");
  if (!UUID.test(orderId)) return { ok: false };
  const { data } = await getTenantDb(tenantId).from("patient_orders").select("proof_file").eq("id", orderId).maybeSingle();
  const file = (data as { proof_file: string | null } | null)?.proof_file;
  if (!file) return { ok: false };
  try {
    return { ok: true, url: await getTenantStorage(tenantId).signedUrl(PROOF_BUCKET, `${tenantId}/pedidos/${file}`, 120) };
  } catch {
    return { ok: false };
  }
}

/** Cambia el estado respetando el orden permitido. Al entregar, registra la dispensa real de cada genética (con su comprobante). */
export type CobroInput = { accountId: string; method: PaymentMethod };

type CobroOrder = { id: string; status: OrderStatus; order_number: number; member_id: string; total: number | string; delivery?: string | null; delivery_address?: string | null; proof_file?: string | null };

/**
 * Registra el ingreso de caja del pedido (idempotente: un pedido = un movimiento). El envío se paga por transferencia adelantada;
 * el retiro con comprobante también; el retiro sin comprobante se cobra en la sede (efectivo, QR u otro).
 */
async function registrarCobro(db: LedgerDb, o: CobroOrder, userId: string, cobro: CobroInput | undefined): Promise<{ ok: true; createdNow: boolean } | { ok: false; error: "cobro" | "error" }> {
  if (!cobro || !UUID.test(String(cobro.accountId))) return { ok: false, error: "cobro" };
  const delivery = o.delivery === "envio" ? "envio" : "retiro";
  if (!methodsFor(delivery, !!o.proof_file).includes(cobro.method)) return { ok: false, error: "cobro" };
  const [{ data: acc }, { data: m }, cat] = await Promise.all([
    db.from("finance_accounts").select("id,active,channel").eq("id", cobro.accountId).maybeSingle(),
    db.from("members").select("first_name,last_name,province").eq("id", o.member_id).maybeSingle(),
    ensureCategory(db, "ingreso", "Pedidos (dispensa)"),
  ]);
  if (!acc || (acc as { active?: boolean }).active === false) return { ok: false, error: "cobro" };
  // El medio de pago tiene que ser el de la caja (una transferencia no entra en la caja de efectivo).
  const accChannel = (acc as { channel?: string | null }).channel;
  if (accChannel && accChannel !== channelFor(cobro.method)) return { ok: false, error: "cobro" };
  if (!cat) return { ok: false, error: "error" };
  const mem = m as { first_name: string; last_name: string; province: string | null } | null;
  // Jurisdicción: la dirección de entrega si es envío; si no (o si no se entiende), la provincia del socio.
  const jur = delivery === "envio" ? parseAddressJurisdiction(o.delivery_address) : { province: null, locality: null };
  const memberCode = normalizeProvince(mem?.province);
  const memberProvince = memberCode ? provinceName(memberCode) : (mem?.province ?? null);
  const row = buildOrderIncome({
    orderId: o.id,
    orderNumber: formatOrderNumber(o.order_number),
    memberId: o.member_id,
    memberName: mem ? `${mem.first_name} ${mem.last_name}`.trim() : "",
    total: Number(o.total),
    accountId: cobro.accountId,
    method: cobro.method,
    delivery,
    occurredOn: todayAR(),
    receivedBy: userId,
    province: jur.province ? provinceName(jur.province) : (memberProvince ?? null),
    locality: jur.locality,
    categoryId: cat.id,
    accountingAccountId: cat.accountingAccountId,
  });
  const { error } = await db.from("finance_movements").insert(row as never).select("id");
  // 23505: el pedido ya tiene su ingreso (reintento o doble clic): es lo que se quería.
  if (error) {
    if (error.code === "23505") {
      // Salvo que ese ingreso ya haya sido devuelto: entonces no está cobrado y no se puede dar por bueno.
      const { data: prev } = await db.from("finance_movements").select("id").eq("source_type", "pedido").eq("source_id", o.id).maybeSingle();
      const prevId = (prev as { id: string } | null)?.id;
      if (prevId) {
        const { data: rev } = await db.from("finance_movements").select("id").eq("source_type", "reversa").eq("source_id", prevId).maybeSingle();
        if (rev) return { ok: false, error: "error" };
      }
      return { ok: true, createdNow: false };
    }
    console.error("[pedidos] no se pudo registrar el cobro en caja", error.code);
    return { ok: false, error: "error" };
  }
  return { ok: true, createdNow: true };
}

/** Devuelve el cobro de un pedido con un egreso que apunta al ingreso original (los movimientos no se borran). */
async function reversarCobro(db: LedgerDb, orderId: string, userId: string): Promise<boolean> {
  const { data } = await db.from("finance_movements").select("id,account_id,amount,member_id,description,source_id,accounting_account_id").eq("source_type", "pedido").eq("source_id", orderId).maybeSingle();
  const orig = data as { id: string; account_id: string; amount: number | string; member_id: string | null; description: string | null; source_id: string | null; accounting_account_id: string | null } | null;
  if (!orig) return true;
  const cat = await ensureCategory(db, "egreso", "Devoluciones");
  if (!cat) return false;
  // La devolución se imputa donde se imputó el cobro (así el subdiario la resta del mismo rubro).
  const row = { ...buildReversal({ ...orig, amount: Number(orig.amount) }, todayAR(), cat.id, userId), accounting_account_id: orig.accounting_account_id ?? cat.accountingAccountId };
  const { error } = await db.from("finance_movements").insert(row as never);
  if (error && error.code !== "23505") {
    console.error("[pedidos] no se pudo registrar la devolución en caja", error.code);
    return false;
  }
  return true;
}

export async function cambiarEstado(orderId: string, to: OrderStatus, reason?: string, cobro?: CobroInput): Promise<{ ok: boolean; error?: "no_permitido" | "motivo" | "cobro" | "error" }> {
  const { tenantId, id: userId } = await requirePermission("pedidos");
  if (!UUID.test(orderId) || !(ORDER_STATUSES as readonly string[]).includes(to)) return { ok: false, error: "no_permitido" };
  const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (to === "rechazado" && !cleanReason) return { ok: false, error: "motivo" };
  const db = getTenantDb(tenantId);
  let { data } = await db.from("patient_orders").select("id,status,order_number,member_id,total,delivery,delivery_address,proof_file").eq("id", orderId).maybeSingle();
  // Sin las columnas de entrega (migración 0095 sin aplicar) se lee igual: todos figuran como retiro.
  if (!data) ({ data } = await db.from("patient_orders").select("id,status,order_number,member_id,total,proof_file").eq("id", orderId).maybeSingle());
  const o = data as CobroOrder | null;
  if (!o || !canTransition(o.status, to)) return { ok: false, error: "no_permitido" };

  // El cobro va ANTES del cambio de estado: si el estado falla, el reintento encuentra el ingreso ya hecho (idempotente).
  let cobradoAhora = false;
  if (to === "pago_verificado") {
    const c = await registrarCobro(db, o, userId, cobro);
    if (!c.ok) return { ok: false, error: c.error };
    cobradoAhora = c.createdNow;
  }

  // El cambio de estado va primero y condicionado al estado leído: dos clics juntos no entregan dos veces.
  const { data: changed, error } = await db
    .from("patient_orders")
    .update({ status: to, reviewed_by: userId, reviewed_at: new Date().toISOString(), ...(to === "rechazado" ? { reject_reason: cleanReason } : {}) })
    .eq("id", orderId)
    .eq("status", o.status)
    .select("id");
  if (error || !changed?.length) {
    // Otro usuario movió el pedido mientras tanto: lo cobrado recién queda devuelto para no dejar plata sin pedido.
    // Solo si el pedido no quedó verificado por el otro usuario (si no, el cobro es válido y se conserva).
    if (cobradoAhora) {
      const { data: now } = await db.from("patient_orders").select("status").eq("id", orderId).maybeSingle();
      const st = (now as { status: OrderStatus } | null)?.status;
      if (st !== "pago_verificado" && st !== "preparado" && st !== "en_camino" && st !== "entregado") await reversarCobro(db, orderId, userId);
    }
    return { ok: false, error: "error" };
  }

  if (to === "rechazado" && (o.status === "pago_verificado" || o.status === "preparado")) {
    if (!(await reversarCobro(db, orderId, userId))) {
      await db.from("patient_orders").update({ status: o.status }).eq("id", orderId).eq("status", to);
      return { ok: false, error: "error" };
    }
  }

  if (to === "entregado") {
    const [{ data: items }, { data: m }] = await Promise.all([
      db.from("patient_order_items").select("strain_id,strain_name,quantity").eq("order_id", orderId),
      db.from("members").select("first_name,last_name,dni").eq("id", o.member_id).maybeSingle(),
    ]);
    const mem = m as { first_name: string; last_name: string; dni: string } | null;
    if (mem) {
      const rows = ((items ?? []) as { strain_id: string | null; strain_name: string; quantity: number }[]).map((i) => ({
        member_id: o.member_id,
        member_name: `${mem.first_name} ${mem.last_name}`.trim(),
        member_dni: mem.dni,
        strain_id: i.strain_id,
        strain_name: i.strain_name,
        product: "Flor",
        quantity: Number(i.quantity),
        unit: "g",
        notes: `Pedido ${formatOrderNumber(o.order_number)}`,
        dispensed_by: userId,
      }));
      if (rows.length) {
        const { error: de } = await db.from("dispensations").insert(rows as never);
        if (de) {
          // Sin la dispensa registrada no se da por entregado: se vuelve al estado anterior para reintentar.
          console.error("[pedidos] no se pudo registrar la dispensa", de);
          await db.from("patient_orders").update({ status: o.status }).eq("id", orderId).eq("status", to);
          return { ok: false, error: "error" };
        }
      }
    }
  }
  revalidatePath(PAGE);
  return { ok: true };
}
