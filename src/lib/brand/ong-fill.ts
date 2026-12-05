import { sanitizeMetaText } from "./sanitize";

/**
 * Placeholders {{ong.*}} de los textos con el nombre de la ONG. Módulo PURO (sin server-only): lo usa también la
 * vista previa del editor. La lectura por ONG vive en ong-text.ts.
 */
export type OngTextVars = {
  name: string;
  legalName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
};

const VALUE_MAX = 200;
const PLACEHOLDER = /\{\{ong\.(name|legalName|email|phone|address)\}\}/g;

/** Valor apto para un texto: sin control/bidi, largo acotado y sin `{{` (así nunca puede formar un placeholder). */
function safeValue(v: string | null): string {
  return sanitizeMetaText(v, VALUE_MAX).replace(/\{\{/g, "{ {");
}

/**
 * Reemplaza {{ong.name}}, {{ong.legalName}}, {{ong.email}}, {{ong.phone}}, {{ong.address}} en UNA pasada: el valor
 * insertado no se vuelve a interpretar. Valor nulo → "". Placeholders desconocidos quedan tal cual y NUNCA lanzan
 * (ni en producción ni en test): un texto con `{{ong.x}}` visible es un bug de contenido, no un motivo para caer.
 */
export function fillOng(template: string, ong: OngTextVars): string {
  return template.replace(PLACEHOLDER, (_m, key: keyof OngTextVars) => safeValue(ong[key]));
}

/** fillOng sobre todos los valores de un objeto plano de textos. */
export function fillOngRecord(rec: Record<string, string>, ong: OngTextVars): Record<string, string> {
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, fillOng(v, ong)]));
}
