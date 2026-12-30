// Documentos que la persona sube en el enlace de firma, antes de firmar la declaración jurada. Lógica pura.
// Mientras el enlace está vivo se guardan como referencias en el borrador (`doc_<tipo>` = «archivo|nombre»); al firmar pasan al lead.
import { PROOF_FILE_RE } from "@/lib/turnos/payment-proof";

export const DOC_KINDS = ["consentimiento", "dni_frente", "dni_dorso", "credencial_frente", "credencial_dorso"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export type DocRef = { file: string; name: string };

export const DOC_SLOTS: { kind: DocKind; label: string; hint: string; /** Tipo de documento del legajo al que pasa. */ legajoKind: string }[] = [
  { kind: "consentimiento", label: "Consentimiento informado", hint: "El consentimiento bilateral informado, firmado. Foto o PDF.", legajoKind: "consent_reprocann" },
  { kind: "dni_frente", label: "DNI · frente", hint: "La cara con tu foto, bien iluminada y sin reflejos.", legajoKind: "dni_frente" },
  { kind: "dni_dorso", label: "DNI · dorso", hint: "La cara con el domicilio y el código.", legajoKind: "dni_dorso" },
  { kind: "credencial_frente", label: "Credencial REPROCANN · frente", hint: "Captura o foto de tu credencial vigente.", legajoKind: "credencial" },
  { kind: "credencial_dorso", label: "Credencial REPROCANN · dorso", hint: "El dorso de la credencial (donde está el código QR).", legajoKind: "credencial_dorso" },
];

/** Clave del borrador donde queda la constancia (fecha ISO) de que la persona actualizó el lugar de cultivo en su REPROCANN. */
export const CULTIVO_KEY = "cultivo_ok";
/** Las credenciales no se pueden subir hasta confirmar el cambio de domicilio de cultivo. */
export const isCredencialKind = (k: DocKind) => k === "credencial_frente" || k === "credencial_dorso";
export const cultivoConfirmedAt = (data: Record<string, string | undefined>): string | null => {
  const v = data[CULTIVO_KEY];
  return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null;
};

export const isDocKind = (v: unknown): v is DocKind => (DOC_KINDS as readonly unknown[]).includes(v);
export const draftKey = (k: DocKind) => `doc_${k}`;

export const encodeDocRef = (r: DocRef) => `${r.file}|${r.name}`;

function decode(v: unknown): DocRef | null {
  if (typeof v !== "string") return null;
  const i = v.indexOf("|");
  if (i < 0) return null;
  const file = v.slice(0, i);
  if (!PROOF_FILE_RE.test(file)) return null;
  return { file, name: v.slice(i + 1).slice(0, 120) };
}

export function docsFromDraft(data: Record<string, string | undefined>): Partial<Record<DocKind, DocRef>> {
  const out: Partial<Record<DocKind, DocRef>> = {};
  for (const k of DOC_KINDS) {
    const r = decode(data[draftKey(k)]);
    if (r) out[k] = r;
  }
  return out;
}

export const faltantes = (docs: Partial<Record<DocKind, DocRef>>) => DOC_SLOTS.filter((s) => !docs[s.kind]);

/** Lo que se guarda en el lead: el consentimiento en su columna de siempre y el resto en `documentos` (null si no hay). */
export function documentosForLead(docs: Partial<Record<DocKind, DocRef>>, cultivoAt?: string | null): { consentimiento_doc: DocRef | null; documentos: (Partial<Record<Exclude<DocKind, "consentimiento">, DocRef>> & { cultivo_confirmado?: string }) | null } {
  const { consentimiento, ...rest } = docs;
  // Constancia de que la persona declaró haber puesto la dirección de cultivo de la ONG en su REPROCANN (no es un archivo).
  const extra = cultivoAt ? { cultivo_confirmado: cultivoAt } : {};
  return { consentimiento_doc: consentimiento ?? null, documentos: Object.keys(rest).length || cultivoAt ? { ...rest, ...extra } : null };
}

/** Carpeta del almacenamiento donde queda cada tipo (el consentimiento conserva la de siempre). */
export const docDir = (k: DocKind) => (k === "consentimiento" ? "consentimientos" : "documentos");

/**
 * Clave (dentro de `leads.documentos`) de la hoja «Nota de solicitud de membresía / Declaración jurada» firmada en papel y mandada
 * como foto o PDF. No es un DocKind (no la pide el enlace público): la carga el equipo y cubre la solicitud y la declaración jurada.
 */
export const SOLICITUD_PAPEL_KEY = "solicitud_papel";

/** Referencia al archivo de la hoja firmada en papel, o null si no hay (o no tiene forma válida). */
export function solicitudPapelRef(documentos: unknown): DocRef | null {
  const r = (documentos && typeof documentos === "object" ? (documentos as Record<string, unknown>)[SOLICITUD_PAPEL_KEY] : null) as { file?: unknown; name?: unknown } | null | undefined;
  if (!r || typeof r.file !== "string" || !PROOF_FILE_RE.test(r.file)) return null;
  return { file: r.file, name: typeof r.name === "string" && r.name ? r.name.slice(0, 120) : "Solicitud firmada en papel" };
}

export type LeadDocEntry = { kind: DocKind; legajoKind: string; dir: string; file: string; name: string };

/** Documentos de un lead (columnas `consentimiento_doc` y `documentos`) listos para pasar al legajo. Ignora lo que no tenga forma válida. */
export function leadDocEntries(lead: { consentimiento_doc?: unknown; documentos?: unknown } | null | undefined): LeadDocEntry[] {
  const raw: Partial<Record<DocKind, unknown>> = { consentimiento: lead?.consentimiento_doc, ...((lead?.documentos && typeof lead.documentos === "object" ? lead.documentos : {}) as Record<string, unknown>) };
  const out: LeadDocEntry[] = [];
  for (const s of DOC_SLOTS) {
    const r = raw[s.kind] as { file?: unknown; name?: unknown } | null | undefined;
    if (!r || typeof r.file !== "string" || !PROOF_FILE_RE.test(r.file)) continue;
    out.push({ kind: s.kind, legajoKind: s.legajoKind, dir: docDir(s.kind), file: r.file, name: typeof r.name === "string" && r.name ? r.name.slice(0, 120) : s.label });
  }
  return out;
}
