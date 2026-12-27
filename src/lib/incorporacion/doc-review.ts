import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { PROOF_BUCKET, sniffProof } from "@/lib/turnos/payment-proof";
import { docDir, leadDocEntries, type DocKind } from "@/lib/asociacion/documentos";
import { loadOrg } from "@/lib/asociacion/submit";
import { checkDniFiles } from "@/lib/socios/dni-check";
import { checkCredentialFile, cultivoAlert } from "@/lib/socios/credential-check";
import { extractConsent } from "@/lib/socios/consent-extract";
import { detectSides } from "@/lib/incorporacion/doc-sides";
import { esNombrePendiente, nombreDesdeDni } from "@/lib/incorporacion/manual";
import { crossWarnings, fillFromObserved, summarize, type DocAnalisis, type LeadPatch, type LeadSnapshot } from "@/lib/incorporacion/doc-analysis";

// Lectura con IA (detector + extractor) de un documento de la solicitud. La usan la subida del equipo y la revisión de lo que sube la persona.
// La IA solo transcribe; acá se decide. Cualquier falla queda como «sin revisar»: nunca bloquea ni pisa un dato ya cargado.

export type LeadRow = LeadSnapshot & { consentimiento_doc: unknown; documentos: unknown };

export const PAIR: Partial<Record<DocKind, { tipo: "dni" | "credencial"; slot: "frente" | "dorso"; other: DocKind }>> = {
  dni_frente: { tipo: "dni", slot: "frente", other: "dni_dorso" },
  dni_dorso: { tipo: "dni", slot: "dorso", other: "dni_frente" },
  credencial_frente: { tipo: "credencial", slot: "frente", other: "credencial_dorso" },
  credencial_dorso: { tipo: "credencial", slot: "dorso", other: "credencial_frente" },
};

type Db = ReturnType<typeof getTenantDb>;

export async function loadLeadRow(db: Db, id: string): Promise<LeadRow | null> {
  const cols = "dni,fecha_nacimiento,domicilio,localidad,provincia,medico_tratante,medico_matricula,diagnostico,consentimiento_doc,contacts(display_name)";
  type Raw = Omit<LeadRow, "nombre"> & { contacts: { display_name: string | null } | null; documentos?: unknown };
  let r = await db.from("leads").select(`${cols},documentos`).eq("id", id).maybeSingle();
  if (r.error) r = await db.from("leads").select(cols).eq("id", id).maybeSingle();
  const l = r.data as unknown as Raw | null;
  return l ? { ...l, nombre: esNombrePendiente(l.contacts?.display_name) ? "" : (l.contacts?.display_name ?? ""), documentos: l.documentos ?? null } : null;
}

async function analyze(tenantId: string, kind: DocKind, bytes: Uint8Array, mime: string, lead: LeadRow): Promise<{ analisis: DocAnalisis; patch: LeadPatch; nombre?: string }> {
  const [first, ...rest] = lead.nombre.trim().split(/\s+/);
  const expected = { nombre: first ?? "", apellido: rest.join(" "), dni: lead.dni ?? "" };
  if (kind === "dni_frente" || kind === "dni_dorso") {
    const r = await checkDniFiles([{ bytes, mime }]);
    if (!r.ok) return { analisis: summarize(r, []), patch: {} };
    return { analisis: summarize(r, crossWarnings(r.observado, lead)), patch: fillFromObserved(r.observado, lead), nombre: nombreDesdeDni(r.observado.nombres, r.observado.apellido) ?? undefined };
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

/** Detector + extractor de un documento: qué avisar, qué datos vacíos completar y si trae las dos caras juntas. */
export async function reviewDoc(tenantId: string, kind: DocKind, bytes: Uint8Array, mime: string, lead: LeadRow): Promise<{ analisis: DocAnalisis; patch: LeadPatch; tambien?: DocKind; /** Nombre completo leído del DNI (para quien se cargó sin nombre). */ nombre?: string }> {
  let analisis: DocAnalisis = summarize({ ok: false, error: "fallo" }, []);
  let patch: LeadPatch = {};
  let nombre: string | undefined;
  const pair = PAIR[kind];
  const [out, sides] = await Promise.all([
    analyze(tenantId, kind, bytes, mime, lead).catch(() => null),
    pair ? detectSides(bytes, mime, pair.tipo, pair.slot) : Promise.resolve(null),
  ]);
  if (out) {
    analisis = out.analisis;
    patch = out.patch;
    nombre = out.nombre;
  }
  let tambien: DocKind | undefined;
  if (pair && sides?.ambas) {
    tambien = pair.other;
    analisis = { ...analisis, ambasCaras: true, mensajes: [...analisis.mensajes, "Detectamos el frente y el dorso en el mismo archivo: se cargaron las dos caras."] };
  } else if (pair && sides?.cara) {
    analisis = { ...analisis, estado: analisis.estado === "ok" ? "aviso" : analisis.estado, mensajes: [...analisis.mensajes, `Esto parece el ${sides.cara}, no el ${pair.slot}.`] };
  }
  return { analisis, patch, tambien, nombre };
}

/**
 * Revisa con IA los documentos que la persona subió por su cuenta (formulario web o enlace de firma) y todavía no tienen lectura:
 * guarda el análisis en `documentos.analisis` y completa solo los datos vacíos. Se corre después de responder (nunca demora ni rompe la firma).
 */
export async function reviewLeadDocuments(tenantId: string, leadId: string): Promise<void> {
  try {
    const db = getTenantDb(tenantId);
    let lead = await loadLeadRow(db, leadId);
    if (!lead) return;
    const entries = leadDocEntries(lead);
    const cur = lead.documentos && typeof lead.documentos === "object" ? (lead.documentos as Record<string, unknown>) : {};
    const analisis: Record<string, unknown> = cur.analisis && typeof cur.analisis === "object" ? { ...(cur.analisis as Record<string, unknown>) } : {};
    const extra: Record<string, unknown> = {};
    let patchAll: LeadPatch = {};
    const storage = getTenantStorage(tenantId);
    for (const e of entries) {
      if (analisis[e.kind]) continue; // ya tiene lectura (cubierto por un archivo con las dos caras, o revisado antes)
      let bytes: Uint8Array;
      let mime: string;
      try {
        const url = await storage.signedUrl(PROOF_BUCKET, `${tenantId}/${docDir(e.kind)}/${e.file}`, 60);
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) continue;
        bytes = new Uint8Array(await res.arrayBuffer());
        mime = sniffProof(bytes)?.mime ?? "application/octet-stream";
      } catch {
        continue;
      }
      const r = await reviewDoc(tenantId, e.kind, bytes, mime, lead);
      analisis[e.kind] = r.analisis;
      if (r.tambien) {
        analisis[r.tambien] = r.analisis;
        // El otro lugar queda cubierto por el mismo archivo.
        if (e.kind !== "consentimiento") extra[r.tambien] = { file: e.file, name: e.name };
      }
      patchAll = { ...patchAll, ...r.patch };
      lead = { ...lead, ...r.patch };
    }
    if (!Object.keys(analisis).length) return;
    await db.from("leads").update({ documentos: { ...cur, ...extra, analisis }, ...patchAll } as never).eq("id", leadId);
  } catch (e) {
    console.error("[incorporacion] revisión de documentos falló", e instanceof Error ? e.message : e);
  }
}
