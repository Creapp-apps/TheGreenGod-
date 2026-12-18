import { createHash } from "node:crypto";
import type { TenantDb } from "@/lib/tenant/db";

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
