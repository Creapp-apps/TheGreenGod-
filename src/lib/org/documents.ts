// Documentación que la ONG tiene que tener cargada. La lista es el punto de partida y se ajusta
// acá (sin migraciones) cuando se defina la documentación exacta. Mientras falte al menos uno,
// el panel mantiene la alerta.

export type OrgDocDef = { key: string; title: string; description: string };

export const ORG_DOCS: OrgDocDef[] = [
  { key: "estatuto", title: "Estatuto social", description: "Estatuto de la asociación, con la constancia de su inscripción." },
  { key: "personeria", title: "Personería jurídica", description: "Resolución que otorga la personería (IGJ o la autoridad de tu provincia)." },
  { key: "acta_autoridades", title: "Acta de designación de autoridades", description: "Acta vigente con las autoridades actuales de la comisión directiva." },
  { key: "cuit", title: "Constancia de CUIT", description: "Constancia de inscripción ante ARCA (ex AFIP)." },
  { key: "exencion", title: "Exención impositiva", description: "Certificado de exención en Ganancias, si corresponde a la ONG." },
  { key: "reprocann_ong", title: "Inscripción en el REPROCANN", description: "Constancia de inscripción de la organización ante el REPROCANN." },
  { key: "habilitacion", title: "Habilitación municipal", description: "Habilitación del local o sede donde funciona el club." },
  { key: "domicilio", title: "Comprobante del domicilio", description: "Contrato de alquiler o título de propiedad de la sede." },
  { key: "dni_autoridades", title: "DNI de las autoridades", description: "Documento de identidad de presidente/a, secretario/a y tesorero/a." },
  { key: "reglamento", title: "Reglamento interno", description: "Reglamento del club y de sus socios." },
  { key: "balance", title: "Último balance y memoria", description: "Balance y memoria aprobados por la asamblea." },
  { key: "datos_personales", title: "Registro de bases de datos", description: "Inscripción ante la AAIP (Ley 25.326), por el tratamiento de datos de salud." },
  { key: "seguro", title: "Seguro de responsabilidad civil", description: "Póliza vigente de la sede o la actividad." },
];

export const ORG_DOC_KEYS = new Set(ORG_DOCS.map((d) => d.key));

export const DOC_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxFilesPerDoc: 6,
  types: { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>,
} as const;

/** Documentos requeridos que todavía no tienen ningún archivo cargado. */
export function missingDocs(uploadedKeys: Iterable<string>): OrgDocDef[] {
  const have = new Set(uploadedKeys);
  return ORG_DOCS.filter((d) => !have.has(d.key));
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
