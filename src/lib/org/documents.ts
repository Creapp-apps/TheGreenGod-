// Documentación de la ONG. Obligatorios: el estatuto y, según la persona tenga o no la inscripción en el REPROCANN,
// la inscripción (TENGO) o el recurso de amparo (NO TENGO). No hay otros documentos: la lista se
// ajusta acá (sin migraciones). Mientras falte algún obligatorio, el panel mantiene la alerta.

export type OrgDocDef = { key: string; title: string; description: string };

/** ¿La ONG tiene la inscripción en el REPROCANN? Con "no_tengo" se exige el recurso de amparo en su lugar. */
export type ReprocannStatus = "tengo" | "no_tengo";
export const REPROCANN_PREF_KEY = "org_docs_reprocann";
export const parseReprocannStatus = (v: unknown): ReprocannStatus => (v === "no_tengo" ? "no_tengo" : "tengo");

export const ORG_DOCS: OrgDocDef[] = [
  { key: "estatuto", title: "Estatuto de constitución de la ONG", description: "Estatuto de la asociación, con la constancia de su inscripción." },
  { key: "reprocann_ong", title: "Inscripción en el REPROCANN", description: "Constancia de inscripción de la organización ante el REPROCANN." },
  { key: "amparo", title: "Recurso de amparo", description: "Presentación del recurso de amparo, para la ONG que no tiene la inscripción en el REPROCANN." },
];

export const ORG_DOC_KEYS = new Set(ORG_DOCS.map((d) => d.key));

/** Claves obligatorias según el estado del REPROCANN. */
export function requiredDocKeys(status: ReprocannStatus = "tengo"): string[] {
  return ["estatuto", status === "no_tengo" ? "amparo" : "reprocann_ong"];
}

export const DOC_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxFilesPerDoc: 6,
  types: { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>,
} as const;

/** Documentos obligatorios que todavía no tienen ningún archivo cargado. */
export function missingDocs(uploadedKeys: Iterable<string>, status: ReprocannStatus = "tengo"): OrgDocDef[] {
  const have = new Set(uploadedKeys);
  const req = new Set(requiredDocKeys(status));
  return ORG_DOCS.filter((d) => req.has(d.key) && !have.has(d.key));
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Nombre de archivo apto para mostrar: sin rutas ni caracteres de control, con tope de largo. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (clean || "documento").slice(0, 120);
}
