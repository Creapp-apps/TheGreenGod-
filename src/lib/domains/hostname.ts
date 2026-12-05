import { domainToASCII } from "node:url";
import { normalizeHost, type HostConfig } from "@/lib/tenant/host";

/** 253 menos `_miong-verify.` (14): el nombre del TXT de verificación también tiene que entrar en 253. */
export const MAX_HOSTNAME = 239;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
/** TLDs reservados (RFC 2606/6761): no resuelven en internet. */
const RESERVED_TLDS: ReadonlySet<string> = new Set(["local", "test", "example", "invalid", "localhost"]);
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Hostname de un dominio propio cargado por el Presidente. Devuelve el hostname normalizado (minúsculas, punycode)
 * o null si no es aceptable. Rechaza: IP, localhost, puerto, ruta, usuario, comodín, espacios, punto final,
 * punycode inválido, TLD reservado (.local, .test, .example, .invalid), TLD numérico, etiquetas > 63 o total > 239, un solo nivel (sin punto), la raíz propia
 * (`miong.com.ar` y todo `*.miong.com.ar`), el host de plataforma y `*.vercel.app`.
 */
export function normalizeCustomHostname(raw: string, cfg: HostConfig): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (!s || s.length > MAX_HOSTNAME) return null;
  // Se rechaza ANTES de normalizar: normalizeHost descartaría en silencio el puerto y el punto final.
  if (/[\s\u0000-\u001f/\\?#@:%*[\]]/.test(s) || s.endsWith(".") || s.startsWith(".") || s.includes("..")) return null;
  const ascii = domainToASCII(s);
  if (!ascii || ascii.length > MAX_HOSTNAME) return null;
  const h = normalizeHost(ascii);
  if (!h || h !== ascii) return null;
  const labels = h.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  if (IPV4.test(h) || /^\d+$/.test(labels[labels.length - 1])) return null;
  if (h === "localhost" || h.endsWith(".localhost")) return null;
  if (h === cfg.platformHost || h === cfg.rootDomain || h.endsWith(`.${cfg.rootDomain}`)) return null;
  if (RESERVED_TLDS.has(labels[labels.length - 1])) return null;
  if (h === "vercel.app" || h.endsWith(".vercel.app")) return null;
  return h;
}
