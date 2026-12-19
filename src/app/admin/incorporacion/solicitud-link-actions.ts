"use server";

import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantSiteBase } from "@/lib/platform/tenants";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildSolicitudAlta } from "@/lib/asociacion/solicitud-alta";
import { createSolicitudLink, solicitudMensaje } from "@/lib/asociacion/solicitud-link";
import { loadOrg, toPatient } from "@/lib/asociacion/submit";
import { draftFromLead } from "@/lib/incorporacion/lead-draft";
import { REQUEST_LEAD_COLUMNS_BASE, type RequestLeadRow } from "@/lib/incorporacion/request-data";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HORAS = 48;

export type SolicitudLinkResult =
  | { ok: true; url: string; code: string; expiresAt: string; mensaje: string }
  | { ok: false; error: "no_encontrada" | "ya_firmada" | "datos_incompletos" | "org_incompleta" | "sin_enlace" };

/**
 * «Generarla online»: enlace privado, con código de ingreso, para que una persona que ya tiene trámite firme la nota de solicitud de
 * asociación (sirve para los que se anotaron antes de que fuera obligatoria). El código se muestra solo ahora. Cada enlace nuevo
 * convive con los anteriores hasta que vencen o la solicitud queda firmada.
 */
export async function generarSolicitudOnline(cardId: string): Promise<SolicitudLinkResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return { ok: false, error: "no_encontrada" };
  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string } | null)?.lead_id;
  if (!leadId) return { ok: false, error: "no_encontrada" };
  const { data: lead } = await db.from("leads").select(REQUEST_LEAD_COLUMNS_BASE).eq("id", leadId).maybeSingle();
  if (!lead) return { ok: false, error: "no_encontrada" };
  const { data: firmada } = await db.from("lead_firmas").select("id").eq("lead_id", leadId).eq("kind", "solicitud_alta").maybeSingle();
  if (firmada) return { ok: false, error: "ya_firmada" };

  const datos = draftToAsociacionDatos(draftFromLead({}, lead as unknown as RequestLeadRow));
  if (!datos) return { ok: false, error: "datos_incompletos" };
  if (!buildSolicitudAlta(toPatient(datos), await loadOrg(db), new Date()).ok) return { ok: false, error: "org_incompleta" };
  const siteBase = await getTenantSiteBase(tenantId);
  if (!siteBase) return { ok: false, error: "sin_enlace" };

  const link = createSolicitudLink(tenantId, leadId);
  const url = `${siteBase}/asociarme/solicitud/${link.token}`;
  return { ok: true, url, code: link.code, expiresAt: link.expiresAt.toISOString(), mensaje: solicitudMensaje({ nombre: datos.nombre, url, code: link.code, horas: HORAS }) };
}
