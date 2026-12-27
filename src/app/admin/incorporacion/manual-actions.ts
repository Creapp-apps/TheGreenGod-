"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { NOMBRE_PENDIENTE } from "@/lib/incorporacion/manual";
import { edadDesdeIso } from "@/lib/publico/schemas";
import { buildRequestData, REQUEST_LEAD_COLUMNS_BASE, type CardRequestData, type RequestLeadRow } from "@/lib/incorporacion/request-data";

// «+ Nuevo socio»: una persona que el equipo carga a mano entra por el mismo camino que las demás (tarjeta de Incorporación →
// documentos → Armar legajo → firmas → Canon pagado). No hay chat: el contacto y la solicitud (lead) se crean acá, sin datos, y se
// completan subiendo los documentos (la IA los lee, incluido el nombre del DNI).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BorradorManual = { ok: true; cardId: string; leadId: string; reutilizada: boolean } | { ok: false; error: "error" };

/**
 * Empieza una carga manual. Si ya hay una tarjeta manual sin nombre y sin documentos (alguien empezó y no siguió), se reutiliza
 * en vez de dejar otra vacía en el tablero.
 */
export async function empezarCargaManual(): Promise<BorradorManual> {
  const { tenantId } = await requirePermission("socios.editar");
  const db = getTenantDb(tenantId);

  const { data: panel } = await db
    .from("leads")
    .select("id,dni,documentos,consentimiento_doc,contacts(display_name)")
    .eq("channel_source", "panel")
    .limit(50);
  type Row = { id: string; dni: string | null; documentos: unknown; consentimiento_doc: unknown; contacts: { display_name: string | null } | null };
  const rows = (panel ?? []) as unknown as Row[];
  if (rows.length) {
    const { data: cards } = await db.from("member_onboarding").select("id,lead_id,step,member_id").in("lead_id", rows.map((r) => r.id)).eq("step", "en_proceso");
    const byLead = new Map(((cards ?? []) as { id: string; lead_id: string; member_id: string | null }[]).map((c) => [c.lead_id, c]));
    for (const r of rows) {
      const card = byLead.get(r.id);
      const sinDocs = !r.consentimiento_doc && !(r.documentos && typeof r.documentos === "object" && Object.keys(r.documentos as object).length);
      if (card && !card.member_id && !r.dni && sinDocs && (r.contacts?.display_name ?? NOMBRE_PENDIENTE) === NOMBRE_PENDIENTE) {
        return { ok: true, cardId: card.id, leadId: r.id, reutilizada: true };
      }
    }
  }

  const { data: contact, error: ce } = await db.from("contacts").insert({ display_name: NOMBRE_PENDIENTE } as never).select("id").single();
  const contactId = (contact as { id: string } | null)?.id;
  if (ce || !contactId) {
    console.error("[incorporacion] carga manual: no se pudo crear el contacto", ce);
    return { ok: false, error: "error" };
  }
  const { data: lead, error: le } = await db.from("leads").insert({ contact_id: contactId, channel_source: "panel" } as never).select("id").single();
  const leadId = (lead as { id: string } | null)?.id;
  if (le || !leadId) {
    console.error("[incorporacion] carga manual: no se pudo crear la solicitud", le);
    await db.from("contacts").delete().eq("id", contactId);
    return { ok: false, error: "error" };
  }
  const { data: card, error: oe } = await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_proceso", step_changed_at: new Date().toISOString() } as never).select("id").single();
  const cardId = (card as { id: string } | null)?.id;
  if (oe || !cardId) {
    console.error("[incorporacion] carga manual: no se pudo crear la tarjeta", oe);
    await db.from("leads").delete().eq("id", leadId);
    await db.from("contacts").delete().eq("id", contactId);
    return { ok: false, error: "error" };
  }
  revalidatePath("/admin/incorporacion");
  revalidatePath("/admin/leads");
  return { ok: true, cardId, leadId, reutilizada: false };
}

export type DatosManual = {
  nombre: string; dni: string; fecha_nacimiento: string; telefono: string; email: string; codigo_vinculacion: string;
  domicilio: string; localidad: string; provincia: string; medico_tratante: string; medico_matricula: string; diagnostico: string;
};

const str = (x: unknown) => (x === null || x === undefined ? "" : String(x).trim());

