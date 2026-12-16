"use server";

import { after } from "next/server";
import { reviewLeadDocuments } from "@/lib/incorporacion/doc-review";
import { requestTenantDb } from "@/lib/tenant/request-db";
import type { TenantDb } from "@/lib/tenant/db";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimit } from "@/lib/publico/rate-limit";
import { asociacionSchema, type AsociacionDatosInput } from "@/lib/publico/schemas";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildDeclaracionJurada, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { claimDraft, consumeDraft, loadDraftByToken, releaseDraft, tokenAccess, verifyAccessCode } from "@/lib/asociacion/borrador";
import { enviarConfirmacionFirma } from "@/lib/asociacion/confirmacion";
import { enviarCopiaFirmada } from "@/lib/asociacion/copia-email";
import { createAsociacionLead, linkSignedLead, loadOrg, toPatient } from "@/lib/asociacion/submit";
import { CULTIVO_KEY, cultivoConfirmedAt, docsFromDraft, draftKey, encodeDocRef, isCredencialKind, isDocKind, type DocKind } from "@/lib/asociacion/documentos";
import { saveDraftField } from "@/lib/asociacion/borrador";
import { detectSides } from "@/lib/incorporacion/doc-sides";
import { inspectUpload } from "@/lib/asociacion/doc-gate";
import { getTenantStorage } from "@/lib/tenant/storage";
import { cleanProofName, pdfHasActiveContent, PROOF_BUCKET, PROOF_DAILY_CAP, PROOF_MAX_BYTES, sniffProof } from "@/lib/turnos/payment-proof";

// Nunca se loguea el token, el borrador ni el diagnóstico.
// Todos los fallos del token (desconocido, vencido, usado, malformado) son indistinguibles.

type Db = TenantDb;

/** Valida el borrador; si un token válido trae un borrador inválido deja una marca sin datos. */
function toDatos(data: Record<string, string>): AsociacionDatosInput | null {
  const datos = draftToAsociacionDatos(data);
  if (!datos) console.error("[asociacion] token válido con borrador inválido");
  return datos;
}

async function draftToDatos(db: Db, token: string, code?: string) {
  const draft = await loadDraftByToken(db, token, new Date(), code);
  if (!draft) return null;
  const datos = toDatos(draft.data);
  return datos ? { conversationId: draft.conversationId, datos } : "invalid";
}

/** ¿El link sirve y pide código de ingreso? No muestra la declaración ni datos de la persona. */
export async function tokenStatus(token: string): Promise<{ ok: boolean; needsCode: boolean }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false, needsCode: false };
  const a = await tokenAccess(await requestTenantDb(), token);
  return { ok: a.valid, needsCode: a.needsCode };
}

/** Qué documentos ya subió la persona en este enlace (solo el nombre que ella les puso). null = enlace inválido. */
export async function docsByToken(token: string, code?: string): Promise<Partial<Record<DocKind, { name: string }>> | null> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return null;
  const draft = await loadDraftByToken(await requestTenantDb(), token, new Date(), code);
  if (!draft) return null;
  const out: Partial<Record<DocKind, { name: string }>> = {};
  for (const [k, ref] of Object.entries(docsFromDraft(draft.data))) out[k as DocKind] = { name: ref.name };
  return out;
}

/** Dirección de cultivo de la ONG y si la persona ya confirmó haberla puesto en su REPROCANN. null = enlace inválido; address null = la ONG no la cargó (no se exige). */
export async function cultivoByToken(token: string, code?: string): Promise<{ address: string | null; confirmedAt: string | null } | null> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return null;
  const db = await requestTenantDb();
  const draft = await loadDraftByToken(db, token, new Date(), code);
  if (!draft) return null;
  return { address: (await loadOrg(db)).cultivo_address, confirmedAt: cultivoConfirmedAt(draft.data) };
}

/** La persona declara que actualizó el lugar de cultivo en su REPROCANN: se guarda la fecha como constancia. */
export async function confirmCultivoByToken(token: string, code?: string): Promise<{ ok: boolean }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false };
  const db = await requestTenantDb();
  const draft = await loadDraftByToken(db, token, new Date(), typeof code === "string" ? code.trim() : undefined);
  if (!draft) return { ok: false };
  try {
    await saveDraftField(db, draft.conversationId, CULTIVO_KEY, new Date().toISOString());
  } catch (e) {
    console.error("[asociacion] confirmCultivoByToken falló", e instanceof Error ? e.message : e);
    return { ok: false };
  }
  return { ok: true };
}

