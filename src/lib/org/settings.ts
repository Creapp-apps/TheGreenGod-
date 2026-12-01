import { z } from "zod";

// Datos propios de la ONG. Se cargan desde Ajustes y los usan los documentos
// que se generan (p. ej. la Declaración Jurada del paciente). Viven en
// business_settings con esta key.
export const ORG_SETTINGS_KEY = "organization";

const emptyToNull = (v: unknown) =>
  v === "" || v === undefined || v === null
    ? null
    : typeof v === "string"
      ? v.trim() || null
      : v;

const optText = z.preprocess(emptyToNull, z.string().max(200).nullable());

/** Solo dígitos del CUIT/CUIL. */
export function normalizeCuit(raw: string): string {
  return raw.replace(/\D/g, "");
}

/** Segmentos del CUIT: tipo (2) + número (8) + dígito verificador (1). */
export const CUIT_SEGMENTS = [2, 8, 1] as const;

/** Parte un CUIT (con o sin guiones) en sus 3 segmentos. Tolera valores incompletos. */
export function splitCuit(value: string): [string, string, string] {
  if (value.includes("-")) {
    const [a = "", b = "", c = ""] = value.split("-").map((x) => x.replace(/\D/g, ""));
    return [a.slice(0, 2), b.slice(0, 8), c.slice(0, 1)];
  }
  const d = normalizeCuit(value);
  return [d.slice(0, 2), d.slice(2, 10), d.slice(10, 11)];
}

/** Une los segmentos con guiones, sin dejar guiones colgando al final. */
export function joinCuit(parts: readonly string[]): string {
  return parts.join("-").replace(/-+$/, "");
}

/** "20-12345678-6" desde 11 dígitos. */
export function formatCuit(digits: string): string {
  const d = normalizeCuit(digits);
  return d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : digits;
}

/** Valida longitud y dígito verificador (módulo 11) del CUIT. */
export function isValidCuit(raw: string): boolean {
  const d = normalizeCuit(raw);
  if (d.length !== 11) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((acc, wi, i) => acc + wi * Number(d[i]), 0);
  let dv = 11 - (sum % 11);
  if (dv === 11) dv = 0;
  if (dv === 10) return false;
  return dv === Number(d[10]);
}

export const orgSchema = z.object({
  legal_name: z.preprocess(emptyToNull, z.string().max(200).nullable()).refine((v) => v !== null, "Ingresá la razón social."),
  display_name: optText,
  cuit: z
    .preprocess(emptyToNull, z.string().nullable())
    .refine((v) => v !== null, "Ingresá el CUIT.")
    .refine((v) => v === null || isValidCuit(v), "El CUIT no es válido."),
  /** N° de inscripción de la ONG ante REPROCANN. Opcional: si está, figura en la DJ. */
  reprocann_registration: optText,
  legal_address: optText,
  city: optText,
  province: optText,
  contact_email: z.preprocess(emptyToNull, z.string().email("Email inválido.").nullable()),
  contact_phone: optText,
  /** Qué datos de contacto se muestran en el pie de página del sitio. */
  show_address: z.boolean().default(true),
  show_email: z.boolean().default(true),
  show_phone: z.boolean().default(true),
});

export type OrgSettingsInput = z.input<typeof orgSchema>;
/** Salida validada del formulario (razón social y CUIT ya son obligatorios). */
export type OrgFormOutput = z.output<typeof orgSchema>;
/** Lo que está guardado: todo opcional (puede no haberse configurado todavía). */
export type OrgSettings = {
  legal_name: string | null;
  display_name: string | null;
  cuit: string | null;
  reprocann_registration: string | null;
  legal_address: string | null;
  city: string | null;
  province: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  show_address: boolean;
  show_email: boolean;
  show_phone: boolean;
};

export const EMPTY_ORG: OrgSettings = {
  legal_name: null,
  display_name: null,
  cuit: null,
  reprocann_registration: null,
  legal_address: null,
  city: null,
  province: null,
  contact_email: null,
  contact_phone: null,
  show_address: true,
  show_email: true,
  show_phone: true,
};

/** Lee el jsonb guardado de forma tolerante: campos desconocidos o inválidos se ignoran. */
export function parseOrg(value: unknown): OrgSettings {
  if (!value || typeof value !== "object") return { ...EMPTY_ORG };
  const v = value as Record<string, unknown>;
  const str = (k: string) => (typeof v[k] === "string" && (v[k] as string).trim() ? (v[k] as string).trim() : null);
  return {
    legal_name: str("legal_name"),
    display_name: str("display_name"),
    cuit: str("cuit"),
    reprocann_registration: str("reprocann_registration"),
    legal_address: str("legal_address"),
    city: str("city"),
    province: str("province"),
    contact_email: str("contact_email"),
    contact_phone: str("contact_phone"),
    // Por defecto se muestran; solo se ocultan si se guardó explícitamente en false.
    show_address: v.show_address !== false,
    show_email: v.show_email !== false,
    show_phone: v.show_phone !== false,
  };
}

/** Los datos mínimos para poder emitir documentos legales. */
export function orgIsComplete(o: OrgSettings): boolean {
  return Boolean(o.legal_name && o.cuit && isValidCuit(o.cuit));
}
