"use server";

import { after } from "next/server";
import { reviewLeadDocuments } from "@/lib/incorporacion/doc-review";
import { requestTenantDb } from "@/lib/tenant/request-db";
import type { TenantDb } from "@/lib/tenant/db";
import { clientIpHash } from "@/lib/publico/client-ip";
import { rateLimitWait } from "@/lib/publico/rate-limit";
import { asociacionSchema, type AsociacionDatosInput } from "@/lib/publico/schemas";
import { draftToAsociacionDatos } from "@/lib/asociacion/datos";
import { buildDeclaracionJurada, type DjDocument } from "@/lib/asociacion/declaracion-jurada";
import { claimDraft, consumeDraft, loadDraftByToken, releaseDraft, tokenAccess, verifyAccessCode } from "@/lib/asociacion/borrador";
import { SA_AT_KEY, SA_HASH_KEY, SA_KEY, solicitudFromDraft } from "@/lib/asociacion/solicitud-borrador";
import { saContentHash, solicitudValida } from "@/lib/asociacion/solicitud-firma";
import { buildSolicitudAlta } from "@/lib/asociacion/solicitud-alta";
import { enviarConfirmacionFirma } from "@/lib/asociacion/confirmacion";
import { enviarCopiaFirmada } from "@/lib/asociacion/copia-email";
import { createAsociacionLead, linkSignedLead, loadOrg, toPatient } from "@/lib/asociacion/submit";
import { CULTIVO_KEY, cultivoConfirmedAt, docsFromDraft, draftKey, encodeDocRef, isCredencialKind, isDocKind, type DocKind } from "@/lib/asociacion/documentos";
import { saveDraftField, saveDraftFields } from "@/lib/asociacion/borrador";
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

/** Tope de ráfagas del enlace de firma. > 0 = segundos de espera. */
async function gate(): Promise<number> {
  return rateLimitWait("asociacion_firma", await clientIpHash());
}

async function draftToDatos(db: Db, token: string, code?: string) {
  const draft = await loadDraftByToken(db, token, new Date(), code);
  if (!draft) return null;
  const datos = toDatos(draft.data);
  return datos ? { conversationId: draft.conversationId, datos, data: draft.data } : "invalid";
}

/** ¿El link sirve y pide código de ingreso? No muestra la declaración ni datos de la persona. */
export async function tokenStatus(token: string): Promise<{ ok: boolean; needsCode: boolean; retryAfter?: number }> {
  const wait = await gate();
  if (wait > 0) return { ok: false, needsCode: false, retryAfter: wait };
  const a = await tokenAccess(await requestTenantDb(), token);
  return { ok: a.valid, needsCode: a.needsCode };
}

/** Qué documentos ya subió la persona en este enlace (solo el nombre que ella les puso). null = enlace inválido. */
export async function docsByToken(token: string, code?: string): Promise<Partial<Record<DocKind, { name: string }>> | null> {
  if ((await gate()) > 0) return null;
  return docsOf(await requestTenantDb(), token, code);
}
async function docsOf(db: Db, token: string, code?: string): Promise<Partial<Record<DocKind, { name: string }>> | null> {
  const draft = await loadDraftByToken(db, token, new Date(), code);
  if (!draft) return null;
  const out: Partial<Record<DocKind, { name: string }>> = {};
  for (const [k, ref] of Object.entries(docsFromDraft(draft.data))) out[k as DocKind] = { name: ref.name };
  return out;
}

/** Dirección de cultivo de la ONG y si la persona ya confirmó haberla puesto en su REPROCANN. null = enlace inválido; address null = la ONG no la cargó (no se exige). */
export async function cultivoByToken(token: string, code?: string): Promise<{ address: string | null; confirmedAt: string | null } | null> {
  if ((await gate()) > 0) return null;
  return cultivoOf(await requestTenantDb(), token, code);
}
async function cultivoOf(db: Db, token: string, code?: string): Promise<{ address: string | null; confirmedAt: string | null } | null> {
  const draft = await loadDraftByToken(db, token, new Date(), code);
  if (!draft) return null;
  return { address: (await loadOrg(db)).cultivo_address, confirmedAt: cultivoConfirmedAt(draft.data) };
}

