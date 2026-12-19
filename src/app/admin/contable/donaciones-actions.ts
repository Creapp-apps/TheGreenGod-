"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { channelFor, PAYMENT_METHODS, type MovementRow, type PaymentMethod } from "@/lib/finanzas/ledger";
import { ensureCategory } from "@/lib/finanzas/ledger-db";
import { isIsoDate, parseAmount } from "@/lib/finanzas/rules";
import { isValidDni, normalizeDni } from "@/lib/paciente/code";

const PAGE = "/admin/contable/donaciones";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DonationInput = {
  amount: string;
  accountId: string;
  occurredOn: string;
  method: PaymentMethod;
  donorMemberId?: string;
  donorName?: string;
  donorDniCuit?: string;
  campaign?: string;
};
export type DonationResult = { ok: true; id: string; receiptNumber: number } | { ok: false; error: string };
export type DonationRow = { id: string; receiptNumber: number; donorName: string; donorDniCuit: string | null; amount: number; campaign: string | null; createdAt: string };

/** Alta de una donación: ingreso en caja (origen «donacion») + la ficha de la donación con su número de recibo. */
export async function createDonation(input: DonationInput): Promise<DonationResult> {
  const me = await requirePermission("contabilidad");
  const db = getTenantDb(me.tenantId);
  const amount = parseAmount(input?.amount);
  if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
  if (!UUID.test(String(input.accountId))) return { ok: false, error: "Elegí la caja donde entró." };
  if (!isIsoDate(input.occurredOn)) return { ok: false, error: "Elegí una fecha." };
  if (!PAYMENT_METHODS.includes(input.method)) return { ok: false, error: "Elegí el medio de pago." };

  let donorName = String(input.donorName ?? "").trim().slice(0, 160);
  let donorDniCuit = String(input.donorDniCuit ?? "").trim().slice(0, 20) || null;
  let donorMemberId: string | null = null;
  if (input.donorMemberId) {
    if (!UUID.test(input.donorMemberId)) return { ok: false, error: "Socio inválido." };
    const { data: m } = await db.from("members").select("first_name,last_name,dni").eq("id", input.donorMemberId).maybeSingle();
    const mem = m as { first_name: string; last_name: string; dni: string } | null;
    if (!mem) return { ok: false, error: "No encontramos al socio." };
    donorMemberId = input.donorMemberId;
    donorName = `${mem.first_name} ${mem.last_name}`.trim();
    donorDniCuit = mem.dni;
  }
  // Cruce con socios: un DNI que ya es de un socio vincula la donación a su perfil.
  if (!donorMemberId && donorDniCuit && isValidDni(normalizeDni(donorDniCuit))) {
    const { data: byDni } = await db.from("members").select("id").eq("dni", normalizeDni(donorDniCuit)).maybeSingle();
    donorMemberId = (byDni as { id: string } | null)?.id ?? null;
  }
  if (donorName.length < 2) return { ok: false, error: "Indicá quién hizo la donación." };

  const { data: acc } = await db.from("finance_accounts").select("id,active,channel").eq("id", input.accountId).maybeSingle();
  if (!acc || (acc as { active?: boolean }).active === false) return { ok: false, error: "Esa caja no está disponible." };
  const accChannel = (acc as { channel?: string | null }).channel;
  if (accChannel && accChannel !== channelFor(input.method)) return { ok: false, error: "El medio de pago no corresponde a esa caja." };
  const cat = await ensureCategory(db, "ingreso", "Donaciones");
  if (!cat) return { ok: false, error: "No se pudo preparar la categoría de donaciones." };

  const donationId = randomUUID();
  const row: MovementRow = {
    account_id: input.accountId,
    kind: "ingreso",
    amount,
    category_id: cat.id,
    occurred_on: input.occurredOn,
    description: `Donación — ${donorName}`.slice(0, 300),
    member_id: donorMemberId,
    created_by: me.id,
    source_type: "donacion",
    source_id: donationId,
    payment_method: input.method,
    delivery_mode: null,
    received_by: me.id,
    channel: channelFor(input.method),
    province: null,
    locality: null,
    accounting_account_id: cat.accountingAccountId,
  };
  const { data: mov, error: movErr } = await db.from("finance_movements").insert(row as never).select("id");
  const movementId = (mov as { id: string }[] | null)?.[0]?.id;
  if (movErr || !movementId) {
    console.error("[donaciones] no se pudo registrar el ingreso", movErr?.code);
    return { ok: false, error: "No se pudo registrar la donación." };
  }

  // Número de recibo correlativo por ONG: si dos donaciones llegan juntas, el índice único obliga a reintentar con el siguiente.
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data: last } = await db.from("donations").select("receipt_number").order("receipt_number", { ascending: false }).limit(1).maybeSingle();
    const receiptNumber = ((last as { receipt_number: number } | null)?.receipt_number ?? 0) + 1;
    const { error } = await db.from("donations").insert({
      id: donationId,
      donor_member_id: donorMemberId,
      donor_name: donorName,
      donor_dni_cuit: donorDniCuit,
      amount,
      campaign: input.campaign?.trim().slice(0, 120) || null,
      receipt_number: receiptNumber,
      movement_id: movementId,
      created_by: me.id,
    } as never);
    if (!error) {
      revalidatePath(PAGE);
      revalidatePath("/admin/finanzas");
      return { ok: true, id: donationId, receiptNumber };
    }
    if (error.code !== "23505") break;
  }
  // La ficha no se pudo crear: el ingreso ya está en caja y no se borra, se devuelve con una reversa (con un reintento).
  console.error("[donaciones] no se pudo guardar la ficha; se revierte el ingreso");
  const rev = await ensureCategory(db, "egreso", "Devoluciones");
  const reversal = { ...row, kind: "egreso", category_id: rev?.id ?? null, source_type: "reversa", source_id: movementId, description: `Devolución — ${row.description}` };
  let reversed = false;
  for (let attempt = 0; attempt < 2 && !reversed; attempt++) {
    const { error } = await db.from("finance_movements").insert(reversal as never);
    reversed = !error || error.code === "23505";
  }
  if (!reversed) console.error("[donaciones] NO se pudo registrar la devolución del ingreso huérfano", movementId);
  return { ok: false, error: reversed ? "No se pudo registrar la donación." : "No se pudo registrar la donación y quedó un ingreso sin ficha en la caja: avisá a Tesorería." };
}

export async function listDonations(limit = 100): Promise<DonationRow[]> {
  const me = await requirePermission("contabilidad");
  const { data } = await getTenantDb(me.tenantId).from("donations").select("id,receipt_number,donor_name,donor_dni_cuit,amount,campaign,created_at").order("receipt_number", { ascending: false }).limit(limit);
  return ((data ?? []) as unknown as { id: string; receipt_number: number; donor_name: string; donor_dni_cuit: string | null; amount: number | string; campaign: string | null; created_at: string }[]).map((r) => ({
    id: r.id,
    receiptNumber: r.receipt_number,
    donorName: r.donor_name,
    donorDniCuit: r.donor_dni_cuit,
    amount: Number(r.amount),
    campaign: r.campaign,
    createdAt: r.created_at,
  }));
}
