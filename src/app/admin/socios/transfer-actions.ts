"use server";

import { revalidatePath } from "next/cache";
import { getTenantDb } from "@/lib/tenant/db";
import { requirePermission } from "@/lib/auth/roles";
import { notifyPush } from "@/lib/push/send";
import { asTransferLog, delegatedAfter, isOpenCase, TRANSFER_MAX, type TransferEntry } from "@/lib/clinica/transfer";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TransferResult =
  | { ok: true; moved: number; failed: number; cases: number; appointments: number; appointmentsFailed: number }
  | { ok: false; error: "datos_invalidos" | "medico_invalido" | "demasiados" | "migracion_pendiente" | "error" };

/**
 * Traslada un lote de pacientes (socios) a otro médico. Solo Presidencia y Administración (`socios.editar`).
 * El médico anterior delega por completo: deja de ver al paciente. Lo ya escrito no cambia de autor.
 * Pasan al médico nuevo: el médico tratante, los trámites REPROCANN abiertos y los turnos futuros no cancelados.
 * Los turnos ya atendidos y los trámites cerrados quedan como historia del médico que los hizo.
 * No es transaccional (varias tablas) pero sí repetible: volver a correr el mismo traslado no duplica nada.
 */
export async function transferPatients(memberIds: unknown, toDoctorId: unknown): Promise<TransferResult> {
  const me = await requirePermission("socios.editar");
  if (!Array.isArray(memberIds) || memberIds.length === 0 || !memberIds.every((x) => typeof x === "string" && UUID.test(x))) return { ok: false, error: "datos_invalidos" };
  if (typeof toDoctorId !== "string" || !UUID.test(toDoctorId)) return { ok: false, error: "datos_invalidos" };
  const ids = [...new Set(memberIds as string[])];
  if (ids.length > TRANSFER_MAX) return { ok: false, error: "demasiados" };

  const db = getTenantDb(me.tenantId);
  // Solo médicos activos de ESTA ONG (el filtro por ONG lo pone getTenantDb).
  const { data: doctors } = await db.from("doctors").select("id,full_name,active");
  const names = new Map(((doctors ?? []) as { id: string; full_name: string; active: boolean }[]).map((d) => [d.id, d.full_name]));
  const target = ((doctors ?? []) as { id: string; active: boolean }[]).find((d) => d.id === toDoctorId);
  if (!target || !target.active) return { ok: false, error: "medico_invalido" };

  const { data: rows, error: readErr } = await db.from("members").select("id,contact_id,treating_doctor_id,delegated_doctor_ids,transfer_log").in("id", ids);
  if (readErr) return { ok: false, error: readErr.code === "42703" ? "migracion_pendiente" : "error" };
  const members = (rows ?? []) as { id: string; contact_id: string; treating_doctor_id: string | null; delegated_doctor_ids: string[] | null; transfer_log: unknown }[];
  if (members.length === 0) return { ok: false, error: "datos_invalidos" };
  const contactIds = members.map((m) => m.contact_id);

  // Quiénes ven hoy a cada paciente: por turnos y por trámites (el tratante se suma por socio).
  const seeing = new Map<string, Set<string>>();
  const see = (contactId: string, doctorId: string | null) => {
    if (!doctorId) return;
    const set = seeing.get(contactId) ?? new Set<string>();
    set.add(doctorId);
    seeing.set(contactId, set);
  };
  const [appts, cases] = await Promise.all([
    db.from("appointments").select("id,contact_id,doctor_id,status,starts_at").in("contact_id", contactIds),
    db.from("reprocann_cases").select("id,contact_id,doctor_id,status").in("contact_id", contactIds),
  ]);
  for (const a of (appts.data ?? []) as { contact_id: string; doctor_id: string | null }[]) see(a.contact_id, a.doctor_id);
  for (const c of (cases.data ?? []) as { contact_id: string; doctor_id: string | null }[]) see(c.contact_id, c.doctor_id);

  const now = new Date().toISOString();
  let moved = 0;
  let failed = 0;
  const movedContacts: string[] = [];
  for (const m of members) {
    see(m.contact_id, m.treating_doctor_id);
    // ya es de ese médico y nadie más lo ve: nada que mover
    if (m.treating_doctor_id === toDoctorId && [...(seeing.get(m.contact_id) ?? [])].every((d) => d === toDoctorId)) continue;
    const entry: TransferEntry = {
      at: now,
      by: me.id,
      by_name: me.full_name ?? null,
      from: m.treating_doctor_id,
      from_name: m.treating_doctor_id ? (names.get(m.treating_doctor_id) ?? null) : null,
      to: toDoctorId,
      to_name: names.get(toDoctorId) ?? null,
    };
    const { error } = await db
      .from("members")
      .update({
        treating_doctor_id: toDoctorId,
        delegated_doctor_ids: delegatedAfter(m.delegated_doctor_ids ?? [], seeing.get(m.contact_id) ?? [], toDoctorId),
        transfer_log: [...asTransferLog(m.transfer_log), entry],
      } as never)
      .eq("id", m.id);
    if (error) {
      failed++;
      if (error.code === "42703" && moved === 0) return { ok: false, error: "migracion_pendiente" };
    } else {
      moved++;
      movedContacts.push(m.contact_id);
    }
  }

  // Trámites abiertos y turnos futuros de quienes se trasladaron.
  const moveSet = new Set(movedContacts);
  const caseIds = ((cases.data ?? []) as { id: string; contact_id: string; doctor_id: string | null; status: string }[])
    .filter((c) => moveSet.has(c.contact_id) && c.doctor_id !== toDoctorId && isOpenCase(c.status))
    .map((c) => c.id);
  let casesMoved = 0;
  if (caseIds.length) {
    const { error } = await db.from("reprocann_cases").update({ doctor_id: toDoctorId }).in("id", caseIds);
    if (!error) casesMoved = caseIds.length;
  }
  const futureIds = ((appts.data ?? []) as { id: string; contact_id: string; doctor_id: string | null; status: string; starts_at: string }[])
    .filter((a) => moveSet.has(a.contact_id) && a.doctor_id !== toDoctorId && a.starts_at > now && (a.status === "confirmado" || a.status === "pendiente_pago"))
    .map((a) => a.id);
  let apptsMoved = 0;
  let apptsFailed = 0;
  // De a uno: un choque de horario en la agenda del médico nuevo no debe frenar al resto.
  for (const id of futureIds) {
    const { error } = await db.from("appointments").update({ doctor_id: toDoctorId }).eq("id", id);
    if (error) apptsFailed++;
    else apptsMoved++;
  }

  if (moved > 0) {
    await notifyPush(me.tenantId, "turno", { title: "Pacientes asignados", body: moved === 1 ? "Se te asignó 1 paciente." : `Se te asignaron ${moved} pacientes.`, url: "/admin/socios", tag: "traslado" }, { doctorId: toDoctorId });
  }
  revalidatePath("/admin/socios");
  revalidatePath("/admin/panel-medico");
  revalidatePath("/admin/expedientes");
  revalidatePath("/admin/turnos");
  return { ok: true, moved, failed, cases: casesMoved, appointments: apptsMoved, appointmentsFailed: apptsFailed };
}

/** Médicos y médico tratante de cada socio, para que la lista pueda filtrar y trasladar. Solo quien edita socios. */
export async function getTransferContext(): Promise<{ doctors: { id: string; full_name: string }[]; treating: Record<string, string | null> } | null> {
  const me = await requirePermission("socios.editar");
  const db = getTenantDb(me.tenantId);
  const [doctors, members] = await Promise.all([db.from("doctors").select("id,full_name,active").eq("active", true).order("full_name"), db.from("members").select("id,treating_doctor_id")]);
  if (members.error) return { doctors: ((doctors.data ?? []) as { id: string; full_name: string }[]).map((d) => ({ id: d.id, full_name: d.full_name })), treating: {} };
  return {
    doctors: ((doctors.data ?? []) as { id: string; full_name: string }[]).map((d) => ({ id: d.id, full_name: d.full_name })),
    treating: Object.fromEntries(((members.data ?? []) as { id: string; treating_doctor_id: string | null }[]).map((m) => [m.id, m.treating_doctor_id])),
  };
}
