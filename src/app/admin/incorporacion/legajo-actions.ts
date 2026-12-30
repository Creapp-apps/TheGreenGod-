"use server";

import { loadOrg } from "@/lib/asociacion/submit";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { createServerClient } from "@/lib/supabase/server";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { convertLeadToMember, finalizeConversion } from "@/app/admin/socios/convert-actions";
import type { MemberInput } from "@/app/admin/socios/actions";
import { parseLegajo } from "@/lib/socios/legajo";
import { solicitudPapelRef } from "@/lib/asociacion/documentos";
import { edadDesdeIso } from "@/lib/publico/schemas";
import { parseFiles } from "@/lib/socios/member-extras";
import { legajoRequisitos } from "@/lib/socios/legajo-estado";
import { isIsoDate, parseAmount } from "@/lib/finanzas/rules";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";

// Legajo previo al alta (spec 2026-12-14-incorporacion-legajo-previo): armar, enviar, confirmar y cobrar el canon desde la
// tarjeta de Incorporación. La persona es `en_legajo` hasta que se registra el canon; ahí pasa a socio activo.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = "/admin/incorporacion";
const CANON_CATEGORY = "Alta de socio";

type CardRow = { id: string; lead_id: string; member_id: string | null; legajo_sent_at: string | null; legajo_confirmed_at: string | null };

async function loadCard(db: TenantDb, cardId: string): Promise<CardRow | null> {
  if (!UUID.test(cardId)) return null;
  const { data } = await db.from("member_onboarding").select("id,lead_id,member_id,legajo_sent_at,legajo_confirmed_at").eq("id", cardId).maybeSingle();
  return (data as CardRow | null) ?? null;
}

export type ArmarResult = { ok: boolean; memberId?: string; error?: string; alreadyConverted?: boolean };

/** «Armar legajo»: crea a la persona como `en_legajo` (o reabre la que ya existe) con los datos que se le pasan. */
export async function armarLegajo(cardId: string, input: MemberInput): Promise<ArmarResult> {
  const { tenantId } = await requirePermission("socios.editar");
  const card = await loadCard(getTenantDb(tenantId), cardId);
  if (!card) return { ok: false, error: "tarjeta_inexistente" };
  if (card.member_id) return { ok: true, memberId: card.member_id, alreadyConverted: true };
  const res = await convertLeadToMember(card.lead_id, input, "legajo");
  if (res.ok) await completarSolicitud(getTenantDb(tenantId), card.lead_id, input);
  revalidatePath(PAGE);
  return res;
}

/**
 * Lo que el equipo cargó al armar el legajo (o leyó la IA del DNI) vuelve a la solicitud, solo donde estaba vacío: así las firmas
 * online (declaración jurada, solicitud) se arman con esos datos aun sin formulario web ni chat. Mejor esfuerzo.
 */
async function completarSolicitud(db: TenantDb, leadId: string, input: MemberInput): Promise<void> {
  try {
    const { data } = await db.from("leads").select("dni,edad,fecha_nacimiento,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico").eq("id", leadId).maybeSingle();
    if (!data) return;
    const cur = data as unknown as Record<string, unknown>;
    const l = parseLegajo(input.legajo);
    const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const birth = t(input.birth_date);
    const want: Record<string, string | number> = {
      dni: t(input.dni),
      fecha_nacimiento: birth,
      edad: birth && isIsoDate(birth) ? edadDesdeIso(birth) : "",
      domicilio: [t(l.calle), t(l.altura)].filter(Boolean).join(" "),
      localidad: t(l.localidad),
      provincia: t(input.province),
      medico_tratante: t(l.medico),
      medico_matricula: t(l.matricula),
      diagnostico: t(l.diagnostico),
    };
    const patch: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(want)) {
      const empty = cur[k] === null || cur[k] === undefined || String(cur[k]).trim() === "";
      if (empty && v !== "") patch[k] = v;
    }
    if (Object.keys(patch).length) await db.from("leads").update(patch as never).eq("id", leadId);
  } catch {
    console.error("[incorporacion] no se pudo completar la solicitud con los datos del legajo");
  }
}

