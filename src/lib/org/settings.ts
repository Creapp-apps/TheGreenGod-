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

/** Solo el formato de cada campo; qué es obligatorio lo decide cada sección (orgSchemaFor). */
const orgBase = z.object({
  legal_name: optText,
  display_name: optText,
  cuit: z
    .preprocess(emptyToNull, z.string().nullable())
    .refine((v) => v === null || isValidCuit(v), "El CUIT no es válido."),
  /** N° de inscripción de la ONG ante REPROCANN: figura en la declaración jurada del paciente. */
  reprocann_registration: optText,
  /** Dirección de cultivo de la ONG: la que cada paciente tiene que poner como lugar de cultivo en su REPROCANN antes de subir la credencial. */
  cultivo_address: optText,
  /** Datos de cobro que ve el paciente al pagar su pedido de dispensa. */
  pago_alias: optText,
  pago_cbu: optText,
  pago_titular: optText,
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

export type OrgSection = "legal" | "contacto";

/** Qué tiene que completar la ONG en cada pantalla (alimenta los «Obligatorio» y el badge del menú). */
export const ORG_REQUIRED: Record<OrgSection, readonly (keyof OrgSettings)[]> = {
  legal: ["legal_name", "cuit", "reprocann_registration", "cultivo_address"],
  contacto: ["legal_address", "city", "province", "contact_email", "contact_phone"],
};

const REQUIRED_MESSAGES: Partial<Record<keyof OrgSettings, string>> = {
  legal_name: "Ingresá la razón social.",
  cuit: "Ingresá el CUIT.",
  reprocann_registration: "Ingresá el N° de inscripción REPROCANN.",
  cultivo_address: "Ingresá la dirección de cultivo.",
};

const requireKeys = (keys: readonly (keyof OrgSettings)[]) =>
  (data: Record<string, unknown>, ctx: z.RefinementCtx) => {
    for (const k of keys) {
      if (data[k] === null || data[k] === undefined) {
        ctx.addIssue({ code: "custom", path: [k], message: REQUIRED_MESSAGES[k] ?? "Este dato es obligatorio." });
      }
    }
  };

/** Esquema de una pantalla: formato de todo + obligatorios de esa sección (no de la otra, para no trabar el guardado). */
export const orgSchemaFor = (section: OrgSection) => orgBase.superRefine(requireKeys(ORG_REQUIRED[section]));

/** Esquema histórico: razón social y CUIT (los mínimos para emitir documentos). */
export const orgSchema = orgBase.superRefine(requireKeys(["legal_name", "cuit"]));

export type OrgSettingsInput = z.input<typeof orgBase>;
/** Salida validada del formulario. */
export type OrgFormOutput = z.output<typeof orgBase>;
/** Lo que está guardado: todo opcional (puede no haberse configurado todavía). */
export type OrgSettings = {
  legal_name: string | null;
  display_name: string | null;
  cuit: string | null;
  reprocann_registration: string | null;
  cultivo_address: string | null;
  pago_alias: string | null;
  pago_cbu: string | null;
  pago_titular: string | null;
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
  cultivo_address: null,
  pago_alias: null,
  pago_cbu: null,
  pago_titular: null,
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
    cultivo_address: str("cultivo_address"),
    pago_alias: str("pago_alias"),
    pago_cbu: str("pago_cbu"),
    pago_titular: str("pago_titular"),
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

/** Cantidad de datos obligatorios de una sección que faltan (badge del menú de Ajustes). */
export function countMissingOrg(o: OrgSettings, section: OrgSection): number {
  return ORG_REQUIRED[section].filter((k) => {
    const v = o[k];
    return v === null || v === undefined || v === "" || (k === "cuit" && !isValidCuit(String(v)));
  }).length;
}

/** Los datos mínimos para poder emitir documentos legales. */
export function orgIsComplete(o: OrgSettings): boolean {
  return Boolean(o.legal_name && o.cuit && isValidCuit(o.cuit));
}
