"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { requirePermission } from "@/lib/auth/roles";
import { parseIntake, type Intake } from "@/lib/turnos/intake";
import type { Consultation } from "@/lib/turnos/consultation";
import type { PaymentProofCheck } from "@/lib/turnos/payment-proof";
import { convertLeadToMember } from "../socios/convert-actions";
import type { MemberInput } from "../socios/actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Embed<T> = T | T[] | null;
const one = <T,>(v: Embed<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export type AltaFile = {
  id: string;
  patient: string;
  phone: string | null;
  email: string | null;
  doctor: string;
  leadId: string | null;
  /** Etapas del recorrido, con su hora cuando se conoce. */
  bookedAt: string;
  startsAt: string;
  proof: { check: PaymentProofCheck | null } | null;
  consultation: Consultation | null;
  intake: Intake | null;
  memberId: string | null;
};

/** Todo el recorrido del paciente hasta «listo para el alta»: reserva, pago, confirmación, consulta y la ficha que completó. */
export async function getAltaFile(appointmentId: string): Promise<AltaFile | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (typeof appointmentId !== "string" || !UUID.test(appointmentId)) return null;
  const db = getTenantDb(tenantId);
  const { data } = await db
    .from("appointments")
    .select("id,created_at,starts_at,lead_id,contact_id,payment_proof,intake,consultation,doctors(full_name),contacts(display_name,phone,email)")
    .eq("id", appointmentId)
    .maybeSingle();
  const a = data as unknown as {
    id: string;
    created_at: string;
    starts_at: string;
    lead_id: string | null;
    contact_id: string;
    payment_proof: { check?: PaymentProofCheck } | null;
    intake: Intake | null;
    consultation: Consultation | null;
    doctors: Embed<{ full_name: string }>;
    contacts: Embed<{ display_name: string | null; phone: string | null; email: string | null }>;
  } | null;
  if (!a) return null;
  const { data: m } = await db.from("members").select("id").eq("contact_id", a.contact_id).maybeSingle();
  const c = one(a.contacts);
  return {
    id: a.id,
    patient: c?.display_name || "Sin nombre",
    phone: a.intake?.values?.whatsapp || c?.phone || null,
    email: a.intake?.values?.email || c?.email || null,
    doctor: one(a.doctors)?.full_name ?? "—",
    leadId: a.lead_id,
    bookedAt: a.created_at,
    startsAt: a.starts_at,
    proof: a.payment_proof ? { check: a.payment_proof.check ?? null } : null,
    consultation: a.consultation,
    intake: a.intake,
    memberId: (m as { id: string } | null)?.id ?? null,
  };
}

export type AssociateResult = { ok: true; memberId: string } | { ok: false; error: string };

/** «Nombre Apellido» → nombre y apellido: el apellido es la última palabra (se corrige después en la ficha del socio). */
function splitFullName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { first: parts[0] ?? "", last: parts[0] ?? "" };
  return { first: parts.slice(0, -1).join(" "), last: parts[parts.length - 1] };
}

/**
 * «Asociar a ONG»: da de alta como socio a la persona de este turno con los datos que ella misma completó. Reusa la conversión
 * de lead a socio (cupo del plan, tarjeta de incorporación, volcado de la ficha y de la consulta a la admisión clínica).
 */
export async function associateToOng(appointmentId: string): Promise<AssociateResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (typeof appointmentId !== "string" || !UUID.test(appointmentId)) return { ok: false, error: "no_encontrado" };
  const db = getTenantDb(tenantId);
  const { data } = await db.from("appointments").select("contact_id,intake,contacts(display_name,phone,email)").eq("id", appointmentId).maybeSingle();
  const a = data as unknown as { contact_id: string; intake: Intake | null; contacts: Embed<{ display_name: string | null; phone: string | null; email: string | null }> } | null;
  if (!a) return { ok: false, error: "no_encontrado" };
  // El turno no guarda su solicitud (se crea después, a propósito): se busca la de esa persona y, si no hay, se crea.
  const { data: lead } = await db.from("leads").select("id").eq("contact_id", a.contact_id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  let leadId = (lead as { id: string } | null)?.id ?? null;
  if (!leadId) {
    const { data: created, error: leadErr } = await db.from("leads").insert({ contact_id: a.contact_id, channel_source: "web", notes: "Solicitud de turno" }).select("id").single();
    if (leadErr) return { ok: false, error: "error" };
    leadId = (created as { id: string }).id;
  }
  const intake = a.intake ? parseIntake({ consent: true, values: a.intake.values }) : null;
  const v = intake?.values ?? {};
  const c = one(a.contacts);
  const { first, last } = splitFullName(v.nombre || c?.display_name || "");
  if (!first || !v.dni) return { ok: false, error: "faltan_datos" };
  const address = [v.domicilio, v.localidad, v.cp ? `CP ${v.cp}` : ""].filter(Boolean).join(", ");
  const input: MemberInput = {
    first_name: first,
    last_name: last,
    dni: v.dni,
    birth_date: /^\d{4}-\d{2}-\d{2}$/.test(v.nacimiento ?? "") ? v.nacimiento : null,
    address: address || null,
    province: v.provincia || null,
    phone: v.whatsapp || c?.phone || null,
    email: v.email || c?.email || null,
    cultivation_active: false,
  };
  const r = await convertLeadToMember(leadId, input);
  if (!r.ok || !r.memberId) return { ok: false, error: r.error ?? "error" };
  revalidatePath("/admin");
  revalidatePath("/admin/socios");
  return { ok: true, memberId: r.memberId };
}
