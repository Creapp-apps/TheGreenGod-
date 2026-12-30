// «Datos de la solicitud» de una tarjeta de Incorporación: lógica pura, sin base. La usan el tablero (precarga) y la acción suelta.
import type { DocAnalisis } from "@/lib/incorporacion/doc-analysis";
import { DOC_SLOTS, leadDocEntries, solicitudPapelRef } from "@/lib/asociacion/documentos";

/** `kind` del documento «Solicitud de asociación a la ONG» en la lista de documentos (no se sube: se firma online). */
export const SOLICITUD_KIND = "solicitud_alta";
export type RequestRow = { label: string; value: string | null };
/** Documento que la persona subió (o falta) en el enlace de firma: consentimiento, DNI y credencial. */
export type RequestDoc = { kind: string; label: string; ok: boolean; /** Lectura con IA del documento (si lo subió el equipo). */ analisis?: DocAnalisis };
export type CardRequestData = { leadId: string; /** Hay una foto/PDF de la solicitud y la declaración jurada firmadas en papel: cubre las dos. */ papel: boolean; rows: RequestRow[]; hasConsent: boolean; djFirmada: boolean; texto: string; docs: RequestDoc[]; /** La nota de solicitud de asociación se firmó online (lead_firmas). Ausente si no se pudo consultar. */ solicitudFirmada?: boolean };

/** Columnas de `leads` (más el contacto) que arman la ficha de la solicitud. */
export const REQUEST_LEAD_COLUMNS_BASE =
  "id,dni,edad,fecha_nacimiento,domicilio,localidad,provincia,codigo_vinculacion,medico_tratante,medico_matricula,diagnostico,dj_firmada_at,consentimiento_doc,contacts(display_name,phone,email)";
/** Con `documentos` (migración 0089). Si la columna todavía no existe, quien consulta reintenta con la base. */
export const REQUEST_LEAD_COLUMNS = `${REQUEST_LEAD_COLUMNS_BASE},documentos`;

export type RequestLeadRow = {
  dni: string | null;
  edad: number | null;
  fecha_nacimiento: string | null;
  domicilio: string | null;
  localidad: string | null;
  provincia: string | null;
  codigo_vinculacion: string | null;
  medico_tratante: string | null;
  medico_matricula: string | null;
  diagnostico: string | null;
  dj_firmada_at: string | null;
  consentimiento_doc: unknown;
  documentos?: unknown;
  contacts: { display_name: string | null; phone: string | null; email: string | null } | null;
};

const v = (x: string | number | null | undefined) => (x === null || x === undefined || String(x).trim() === "" ? null : String(x).trim());

/** Cruce del consentimiento con nombre y DNI (lo calcula el servidor al enviar). Null si no se hizo. */
function consentCheckText(doc: unknown): string | null {
  const st = (doc as { check?: { status?: unknown } } | null)?.check?.status;
  return st === "coincide" ? "Coincide (nombre y DNI)" : st === "no_coincide" ? "NO coincide: revisar a mano" : st === "sin_verificar" ? "Sin verificar: revisar a mano" : null;
}

/** Null si la solicitud no trae datos (más allá del nombre) ni consentimiento. */
export function buildRequestData(leadId: string, l: RequestLeadRow, opts: { solicitudFirmada?: boolean; /** Devuelve la ficha aunque todavía no tenga datos (persona cargada a mano: se llena subiendo documentos). */ forzar?: boolean } = {}): CardRequestData | null {
  const hasConsent = Boolean(l.consentimiento_doc);
  const subidos = new Set(leadDocEntries(l).map((d) => d.kind));
  const analisis = (l.documentos && typeof l.documentos === "object" ? (l.documentos as { analisis?: Record<string, unknown> }).analisis : null) ?? {};
  const docs: RequestDoc[] = DOC_SLOTS.map((s) => {
    const a = analisis[s.kind] as Partial<DocAnalisis> | undefined;
    const valid = subidos.has(s.kind) && a && typeof a.estado === "string" && ["ok", "aviso", "no_corresponde", "sin_revisar"].includes(a.estado) && Array.isArray(a.mensajes);
    return { kind: s.kind, label: s.label, ok: subidos.has(s.kind), ...(valid ? { analisis: { estado: a!.estado!, mensajes: a!.mensajes!.filter((m): m is string => typeof m === "string").slice(0, 4), at: String(a!.at ?? ""), ...(a!.ambasCaras === true ? { ambasCaras: true } : {}) } } : {}) };
  });
  // La solicitud de asociación es un documento obligatorio más del legajo, pero se firma online (no se sube un archivo).
  const papel = solicitudPapelRef(l.documentos) !== null;
  if (opts.solicitudFirmada !== undefined) docs.push({ kind: SOLICITUD_KIND, label: "Solicitud de asociación a la ONG", ok: opts.solicitudFirmada || papel });
  const nac = l.fecha_nacimiento;
  const nacFmt = nac && /^\d{4}-\d{2}-\d{2}$/.test(nac) ? nac.split("-").reverse().join("/") : null;
  const rows: RequestRow[] = [
    { label: "Nombre y apellido", value: v(l.contacts?.display_name) },
    { label: "DNI", value: v(l.dni) },
    { label: "Fecha de nacimiento", value: nacFmt },
    { label: "Edad", value: l.edad != null ? `${l.edad} años` : null },
    { label: "Teléfono", value: v(l.contacts?.phone) },
    { label: "Email", value: v(l.contacts?.email) },
    { label: "Código de vinculación", value: v(l.codigo_vinculacion) },
    { label: "Domicilio", value: v(l.domicilio) },
    { label: "Localidad", value: v(l.localidad) },
    { label: "Provincia", value: v(l.provincia) },
    { label: "Médico tratante", value: v(l.medico_tratante) },
    { label: "Matrícula", value: v(l.medico_matricula) },
    { label: "Diagnóstico", value: v(l.diagnostico) },
    { label: "Consentimiento vs. formulario", value: consentCheckText(l.consentimiento_doc) },
  ];
  if (!opts.forzar && !rows.slice(1).some((r) => r.value) && !hasConsent && !subidos.size) return null;
  return { leadId, papel, rows, hasConsent, djFirmada: Boolean(l.dj_firmada_at), texto: rows.map((r) => `${r.label}: ${r.value ?? "—"}`).join("\n"), docs, ...(opts.solicitudFirmada !== undefined ? { solicitudFirmada: opts.solicitudFirmada } : {}) };
}
