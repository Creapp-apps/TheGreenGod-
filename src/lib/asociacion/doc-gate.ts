import { checkCredentialFile, cultivoAlert } from "@/lib/socios/credential-check";
import { checkDniFiles } from "@/lib/socios/dni-check";
import { extractConsent } from "@/lib/socios/consent-extract";
import type { DocKind } from "@/lib/asociacion/documentos";

type Extract = { extract?: (a: { bytes: Uint8Array; mime: string }) => Promise<unknown> };

/**
 * Revisión de un documento justo al subirlo. Dos cosas, ambas conservadoras:
 *  - `wrong`: la IA vio que el archivo claramente NO es el documento pedido (p. ej. una orden de compra donde va el consentimiento). Se rechaza.
 *  - `cultivo`: la credencial trae un lugar de cultivo distinto al de la ONG. Es solo un aviso, nunca bloquea.
 * Ante cualquier duda o falla (sin IA, archivo ilegible, timeout) devuelve «todo bien»: la revisión no puede trabar a nadie.
 */
export async function inspectUpload(kind: DocKind, bytes: Uint8Array, mime: string, orgAddress?: string | null, deps?: Extract): Promise<{ wrong: boolean; cultivo: { leido: string } | null }> {
  const ok = { wrong: false, cultivo: null };
  try {
    if (kind === "consentimiento") {
      const r = await extractConsent(bytes, mime, {}, deps);
      return { wrong: !r.ok && r.error === "no_es_consentimiento", cultivo: null };
    }
    if (kind === "dni_frente" || kind === "dni_dorso") {
      const r = await checkDniFiles([{ bytes, mime }], deps);
      return { wrong: !r.ok && r.error === "no_es_dni", cultivo: null };
    }
    const r = await checkCredentialFile(bytes, mime, {}, deps);
    if (!r.ok) return { wrong: r.error === "no_es_credencial", cultivo: null };
    const alert = kind === "credencial_frente" ? cultivoAlert(r.observado, orgAddress) : null;
    return { wrong: false, cultivo: alert ? { leido: alert.values?.[0]?.value ?? "" } : null };
  } catch {
    return ok;
  }
}
