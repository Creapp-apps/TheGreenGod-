"use server";

import { MEMBER_STATUSES_VISIBLE } from "@/lib/socios/types";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import type { Database } from "@/types/database.types";
import { getClubTz, monthStartUtc } from "@/lib/time/zone";
import {
  dispensationSchema,
  sumByUnit,
  type Dispensation,
  type DispensationInput,
  type Unit,
} from "@/lib/dispensario/dispensation";

type DispensationInsert = Database["public"]["Tables"]["dispensations"]["Insert"];

const COLS =
  "id,ticket_number,member_id,member_name,member_dni,strain_id,strain_name,product,quantity,unit,notes,dispensed_at,dispensed_by,voided_at,void_reason";

export type MemberHit = { id: string; name: string; dni: string; status: "activo" | "inactivo" | "en_alta" };
export type MemberSummary = { month: Partial<Record<Unit, number>>; total: Partial<Record<Unit, number>>; count: number; last: string | null };

// Permiso de rol ANTES de tocar la base (getTenantDb no mira el rol: antes lo frenaba también la RLS con
// can_front_office/staff de 0025/0029). La ONG sale de la sesión verificada.
async function dispDb() {
  const me = await requirePermission("dispensario");
  return { db: getTenantDb(me.tenantId), userId: me.id };
}

export async function searchMembers(q: string): Promise<MemberHit[]> {
  const { db } = await dispDb();
  const term = q.replace(/[,()%*"\\_]/g, " ").trim();
  if (term.length < 2) return [];
  const { data } = await db
    .from("members")
    .select("id,first_name,last_name,dni,status")
    .in("status", [...MEMBER_STATUSES_VISIBLE])
    .or(`first_name.ilike.*${term}*,last_name.ilike.*${term}*,dni.ilike.*${term}*`)
    .order("last_name")
    .limit(8);
  return ((data ?? []) as { id: string; first_name: string; last_name: string; dni: string; status: "activo" | "inactivo" | "en_alta" }[]).map((m) => ({
    id: m.id,
    name: `${m.first_name} ${m.last_name}`.trim(),
    dni: m.dni,
    status: m.status,
  }));
}

/** Lo dispensado al socio: este mes y en total (sin anuladas). */
export async function getMemberSummary(memberId: string): Promise<MemberSummary> {
  const { db } = await dispDb();
  const tz = await getClubTz();
  const { data } = await db
    .from("dispensations")
    .select("quantity,unit,dispensed_at,voided_at")
    .eq("member_id", memberId)
    .order("dispensed_at", { ascending: false })
    .limit(2000);
  const rows = (data ?? []) as { quantity: number; unit: Unit; dispensed_at: string; voided_at: string | null }[];
  const from = (await monthStartUtc(new Date(), tz)).getTime();
  const active = rows.filter((r) => !r.voided_at);
  return {
    month: sumByUnit(rows.filter((r) => Date.parse(r.dispensed_at) >= from)),
    total: sumByUnit(rows),
    count: active.length,
    last: active[0]?.dispensed_at ?? null,
  };
}

export async function listStrainOptions(): Promise<{ id: string; name: string }[]> {
  const { db } = await dispDb();
  const { data } = await db.from("strains").select("id,name").order("name");
  return (data ?? []) as { id: string; name: string }[];
}

export async function listDispensations(opts: { memberId?: string; limit?: number } = {}): Promise<Dispensation[]> {
  const { db } = await dispDb();
  let q = db.from("dispensations").select(COLS);
  if (opts.memberId) q = q.eq("member_id", opts.memberId);
  const { data, error } = await q.order("dispensed_at", { ascending: false }).limit(opts.limit ?? 100);
  if (error) console.error("[dispensario] listDispensations falló", error);
  return ((data ?? []) as Dispensation[]).map((r) => ({ ...r, quantity: Number(r.quantity) }));
}

export async function createDispensation(
  input: DispensationInput,
): Promise<{ ok: boolean; id?: string; ticket?: number; error?: string; fieldErrors?: Record<string, string> }> {
  const { db, userId } = await dispDb();
  const parsed = dispensationSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) {
      const k = String(i.path[0] ?? "");
      if (k && !fieldErrors[k]) fieldErrors[k] = i.message;
    }
    return { ok: false, error: "datos_invalidos", fieldErrors };
  }
  const v = parsed.data;

  const { data: member } = await db.from("members").select("id,first_name,last_name,dni,status").eq("id", v.member_id).maybeSingle();
  if (!member) return { ok: false, error: "socio_no_encontrado" };
  const m = member as { first_name: string; last_name: string; dni: string; status: string };
  if (m.status !== "activo") return { ok: false, error: "socio_inactivo" };

  let strainName = v.custom_name ?? "";
  if (v.strain_id) {
    const { data: s } = await db.from("strains").select("name").eq("id", v.strain_id).maybeSingle();
    if (!s) return { ok: false, error: "genetica_no_encontrada" };
    strainName = (s as { name: string }).name;
  }

  // columnas chequeadas contra el tipo generado; ticket_number lo pone el trigger assign_ticket_number
  const insertRow: Omit<DispensationInsert, "ticket_number"> = {
    member_id: v.member_id,
    member_name: `${m.first_name} ${m.last_name}`.trim(),
    member_dni: m.dni,
    strain_id: v.strain_id,
    strain_name: strainName,
    product: v.product,
    quantity: v.quantity,
    unit: v.unit,
    notes: v.notes,
    dispensed_by: userId,
  };
  const { data, error } = await db
    .from("dispensations")
    .insert(insertRow as DispensationInsert)
    .select("id,ticket_number")
    .single();
  if (error || !data) {
    console.error("[dispensario] createDispensation falló", error);
    return { ok: false, error: "error_guardar" };
  }
  revalidatePath("/admin/dispensario");
  const row = data as { id: string; ticket_number: number };
  return { ok: true, id: row.id, ticket: row.ticket_number };
}

/** Una dispensa no se borra: se anula, con motivo, y el comprobante queda marcado. */
export async function voidDispensation(id: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const { db } = await dispDb();
  const why = reason.trim();
  if (why.length < 3) return { ok: false, error: "motivo_requerido" };
  const { data, error } = await db
    .from("dispensations")
    .update({ voided_at: new Date().toISOString(), void_reason: why.slice(0, 300) })
    .eq("id", id)
    .is("voided_at", null)
    .select("id");
  if (error) return { ok: false, error: "error_guardar" };
  if (!data?.length) return { ok: false, error: "no_encontrado" };
  revalidatePath("/admin/dispensario");
  return { ok: true };
}