/** La persona desmarca la confirmación del lugar de cultivo: se borra la constancia del borrador. */
export async function unconfirmCultivoByToken(token: string, code?: string): Promise<{ ok: boolean }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false };
  const db = await requestTenantDb();
  const draft = await loadDraftByToken(db, token, new Date(), typeof code === "string" ? code.trim() : undefined);
  if (!draft) return { ok: false };
  try {
    await saveDraftField(db, draft.conversationId, CULTIVO_KEY, "");
  } catch (e) {
    console.error("[asociacion] unconfirmCultivoByToken falló", e instanceof Error ? e.message : e);
    return { ok: false };
  }
  return { ok: true };
}

/** Tope de documentos por ONG cada 24 h (corta un ataque distribuido que llenaría el almacenamiento). */
const DOC_DAILY_CAP = PROOF_DAILY_CAP * 2;

/**
 * FormData: file (PDF/JPG/PNG/WebP, hasta 4 MB: lo comprime el navegador). Sube un documento del trámite desde el enlace de firma.
 * El tipo sale de los bytes, el nombre lo genera el servidor y solo con un enlace vivo (y su código, si lo pide) se anota en el borrador.
 */
export async function uploadDocByToken(token: string, kind: string, form: FormData, code?: string): Promise<{ ok: true; name: string; tambien?: DocKind; aviso?: { leido: string } } | { ok: false; error: string }> {
  if (!isDocKind(kind)) return { ok: false, error: "tipo_invalido" };
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0) return { ok: false, error: "archivo_invalido" };
  if (file.size > PROOF_MAX_BYTES) return { ok: false, error: "archivo_grande" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffProof(bytes);
  if (!sniffed || (sniffed.mime === "application/pdf" && pdfHasActiveContent(bytes))) return { ok: false, error: "tipo_no_permitido" };
  const db = await requestTenantDb();
  const draft = await loadDraftByToken(db, token, new Date(), typeof code === "string" ? code.trim() : undefined);
  if (!draft || !db.tenantId) return { ok: false, error: "enlace_invalido" };
  // La credencial solo se acepta si ya confirmó el cambio de domicilio de cultivo (cuando la ONG tiene uno cargado).
  if (isCredencialKind(kind) && !cultivoConfirmedAt(draft.data) && (await loadOrg(db)).cultivo_address) return { ok: false, error: "cultivo_pendiente" };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("public_submissions").select("id", { count: "exact", head: true }).eq("kind", "doc_firma").gte("created_at", since);
  if ((count ?? 0) > DOC_DAILY_CAP) return { ok: false, error: "demasiados_intentos" };
  // Revisión con IA antes de guardar: un archivo que claramente es otro documento se rechaza (sin guardarlo); si la credencial trae un
  // cultivo distinto al de la ONG, solo se avisa. Las credenciales de una sola hoja (frente y dorso juntos) dejan de pedir el dorso.
  const [gate, verdict] = await Promise.all([
    inspectUpload(kind, bytes, sniffed.mime, kind === "credencial_frente" ? (await loadOrg(db)).cultivo_address : null),
    kind === "credencial_frente" ? detectSides(bytes, sniffed.mime, "credencial", "frente") : Promise.resolve(null),
  ]);
  if (gate.wrong) return { ok: false, error: "documento_incorrecto" };
  const aviso = gate.cultivo;
  const stored = `${crypto.randomUUID()}.${sniffed.ext}`;
  const name = cleanProofName(file instanceof File ? file.name : "");
  try {
    await getTenantStorage(db.tenantId).upload(PROOF_BUCKET, `${kind === "consentimiento" ? "consentimientos" : "documentos"}/${stored}`, new Blob([bytes as BlobPart], { type: sniffed.mime }), { contentType: sniffed.mime, upsert: false });
    await saveDraftField(db, draft.conversationId, draftKey(kind), encodeDocRef({ file: stored, name }));
  } catch (e) {
    console.error("[asociacion] uploadDocByToken falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error_subir" };
  }
  await db.from("public_submissions").insert({ kind: "doc_firma", ip_hash: await clientIpHash(), identity_hash: null });
  const extra = aviso ? { aviso } : {};
  if (verdict?.ambas) {
    try {
      await saveDraftField(db, draft.conversationId, draftKey("credencial_dorso"), encodeDocRef({ file: stored, name }));
      return { ok: true, name, tambien: "credencial_dorso", ...extra };
    } catch {
      /* si no se pudo anotar, el dorso se sigue pidiendo */
    }
  }
  return { ok: true, name, ...extra };
}

