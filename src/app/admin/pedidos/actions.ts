"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import type { ProofFlag } from "@/lib/paciente/proof-flag";
import { PROOF_BUCKET } from "@/lib/turnos/payment-proof";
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
export async function cambiarEstado(orderId: string, to: OrderStatus, reason?: string): Promise<{ ok: boolean; error?: "no_permitido" | "motivo" | "error" }> {
  const { tenantId, id: userId } = await requirePermission("pedidos");
  if (!UUID.test(orderId) || !(ORDER_STATUSES as readonly string[]).includes(to)) return { ok: false, error: "no_permitido" };
  const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (to === "rechazado" && !cleanReason) return { ok: false, error: "motivo" };
  const db = getTenantDb(tenantId);
  const { data } = await db.from("patient_orders").select("id,status,order_number,member_id").eq("id", orderId).maybeSingle();
  const o = data as { id: string; status: OrderStatus; order_number: number; member_id: string } | null;
  if (!o || !canTransition(o.status, to)) return { ok: false, error: "no_permitido" };

  // El cambio de estado va primero y condicionado al estado leído: dos clics juntos no entregan dos veces.
  const { data: changed, error } = await db
    .from("patient_orders")
    .update({ status: to, reviewed_by: userId, reviewed_at: new Date().toISOString(), ...(to === "rechazado" ? { reject_reason: cleanReason } : {}) })
    .eq("id", orderId)
    .eq("status", o.status)
    .select("id");
  if (error || !changed?.length) return { ok: false, error: "error" };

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
