"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { cleanProofName, pdfHasActiveContent, PROOF_BUCKET, PROOF_MAX_BYTES, sniffProof } from "@/lib/turnos/payment-proof";
import { docDir, isDocKind, type DocKind } from "@/lib/asociacion/documentos";
import { loadOrg } from "@/lib/asociacion/submit";
import { checkDniFiles } from "@/lib/socios/dni-check";
import { checkCredentialFile, cultivoAlert } from "@/lib/socios/credential-check";
import { extractConsent } from "@/lib/socios/consent-extract";
import { detectSides } from "@/lib/incorporacion/doc-sides";
import { crossWarnings, fillFromObserved, FIELD_LABEL, summarize, type DocAnalisis, type LeadPatch, type LeadSnapshot } from "@/lib/incorporacion/doc-analysis";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE = "/admin/incorporacion";

export type UploadDocResult =
  | { ok: true; name: string; analisis: DocAnalisis; completados: string[]; /** Otro lugar que quedó cubierto por el mismo archivo (frente y dorso juntos). */ tambien?: DocKind }
  | { ok: false; error: "no_permitido" | "archivo_invalido" | "archivo_grande" | "tipo_no_permitido" | "solicitud" | "error" };

const PAIR: Partial<Record<DocKind, { tipo: "dni" | "credencial"; slot: "frente" | "dorso"; other: DocKind }>> = {
  dni_frente: { tipo: "dni", slot: "frente", other: "dni_dorso" },
  dni_dorso: { tipo: "dni", slot: "dorso", other: "dni_frente" },
  credencial_frente: { tipo: "credencial", slot: "frente", other: "credencial_dorso" },
  credencial_dorso: { tipo: "credencial", slot: "dorso", other: "credencial_frente" },
};

type LeadRow = LeadSnapshot & { consentimiento_doc: unknown; documentos: unknown };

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
  const lead = await loadLead(db, leadId);
  if (!lead) return { ok: false, error: "solicitud" };

  const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
  const name = cleanProofName(file instanceof File ? file.name : "");
  try {
    await getTenantStorage(tenantId).upload(PROOF_BUCKET, `${docDir(kind)}/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
  } catch (e) {
    console.error("[incorporacion] subirDocumentoSolicitud falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }

  // Lectura con IA (detector + extractor). Cualquier falla queda como «sin revisar»: el documento se guarda igual.
  let analisis: DocAnalisis = summarize({ ok: false, error: "fallo" }, []);
  let patch: LeadPatch = {};
  // Detector de caras (solo DNI y credencial): ¿trae el frente y el dorso juntos? Corre en paralelo con la lectura.
  const pair = PAIR[kind];
  const [out, sides] = await Promise.all([
    analyze(tenantId, kind, bytes, sniffed.mime, lead).catch(() => null),
    pair ? detectSides(bytes, sniffed.mime, pair.tipo, pair.slot) : Promise.resolve(null),
  ]);
  if (out) {
    analisis = out.analisis;
    patch = out.patch;
  }
  let tambien: DocKind | undefined;
  if (pair && sides?.ambas) {
    tambien = pair.other;
    analisis = { ...analisis, ambasCaras: true, mensajes: [...analisis.mensajes, "Detectamos el frente y el dorso en el mismo archivo: se cargaron las dos caras."] };
  } else if (pair && sides?.cara) {
    analisis = { ...analisis, estado: analisis.estado === "ok" ? "aviso" : analisis.estado, mensajes: [...analisis.mensajes, `Esto parece el ${sides.cara}, no el ${pair.slot}.`] };
  }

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
  revalidatePath(PAGE);
  return { ok: true, name, analisis, completados: (Object.keys(patch) as (keyof LeadPatch)[]).map((k) => FIELD_LABEL[k]), tambien };
}

async function loadLead(db: ReturnType<typeof getTenantDb>, id: string): Promise<LeadRow | null> {
  const cols = "dni,fecha_nacimiento,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,consentimiento_doc,contacts(display_name)";
  type Raw = Omit<LeadRow, "nombre"> & { contacts: { display_name: string | null } | null; documentos?: unknown };
  let r = await db.from("leads").select(`${cols},documentos`).eq("id", id).maybeSingle();
  if (r.error) r = await db.from("leads").select(cols).eq("id", id).maybeSingle();
  const l = r.data as unknown as Raw | null;
  return l ? { ...l, nombre: l.contacts?.display_name ?? "", documentos: l.documentos ?? null } : null;
}

async function analyze(tenantId: string, kind: DocKind, bytes: Uint8Array, mime: string, lead: LeadRow): Promise<{ analisis: DocAnalisis; patch: LeadPatch }> {
  const [first, ...rest] = lead.nombre.trim().split(/\s+/);
  const expected = { nombre: first ?? "", apellido: rest.join(" "), dni: lead.dni ?? "" };
  if (kind === "dni_frente" || kind === "dni_dorso") {
    const r = await checkDniFiles([{ bytes, mime }]);
    if (!r.ok) return { analisis: summarize(r, []), patch: {} };
    return { analisis: summarize(r, crossWarnings(r.observado, lead)), patch: fillFromObserved(r.observado, lead) };
  }
  if (kind === "credencial_frente" || kind === "credencial_dorso") {
    const r = await checkCredentialFile(bytes, mime, expected);
    if (!r.ok) return { analisis: summarize(r, []), patch: {} };
    const alert = cultivoAlert(r.observado, (await loadOrg(getTenantDb(tenantId))).cultivo_address);
    return { analisis: summarize({ ...r, alertas: [...(r.alertas ?? []), ...(alert ? [alert] : [])] }, crossWarnings(r.observado, lead)), patch: fillFromObserved(r.observado, lead) };
  }
  const r = await extractConsent(bytes, mime, expected);
  if (!r.ok) return { analisis: summarize(r, []), patch: {} };
  return { analisis: summarize(r, crossWarnings(r.observado, lead)), patch: fillFromObserved(r.observado, lead, r.datos.diagnostico) };
}