function valoresDe(lead: RequestLeadRow): DatosManual {
  const n = str(lead.contacts?.display_name);
  return {
    nombre: n === NOMBRE_PENDIENTE ? "" : n, dni: str(lead.dni), fecha_nacimiento: str(lead.fecha_nacimiento), telefono: str(lead.contacts?.phone),
    email: str(lead.contacts?.email), codigo_vinculacion: str(lead.codigo_vinculacion), domicilio: str(lead.domicilio), localidad: str(lead.localidad),
    provincia: str(lead.provincia), medico_tratante: str(lead.medico_tratante), medico_matricula: str(lead.medico_matricula), diagnostico: str(lead.diagnostico),
  };
}

/** Documentos de la carga manual (siempre devuelve la lista, aunque la ficha esté vacía), los datos leídos hasta ahora y las notas. */
export async function getCargaManual(cardId: string): Promise<{ data: CardRequestData; nombre: string | null; valores: DatosManual; notas: string } | null> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return null;
  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id,notes").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string } | null)?.lead_id;
  if (!leadId) return null;
  let r = await db.from("leads").select(`${REQUEST_LEAD_COLUMNS_BASE},documentos`).eq("id", leadId).maybeSingle();
  if (r.error) r = await db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE).eq("id", leadId).maybeSingle();
  if (!r.data) return null;
  const { data: firmada } = await db.from("lead_firmas").select("id").eq("lead_id", leadId).eq("kind", "solicitud_alta").maybeSingle();
  const lead = r.data as unknown as RequestLeadRow;
  const data = buildRequestData(leadId, lead, { solicitudFirmada: !!firmada, forzar: true });
  if (!data) return null;
  const valores = valoresDe(lead);
  return { data, nombre: valores.nombre || null, valores, notas: str((card as { notes: string | null }).notes) };
}

/**
 * Guarda a mano los datos de la persona (lo que la IA no pudo leer o leyó mal). Reemplaza lo que haya: quien edita ve los valores
 * que cargó la IA y los corrige. La edad se recalcula desde la fecha de nacimiento.
 */
export async function guardarDatosManual(cardId: string, v: DatosManual): Promise<{ ok: true } | { ok: false; error: string }> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return { ok: false, error: "No encontramos la ficha." };
  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string } | null)?.lead_id;
  if (!leadId) return { ok: false, error: "No encontramos la ficha." };
  const { data: lead } = await db.from("leads").select("contact_id").eq("id", leadId).maybeSingle();
  const contactId = (lead as { contact_id: string | null } | null)?.contact_id;

  const fecha = str(v.fecha_nacimiento);
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { ok: false, error: "La fecha de nacimiento no es válida." };
  const email = str(v.email);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "El email no es válido." };
  const dni = str(v.dni).replace(/\D/g, "");
  if (str(v.dni) && (dni.length < 7 || dni.length > 9)) return { ok: false, error: "El DNI debe tener entre 7 y 9 números." };
  const cut = (x: string, n: number) => str(x).slice(0, n) || null;

  const { error: le } = await db.from("leads").update({
    dni: dni || null, fecha_nacimiento: fecha || null, edad: fecha ? edadDesdeIso(fecha) : null, codigo_vinculacion: cut(v.codigo_vinculacion, 13),
    domicilio: cut(v.domicilio, 160), localidad: cut(v.localidad, 80), provincia: cut(v.provincia, 80),
    medico_tratante: cut(v.medico_tratante, 120), medico_matricula: cut(v.medico_matricula, 40), diagnostico: cut(v.diagnostico, 600),
  } as never).eq("id", leadId);
  if (le) {
    console.error("[incorporacion] carga manual: no se pudieron guardar los datos", le);
    return { ok: false, error: "No pudimos guardar los datos." };
  }
  if (contactId) {
    const nombre = str(v.nombre).replace(/\s+/g, " ").slice(0, 120);
    const patch: Record<string, string | null> = { display_name: nombre || NOMBRE_PENDIENTE, email: email || null };
    const tel = str(v.telefono).replace(/\D/g, "");
    patch.phone = tel || null;
    const { error: ce } = await db.from("contacts").update(patch as never).eq("id", contactId);
    if (ce) {
      console.error("[incorporacion] carga manual: no se pudo guardar el contacto", ce);
      return { ok: false, error: "No pudimos guardar el nombre, teléfono o email (¿ya existe otra persona con ese teléfono o email?)." };
    }
  }
  revalidatePath("/admin/incorporacion");
  return { ok: true };
}
