import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { solicitudPapelRef } from "@/lib/asociacion/documentos";

/** ¿Hay solicitud de membresía y declaración jurada firmadas (online o en papel) en la solicitud de origen del socio? Solo lee; no arma PDFs. */
export async function getFirmasStatus(tenantId: string, leadId: string | null): Promise<{ dj: boolean; solicitud: boolean }> {
  if (!leadId) return { dj: false, solicitud: false };
  const db = getTenantDb(tenantId);
  const { data: lead } = await db.from("leads").select("dj_firma,dj_texto,documentos").eq("id", leadId).maybeSingle();
  const l = lead as { dj_firma?: unknown; dj_texto?: unknown; documentos?: unknown } | null;
  const papel = solicitudPapelRef(l?.documentos) !== null;
  const { data: sf } = await db.from("lead_firmas").select("firma,texto").eq("lead_id", leadId).eq("kind", "solicitud_alta").maybeSingle();
  const sfRow = sf as { firma?: unknown; texto?: unknown } | null;
  return { dj: Boolean(l?.dj_firma && l?.dj_texto) || papel, solicitud: Boolean(sfRow?.firma && sfRow?.texto) || papel };
}
