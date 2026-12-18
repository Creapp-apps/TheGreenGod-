import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { getClubTz } from "@/lib/time/zone";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { buildOrderPdf } from "./order-pdf";
import { loadLegalLogos } from "@/lib/legal/logos";

export type OrderRow = { id: string; order_number: number; member_id: string; status: string; total: number; proof_file: string | null; proof_name: string | null; created_at: string; submitted_at: string | null; reject_reason: string | null };
export type OrderItemRow = { strain_name: string; unit_price: number; quantity: number };

export const ORDER_COLS = "id,order_number,member_id,status,total,proof_file,proof_name,created_at,submitted_at,reject_reason";

/** PDF de la orden de dispensa. `memberId` limita al pedido de ese paciente (portal); sin él, lo usa el equipo (ya autorizado). */
export async function loadOrderPdf(tenantId: string, orderId: string, memberId?: string): Promise<{ bytes: Uint8Array; number: number } | null> {
  const db = getTenantDb(tenantId);
  let q = db.from("patient_orders").select(ORDER_COLS).eq("id", orderId);
  if (memberId) q = q.eq("member_id", memberId);
  const { data } = await q.maybeSingle();
  const order = data as OrderRow | null;
  if (!order || (order.status === "borrador" && !memberId)) return null;
  const [{ data: items }, { data: member }, { data: settings }, brand, tz] = await Promise.all([
    db.from("patient_order_items").select("strain_name,unit_price,quantity").eq("order_id", orderId).order("strain_name"),
    db.from("members").select("first_name,last_name,dni").eq("id", order.member_id).maybeSingle(),
    db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle(),
    getBrandingForDocument(tenantId),
    getClubTz(db),
  ]);
  const m = member as { first_name: string; last_name: string; dni: string } | null;
  // Plan contratado (migración 0096): sin las columnas, el pedido se muestra como siempre.
  const { data: pl } = await db.from("patient_orders").select("plan_name,plan_gramos").eq("id", orderId).maybeSingle();
  const planRow = pl as { plan_name: string | null; plan_gramos: number | null } | null;
  const plan = planRow?.plan_name ? { nombre: planRow.plan_name, gramos: Number(planRow.plan_gramos ?? 0) } : null;
  if (!m) return null;
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId).catch(() => null);
  const lines = ((items ?? []) as OrderItemRow[]).map((l) => ({ name: l.strain_name, quantity: Number(l.quantity), unitPrice: Number(l.unit_price), subtotal: Math.round(Number(l.unit_price) * Number(l.quantity) * 100) / 100 }));
  const bytes = await buildOrderPdf({
    number: order.order_number,
    createdAt: order.submitted_at ?? order.created_at,
    tz,
    patient: { name: `${m.first_name} ${m.last_name}`.trim(), dni: m.dni },
    lines,
    total: Number(order.total),
    plan,
    org: parseOrg((settings as { value?: unknown } | null)?.value),
    brand,
    logo,
    legalLogos: await loadLegalLogos(),
  });
  return { bytes, number: order.order_number };
}