/** La persona declara que actualizó el lugar de cultivo en su REPROCANN: se guarda la fecha como constancia. */
export async function confirmCultivoByToken(token: string, code?: string): Promise<{ ok: boolean; retryAfter?: number }> {
  const wait = await gate();
  if (wait > 0) return { ok: false, retryAfter: wait };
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
export async function unconfirmCultivoByToken(token: string, code?: string): Promise<{ ok: boolean; retryAfter?: number }> {
  const wait = await gate();
  if (wait > 0) return { ok: false, retryAfter: wait };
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
export async function uploadDocByToken(token: string, kind: string, form: FormData, code?: string): Promise<{ ok: true; name: string; tambien?: DocKind; aviso?: { leido: string } } | { ok: false; error: string; retryAfter?: number }> {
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
  // Tope por IP con espera corta y conocida (la pantalla muestra la cuenta regresiva).
  const wait = await rateLimitWait("doc_firma", await clientIpHash());
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  // La credencial solo se acepta si ya confirmó el cambio de domicilio de cultivo (cuando la ONG tiene uno cargado).
  if (isCredencialKind(kind) && !cultivoConfirmedAt(draft.data) && (await loadOrg(db)).cultivo_address) return { ok: false, error: "cultivo_pendiente" };
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await db.from("public_submissions").select("id", { count: "exact", head: true }).eq("kind", "doc_firma").gte("created_at", since);
  if ((count ?? 0) > DOC_DAILY_CAP) return { ok: false, error: "limite_diario" };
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
export async function unlockByToken(
  token: string,
  code: string,
): Promise<
  | { ok: true; doc: DjDocument; solicitud: DjDocument; solicitudFirmada: boolean; docs: Partial<Record<DocKind, { name: string }>> | null; cultivo: { address: string | null; confirmedAt: string | null } | null }
  | { ok: false; error: "codigo_incorrecto" | "bloqueado" | "demasiados_intentos"; retryAfter?: number }
> {
  const wait = await gate();
  // Un límite de ráfagas NO es un enlace vencido: se avisa aparte para que la persona no crea que lo perdió.
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  const db = await requestTenantDb();
  const clean = typeof code === "string" ? code.trim() : "";
  const v = await verifyAccessCode(db, token, clean);
  if (v !== "ok") return { ok: false, error: v === "incorrecto" ? "codigo_incorrecto" : "bloqueado" };
  // Todo lo que la pantalla necesita viaja en esta única respuesta: así nada puede quedar a medias por un límite en el medio.
  const p = await previewOf(db, token, clean);
  if (!p.ok) return { ok: false, error: "bloqueado" };
  return { ok: true, doc: p.doc, solicitud: p.solicitud, solicitudFirmada: p.solicitudFirmada, docs: await docsOf(db, token, clean).catch(() => null), cultivo: await cultivoOf(db, token, clean).catch(() => null) };
}

/** Todo lo que necesita la pantalla del enlace en una sola consulta (una sola vez contra el límite de ráfagas). */
export async function firmarPageData(token: string): Promise<
  | { state: "limited"; retryAfter: number }
  | { state: "invalid" }
  | { state: "ok"; needsCode: boolean; doc: DjDocument | null; solicitud: DjDocument | null; solicitudFirmada: boolean; docs: Partial<Record<DocKind, { name: string }>>; cultivo: { address: string | null; confirmedAt: string | null } | null }
> {
  const wait = await gate();
  if (wait > 0) return { state: "limited", retryAfter: wait };
  const db = await requestTenantDb();
  const a = await tokenAccess(db, token);
  if (!a.valid) return { state: "invalid" };
  // Con código de ingreso, la declaración no se arma hasta validarlo (unlockByToken).
  if (a.needsCode) return { state: "ok", needsCode: true, doc: null, solicitud: null, solicitudFirmada: false, docs: {}, cultivo: null };
  const p = await previewOf(db, token);
  if (!p.ok) return { state: "invalid" };
  return { state: "ok", needsCode: false, doc: p.doc, solicitud: p.solicitud, solicitudFirmada: p.solicitudFirmada, docs: (await docsOf(db, token).catch(() => null)) ?? {}, cultivo: await cultivoOf(db, token).catch(() => null) };
}

type Preview = { ok: true; doc: DjDocument; solicitud: DjDocument; solicitudFirmada: boolean } | { ok: false };

export async function previewByToken(token: string, code?: string): Promise<Preview> {
  if ((await gate()) > 0) return { ok: false };
  return previewOf(await requestTenantDb(), token, code);
}
async function previewOf(db: Db, token: string, code?: string): Promise<Preview> {
  const r = await draftToDatos(db, token, code);
  if (!r || r === "invalid") return { ok: false };
  const org = await loadOrg(db);
  const patient = toPatient(r.datos);
  const built = buildDeclaracionJurada(patient, org, new Date());
  const solicitud = buildSolicitudAlta(patient, org, new Date());
  if (!built.ok || !solicitud.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false };
  }
  return { ok: true, doc: built.doc, solicitud: solicitud.doc, solicitudFirmada: solicitudValida(r.data, solicitud.doc) };
}

/**
 * La persona firmó la solicitud de membresía en el paso Documentos: la firma y el momento (hora del servidor) esperan en el
 * borrador hasta que firme la declaración jurada y se cree el lead. Con un enlace inválido no se escribe nada.
 */
export async function signSolicitudByToken(token: string, firma: string, code?: string): Promise<{ ok: boolean; error?: string; retryAfter?: number }> {
  const wait = await gate();
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
  // Primero la firma: un formato inválido responde igual con token válido o no.
  const f = asociacionSchema.shape.firma.safeParse(firma);
  if (!f.success) return { ok: false, error: "datos_invalidos" };
  const db = await requestTenantDb();
  const r = await draftToDatos(db, token, typeof code === "string" ? code.trim() : undefined);
  if (!r) return { ok: false };
  if (r === "invalid") return { ok: false, error: "datos_invalidos" };
  // La firma solo se guarda si el documento se puede armar (ONG con razón social y CUIT) y queda sellada al contenido que se le mostró.
  const sol = buildSolicitudAlta(toPatient(r.datos), await loadOrg(db), new Date());
  if (!sol.ok) return { ok: false, error: "documento_no_disponible" };
  try {
    await saveDraftFields(db, r.conversationId, { [SA_KEY]: f.data, [SA_AT_KEY]: new Date().toISOString(), [SA_HASH_KEY]: saContentHash(sol.doc) });
  } catch (e) {
    console.error("[asociacion] signSolicitudByToken falló", e instanceof Error ? e.message : e);
    return { ok: false, error: "error" };
  }
  return { ok: true };
}

export async function submitByToken(token: string, firma: string, code?: string): Promise<{ ok: boolean; error?: string; retryAfter?: number }> {
  const wait = await gate();
  if (wait > 0) return { ok: false, error: "demasiados_intentos", retryAfter: wait };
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
    // La solicitud de membresía se firmó en Documentos y espera en el borrador; sin ella createAsociacionLead no crea nada.
    // La firma de la solicitud solo vale si el texto sigue siendo el que la persona vio (si cambiaron sus datos, tiene que firmarla de nuevo).
    const sa = buildSolicitudAlta(toPatient(datos), await loadOrg(db), new Date());
    const solicitud = !sa.ok || solicitudValida(claim.data, sa.doc) ? solicitudFromDraft(claim.data) : null;
    res = await createAsociacionLead(db, datos, f.data, new Date(), docsFromDraft(claim.data), undefined, cultivoConfirmedAt(claim.data), solicitud);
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
