// Detector de datos personales o secretos en el `meta` de la auditoría y de las alertas (lista corta de patrones).
// No es una garantía: la regla es que quien arma el meta mande ids, conteos y estados, nunca datos de personas.

export type SafeMeta = Record<string, string | number | boolean>;

const SENSITIVE_KEY = /(e-?mail|correo|phone|tel[eé]fono|celular|whatsapp|password|contrase|secret|token|api[_-]?key|authorization|cuit|dni)/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// 8 o más dígitos (con separadores habituales) seguidos: teléfono o documento
const PHONE = /\+?\d[\d\s().-]{6,}\d/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TOKEN = /(^|[^A-Za-z0-9])(eyJ[A-Za-z0-9_-]{5,}|(sk|pk|whsec|rk)_[A-Za-z0-9]{6,})|[A-Za-z0-9_\-+/=]{32,}|bearer\s/i;
const MAX_VALUE = 200;

function valueLooksSensitive(v: string | number | boolean): boolean {
  if (typeof v === "boolean") return false;
  if (typeof v === "number") return !Number.isFinite(v) || Math.abs(v) >= 1e9;
  if (v.length > MAX_VALUE) return true;
  const s = v.replace(UUID, "");
  return EMAIL.test(s) || PHONE.test(s) || TOKEN.test(s);
}

/** Devuelve la primera clave sospechosa (o null si el meta está limpio). Nunca devuelve el valor. */
export function findPiiInMeta(meta: Record<string, unknown> | undefined): string | null {
  if (!meta) return null;
  for (const [k, v] of Object.entries(meta)) {
    if (SENSITIVE_KEY.test(k)) return k;
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") return k;
    if (valueLooksSensitive(v)) return k;
  }
  return null;
}

// DNI argentino: 7 u 8 dígitos solos o con puntos (12.345.678)
const DNI = /(?<![\d.])(?:\d{1,2}\.\d{3}\.\d{3}|\d{7,8})(?![\d])/;

/** ¿El texto libre (motivo) parece traer un email, teléfono, token o DNI? Nunca devuelve el valor. */
export function findPiiInText(text: string): boolean {
  if (typeof text !== "string") return false;
  const s = text.replace(UUID, "");
  return EMAIL.test(s) || PHONE.test(s) || TOKEN.test(s) || DNI.test(s);
}
