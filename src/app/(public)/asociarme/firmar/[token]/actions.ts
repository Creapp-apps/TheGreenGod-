"use server";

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
    res = await createAsociacionLead(db, datos, f.data, new Date());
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