/** Valida el código de ingreso (5 errores anulan el link) y devuelve la declaración para firmar. */
export async function unlockByToken(token: string, code: string): Promise<{ ok: true; doc: DjDocument } | { ok: false; error: "codigo_incorrecto" | "bloqueado" }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false, error: "bloqueado" };
  const db = await requestTenantDb();
  const v = await verifyAccessCode(db, token, typeof code === "string" ? code.trim() : "");
  if (v !== "ok") return { ok: false, error: v === "incorrecto" ? "codigo_incorrecto" : "bloqueado" };
  const p = await previewByToken(token, code.trim());
  return p.ok ? p : { ok: false, error: "bloqueado" };
}

export async function previewByToken(token: string, code?: string): Promise<{ ok: true; doc: DjDocument } | { ok: false }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) return { ok: false };
  const db = await requestTenantDb();
  const r = await draftToDatos(db, token, code);
  if (!r || r === "invalid") return { ok: false };
  const built = buildDeclaracionJurada(toPatient(r.datos), await loadOrg(db), new Date());
  if (!built.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false };
  }
  return { ok: true, doc: built.doc };
}

export async function submitByToken(token: string, firma: string, code?: string): Promise<{ ok: boolean; error?: string }> {
  if (await rateLimit("asociacion_firma", await clientIpHash(), null)) {
    return { ok: false, error: "demasiados_intentos" };
  }
  // Primero la firma: un formato inválido responde igual con token válido o no.
  const f = asociacionSchema.shape.firma.safeParse(firma);
  if (!f.success) return { ok: false, error: "datos_invalidos" };

  const db = await requestTenantDb();
  const claim = await claimDraft(db, token, new Date(), code);
  if (!claim) return { ok: false };

  const datos = toDatos(claim.data);
  if (!datos) {
    await release(db, claim.conversationId);
    return { ok: false, error: "datos_invalidos" };
  }
  let res: Awaited<ReturnType<typeof createAsociacionLead>>;
  try {
    res = await createAsociacionLead(db, datos, f.data, new Date(), docsFromDraft(claim.data), undefined, cultivoConfirmedAt(claim.data));
  } catch {
    res = { ok: false, error: "error" };
  }
  if (!res.ok) {
    await release(db, claim.conversationId);
    return res;
  }
  // El claim ya mató el token; esto además borra los datos del borrador.
  try {
    await consumeDraft(db, claim.conversationId);
  } catch {
    console.error("[asociacion] no se pudo consumir el borrador");
  }
  await closeBotSession(db, claim.conversationId);
  if (res.leadId && res.contactId) await linkSignedLead(db, claim.conversationId, res.leadId, res.contactId);
  // Best-effort: el envío nunca cambia el resultado de la firma.
  try {
    await enviarConfirmacionFirma(db, claim.conversationId);
  } catch {
    console.error("[asociacion] no se pudo enviar la confirmación de firma");
  }
  if (res.copia) await enviarCopiaFirmada(db.tenantId, res.copia);
  // Los documentos que subió la persona pasan por el lector de IA del equipo, después de responder.
  if (res.leadId && db.tenantId) {
    const tid = db.tenantId;
    const lid = res.leadId;
    after(() => reviewLeadDocuments(tid, lid));
  }
  return { ok: true };
}

/**
 * Firmado: la conversación del bot pasa a `fin` (así "listo, ya firmé" no vuelve a pedir la firma).
 * Best-effort: nunca hace fallar el envío ya hecho.
 */
async function closeBotSession(db: Db, conversationId: string) {
  try {
    const { error } = await db
      .from("conversations")
      .update({
        bot_state: JSON.stringify({ state: "fin", retries: 0, consent: false, answers: {} }),
        // Terminó: que el cron de inactividad no lo avise ni lo cierre.
        bot_waiting_since: null,
        bot_nudged_at: null,
      })
      .eq("id", conversationId);
    if (error) console.error("[asociacion] no se pudo cerrar la sesión del bot");
  } catch {
    console.error("[asociacion] no se pudo cerrar la sesión del bot");
  }
}

async function release(db: Db, conversationId: string) {
  try {
    await releaseDraft(db, conversationId);
  } catch {
    console.error("[asociacion] no se pudo liberar el borrador");
  }
}
