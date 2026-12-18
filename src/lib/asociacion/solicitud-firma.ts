import { createHash } from "node:crypto";
import type { TenantDb } from "@/lib/tenant/db";
import type { DjDocument } from "./declaracion-jurada";
import { SA_HASH_KEY, solicitudFromDraft } from "./solicitud-borrador";

/** Hash SHA-256 (hex) de texto + firma: lo que queda como sello de lo firmado (igual al `dj_hash` de la declaración jurada). */
export function firmaHash(texto: string, firma: string): string {
  return createHash("sha256").update(texto).update(firma).digest("hex");
}

/**
 * Guarda la evidencia de la solicitud de membresía firmada (texto exacto + firma + versión + hash) en `lead_firmas`.
 * Datos sensibles: nunca se loguea el texto ni la firma.
 */
export async function insertSolicitudFirma(
  db: Pick<TenantDb, "from">,
  a: { leadId: string; texto: string; firma: string; version: string; firmadaAt: Date },
): Promise<{ ok: boolean }> {
  const { error } = await db.from("lead_firmas").insert({
    lead_id: a.leadId,
    kind: "solicitud_alta",
    texto: a.texto,
    firma: a.firma,
    version: a.version,
    hash: firmaHash(a.texto, a.firma),
    firmada_at: a.firmadaAt.toISOString(),
  });
  if (error) {
    console.error("[asociacion] no se pudo guardar la firma de la solicitud", { leadId: a.leadId });
    return { ok: false };
  }
  return { ok: true };
}

/** Hash del contenido de la solicitud que ve la persona, sin la fecha (cambia por día): nombre, DNI, código y los párrafos. */
export function saContentHash(doc: DjDocument): string {
  return createHash("sha256").update(JSON.stringify([doc.paragraphs.slice(1), doc.signature])).digest("hex");
}

/** La firma que espera en el borrador es válida Y corresponde al texto actual (si cambiaron sus datos después de firmar, no). */
export function solicitudValida(data: Record<string, string | undefined>, doc: DjDocument): boolean {
  return solicitudFromDraft(data) !== null && data[SA_HASH_KEY] === saContentHash(doc);
}