export type LegajoEstado = {
  memberId: string | null;
  checklist: ReturnType<typeof legajoRequisitos> | null;
  sentAt: string | null;
  confirmedAt: string | null;
};

export async function getLegajoEstado(cardId: string): Promise<LegajoEstado> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);
  const card = await loadCard(db, cardId);
  const empty: LegajoEstado = { memberId: null, checklist: null, sentAt: null, confirmedAt: null };
  if (!card) return empty;
  if (!card.member_id) return { ...empty, sentAt: card.legajo_sent_at, confirmedAt: card.legajo_confirmed_at };
  const [{ data: m }, { data: lead }, { data: solicitud }] = await Promise.all([
    db.from("members").select("first_name,last_name,dni,birth_date,address,legajo,files").eq("id", card.member_id).maybeSingle(),
    db.from("leads").select("dj_firmada_at,documentos").eq("id", card.lead_id).maybeSingle(),
    db.from("lead_firmas").select("firmada_at").eq("lead_id", card.lead_id).eq("kind", "solicitud_alta").maybeSingle(),
  ]);
  const mem = m as { first_name: string; last_name: string; dni: string | null; birth_date: string | null; address: string | null; legajo: unknown; files: unknown } | null;
  if (!mem) return { ...empty, memberId: card.member_id };
  const papel = solicitudPapelRef((lead as { documentos?: unknown } | null)?.documentos) !== null;
  const org = await loadOrg(db);
  const checklist = legajoRequisitos({
    legajo: parseLegajo(mem.legajo),
    files: parseFiles(mem.files),
    member: { dni: mem.dni, first_name: mem.first_name, last_name: mem.last_name, birth_date: mem.birth_date, address: mem.address },
    // La hoja firmada en papel (foto/PDF) cubre la declaración jurada y la solicitud.
    djFirmada: !!(lead as { dj_firmada_at: string | null } | null)?.dj_firmada_at || papel,
    solicitudFirmada: !!solicitud || papel,
    cultivoOng: org.cultivo_address,
  });
  return { memberId: card.member_id, checklist, sentAt: card.legajo_sent_at, confirmedAt: card.legajo_confirmed_at };
}

async function stamp(cardId: string, column: "legajo_sent_at" | "legajo_confirmed_at"): Promise<{ ok: boolean }> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return { ok: false };
  const { error } = await getTenantDb(tenantId).from("member_onboarding").update({ [column]: new Date().toISOString() } as never).eq("id", cardId);
  if (error) {
    console.error(`[incorporacion] ${column} falló`, error);
    return { ok: false };
  }
  revalidatePath(PAGE);
  return { ok: true };
}

export async function marcarLegajoEnviado(cardId: string): Promise<{ ok: boolean }> {
  return stamp(cardId, "legajo_sent_at");
}

export async function confirmarLegajo(cardId: string): Promise<{ ok: boolean }> {
  return stamp(cardId, "legajo_confirmed_at");
}

export type CanonInput = {
  account_id: string;
  amount: string;
  paid_on: string;
  sinConfirmar?: boolean;
  /** false = dar de alta sin registrar el pago (el canon se cobra más adelante). Por defecto se registra. */
  registrar?: boolean;
};

/**
 * «Canon pagado»: ingreso en Caja (categoría de sistema «Alta de socio») y, recién si entró, el alta del socio.
 * Sin legajo confirmado pide el aval explícito (`sinConfirmar`). Si la persona ya es socia no registra otro ingreso.
 */
export async function registrarCanonPagado(cardId: string, pago: CanonInput, tipo: "socio" | "paciente" = "socio"): Promise<{ ok: boolean; error?: string }> {
  const res = await registrarCanon(cardId, pago);
  // Tipo de miembro (migración 0094): socio o paciente. Sin la columna todavía, queda como socio y no falla el alta.
  if (res.ok && tipo === "paciente") {
    try {
      const { tenantId } = await requirePermission("socios.editar");
      const db = getTenantDb(tenantId);
      const card = await loadCard(db, cardId);
      if (card?.member_id) await db.from("members").update({ member_type: "paciente" } as never).eq("id", card.member_id);
      revalidatePath("/admin/pacientes");
    } catch {
      console.error("[incorporacion] no se pudo marcar al miembro como paciente");
    }
  }
  return res;
}

