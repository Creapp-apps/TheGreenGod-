"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { cleanProofName, pdfHasActiveContent, PROOF_BUCKET, PROOF_MAX_BYTES, sniffProof } from "@/lib/turnos/payment-proof";
import { docDir, isDocKind, SOLICITUD_PAPEL_KEY, type DocKind } from "@/lib/asociacion/documentos";
import { esNombrePendiente } from "@/lib/incorporacion/manual";
import { loadLeadRow, reviewDoc } from "@/lib/incorporacion/doc-review";
import { FIELD_LABEL, type DocAnalisis, type LeadPatch } from "@/lib/incorporacion/doc-analysis";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = "/admin/incorporacion";

export type UploadDocResult =
  | { ok: true; name: string; analisis: DocAnalisis; completados: string[]; /** Otro lugar que quedó cubierto por el mismo archivo (frente y dorso juntos). */ tambien?: DocKind }
  | { ok: false; error: "no_permitido" | "archivo_invalido" | "archivo_grande" | "tipo_no_permitido" | "solicitud" | "error" };


/**
 * El equipo sube un documento de la persona (p. ej. lo mandó por WhatsApp). Se guarda como si lo hubiera subido ella (cuenta como
 * completado), la IA lo lee (detector + extractor) y completa los datos que la solicitud no tenía. Nunca pisa lo ya cargado ni bloquea.
 */
export async function subirDocumentoSolicitud(cardId: string, kind: string, form: FormData): Promise<UploadDocResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId) || !isDocKind(kind)) return { ok: false, error: "no_permitido" };
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffProof(bytes);
  if (!sniffed || (sniffed.mime === "application/pdf" && pdfHasActiveContent(bytes))) return { ok: false, error: "tipo_no_permitido" };

  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string | null } | null)?.lead_id;
  if (!leadId) return { ok: false, error: "solicitud" };
  const lead = await loadLeadRow(db, leadId);
  if (!lead) return { ok: false, error: "solicitud" };

  const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
  const name = cleanProofName(file instanceof File ? file.name : "");
  try {
    await getTenantStorage(tenantId).upload(PROOF_BUCKET, `${docDir(kind)}/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
  } catch (e) {
    console.error("[incorporacion] subirDocumentoSolicitud falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }

  // Lectura con IA (detector + extractor): cualquier falla queda como «sin revisar», el documento se guarda igual.
  const { analisis, patch, tambien, nombre } = await reviewDoc(tenantId, kind, bytes, sniffed.mime, lead);

  const ref = { file: stored, name };
  const cur = lead.documentos && typeof lead.documentos === "object" ? (lead.documentos as Record<string, unknown>) : {};
  const prevAnalisis = cur.analisis && typeof cur.analisis === "object" ? (cur.analisis as Record<string, unknown>) : {};
  const documentos = { ...cur, ...(kind === "consentimiento" ? {} : { [kind]: ref }), ...(tambien ? { [tambien]: ref } : {}), analisis: { ...prevAnalisis, [kind]: analisis, ...(tambien ? { [tambien]: analisis } : {}) } };
  const update: Record<string, unknown> = { documentos, ...patch };
  if (kind === "consentimiento") update.consentimiento_doc = ref;
  let { error } = await db.from("leads").update(update as never).eq("id", leadId);
  // Sin la columna `documentos` (migración 0089) solo se puede guardar el consentimiento.
  if (error && kind === "consentimiento") ({ error } = await db.from("leads").update({ consentimiento_doc: ref, ...patch } as never).eq("id", leadId));
  if (error) return { ok: false, error: "error" };
  // Persona cargada a mano sin nombre: el DNI se lo da (nunca pisa un nombre ya cargado).
  if (nombre && esNombrePendiente(lead.nombre)) {
    const { data: l } = await db.from("leads").select("contact_id").eq("id", leadId).maybeSingle();
    const contactId = (l as { contact_id: string | null } | null)?.contact_id;
    if (contactId) await db.from("contacts").update({ display_name: nombre } as never).eq("id", contactId);
  }
  revalidatePath(PAGE);
  return { ok: true, name, analisis, completados: (Object.keys(patch) as (keyof LeadPatch)[]).map((k) => FIELD_LABEL[k]), tambien };
}

export type UploadPapelResult = { ok: true; name: string } | { ok: false; error: "no_permitido" | "archivo_invalido" | "archivo_grande" | "tipo_no_permitido" | "solicitud" | "error" };

/**
 * El equipo sube la foto o el PDF de la «Nota de solicitud de membresía / Declaración jurada» firmada en papel que mandó la persona.
 * Es una sola hoja: cubre la solicitud de asociación y la declaración jurada en el legajo. No se lee con IA (es manuscrita) y reemplaza
 * a la anterior si ya había una.
 */
export async function subirSolicitudPapel(cardId: string, form: FormData): Promise<UploadPapelResult> {
  const { tenantId } = await requirePermission("socios.editar");
  if (!UUID.test(cardId)) return { ok: false, error: "no_permitido" };
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffProof(bytes);
  if (!sniffed || (sniffed.mime === "application/pdf" && pdfHasActiveContent(bytes))) return { ok: false, error: "tipo_no_permitido" };

  const db = getTenantDb(tenantId);
  const { data: card } = await db.from("member_onboarding").select("lead_id").eq("id", cardId).maybeSingle();
  const leadId = (card as { lead_id: string | null } | null)?.lead_id;
  if (!leadId) return { ok: false, error: "solicitud" };
  const lead = await loadLeadRow(db, leadId);
  if (!lead) return { ok: false, error: "solicitud" };

  const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
  const name = cleanProofName(file instanceof File ? file.name : "") || "Solicitud firmada en papel";
  try {
    await getTenantStorage(tenantId).upload(PROOF_BUCKET, `documentos/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
  } catch (e) {
    console.error("[incorporacion] subirSolicitudPapel falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
  const cur = lead.documentos && typeof lead.documentos === "object" ? (lead.documentos as Record<string, unknown>) : {};
  const { error } = await db.from("leads").update({ documentos: { ...cur, [SOLICITUD_PAPEL_KEY]: { file: stored, name } } } as never).eq("id", leadId);
  if (error) return { ok: false, error: "error" };
  revalidatePath(PAGE);
  return { ok: true, name };
}