async function registrarCanon(cardId: string, pago: CanonInput): Promise<{ ok: boolean; error?: string }> {
  const { tenantId, id: userId } = await requirePermission("socios.editar");
  await requirePermission("finanzas");
  const db = getTenantDb(tenantId);
  const card = await loadCard(db, cardId);
  if (!card) return { ok: false, error: "tarjeta_inexistente" };
  if (!card.member_id) return { ok: false, error: "sin_legajo" };
  const { data: m } = await db.from("members").select("id,status,first_name,last_name").eq("id", card.member_id).maybeSingle();
  const member = m as { id: string; status: string; first_name?: string; last_name?: string } | null;
  if (!member) return { ok: false, error: "sin_legajo" };
  if (member.status === "activo") return { ok: true };
  // Sin verificaciones: darlo de alta es decisión de la ONG (el legajo confirmado y el canon pueden quedar para después).

  const registrar = pago.registrar !== false;
  const amount = registrar ? parseAmount(pago.amount) : null;
  if (registrar) {
    if (amount === null) return { ok: false, error: "Ingresá un monto mayor a cero." };
    if (!UUID.test(pago.account_id)) return { ok: false, error: "Elegí una caja." };
    if (!isIsoDate(pago.paid_on)) return { ok: false, error: "Elegí la fecha de pago." };
  }

  // El cupo se mira ANTES de cobrar: si no hay lugar, no queda un ingreso suelto que un reintento duplicaría.
  try {
    await assertQuota(tenantId, "members");
  } catch (e) {
    if (e instanceof QuotaError) return { ok: false, error: e.code };
    throw e;
  }

  // Alta sin pago: la persona queda como socia y el canon se cobra después (no hay ingreso en Caja).
  if (!registrar) {
    const fin = await finalizeConversion(card.lead_id, card.member_id);
    revalidatePath(PAGE);
    return fin;
  }

  const categoryId = await ensureCanonCategory(db);
  if (!categoryId) return { ok: false, error: "No se pudo preparar la categoría de la caja." };
  // Reintento tras un fallo posterior al cobro: si el canon ya está en Caja no se vuelve a registrar.
  const { data: yaCobrado } = await db.from("finance_movements").select("id").eq("member_id", card.member_id).eq("category_id", categoryId).limit(1).maybeSingle();
  if (yaCobrado) {
    const fin = await finalizeConversion(card.lead_id, card.member_id);
    revalidatePath(PAGE);
    return fin;
  }
  const nombre = `${member.first_name ?? ""} ${member.last_name ?? ""}`.trim();
  const { error } = await db.from("finance_movements").insert({
    account_id: pago.account_id,
    kind: "ingreso",
    amount,
    category_id: categoryId,
    occurred_on: pago.paid_on,
    description: nombre ? `Canon de ONG — ${nombre}` : "Canon de ONG",
    member_id: card.member_id,
    // Origen del movimiento: un canon por socio (el índice único evita cobrarlo dos veces).
    source_type: "canon",
    source_id: card.member_id,
    created_by: userId,
  } as never);
  if (error) {
    console.error("[incorporacion] canon: ingreso en Caja falló", error);
    return { ok: false, error: "No se pudo registrar el ingreso en Caja." };
  }
  const fin = await finalizeConversion(card.lead_id, card.member_id);
  revalidatePath("/admin/finanzas");
  revalidatePath(PAGE);
  return fin;
}

async function ensureCanonCategory(db: TenantDb): Promise<string | null> {
  const find = async () => {
    const { data } = await db.from("finance_categories").select("id").eq("kind", "ingreso").eq("name", CANON_CATEGORY).maybeSingle();
    return (data as { id: string } | null)?.id ?? null;
  };
  const existing = await find();
  if (existing) return existing;
  // tenant_service solo lee las categorías: crear la de sistema va por la sesión (RLS can_finance(), como las RPC de Finanzas).
  const session = await createServerClient();
  const { error } = await session.from("finance_categories").insert({ name: CANON_CATEGORY, kind: "ingreso", system: true } as never);
  if (error) console.error("[incorporacion] canon: no se pudo crear la categoría", error);
  return find();
}
