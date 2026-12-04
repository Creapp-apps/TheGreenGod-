import { domainToASCII } from "node:url";
import { DEFAULT_TENANT_SLUG } from "./constants";
import { isValidSlug } from "./slugs";

export type HostConfig = {
  rootDomain: string;
  platformHost: string;
  devTenantSlug: string | null;
  production: boolean;
};

export type HostClass =
  | { kind: "platform" }
  | { kind: "subdomain"; slug: string }
  | { kind: "custom"; hostname: string }
  | { kind: "unknown" };

/** Config de ruteo por Host desde el entorno. Lanza si falta MIONG_ROOT_DOMAIN o PLATFORM_HOST. */
export function hostConfigFromEnv(env: Record<string, string | undefined> = process.env): HostConfig {
  const rootDomain = normalizeHost(env.MIONG_ROOT_DOMAIN);
  const platformHost = normalizeHost(env.PLATFORM_HOST);
  if (!rootDomain) throw new Error("Falta MIONG_ROOT_DOMAIN");
  if (!platformHost) throw new Error("Falta PLATFORM_HOST");
  const production = env.NODE_ENV === "production";
  // DEV_TENANT_SLUG solo rige fuera de producción: en producción nunca hay ONG "por defecto".
  const devTenantSlug = production ? null : (env.DEV_TENANT_SLUG ?? DEFAULT_TENANT_SLUG);
  return { rootDomain, platformHost, devTenantSlug, production };
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Minúsculas, sin puerto ni punto final. Devuelve null si no es un hostname válido (incluye IPv6 entre corchetes). */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  let h = raw.trim().toLowerCase();
  if (h.startsWith("[")) return null; // IPv6 literal: nunca es un hostname de ONG
  h = h.replace(/:\d*$/, "").replace(/\.$/, "");
  if (!h || h.length > 253) return null;
  // domainToASCII trunca en `/`, `?`, `#`: se rechazan antes los separadores y caracteres de control.
  if (/[\s\u0000-\u001f/\\?#@:%]/.test(h)) return null;
  const ascii = domainToASCII(h);
  if (!ascii || ascii.length > 253) return null;
  if (!ascii.split(".").every((l) => LABEL.test(l))) return null;
  return ascii;
}

/** Clasifica el Host de un request: plataforma, subdominio de ONG, dominio propio o desconocido. */
export function classifyHost(host: string | null, cfg: HostConfig): HostClass {
  const h = normalizeHost(host);
  if (!h) return { kind: "unknown" };
  if (h === cfg.platformHost) return { kind: "platform" };

  // IP literal o localhost: solo en desarrollo, y apuntan a la ONG de desarrollo.
  if (IPV4.test(h) || h === "localhost") {
    if (!cfg.production && cfg.devTenantSlug) return { kind: "subdomain", slug: cfg.devTenantSlug };
    return { kind: "unknown" };
  }

  if (h === cfg.rootDomain) return { kind: "unknown" };
  const suffix = `.${cfg.rootDomain}`;
  if (h.endsWith(suffix)) {
    const prefix = h.slice(0, -suffix.length);
    // Exactamente una etiqueta delante de la raíz, y que sea un slug válido (excluye www, admin, etc.).
    if (prefix.includes(".") || !isValidSlug(prefix)) return { kind: "unknown" };
    return { kind: "subdomain", slug: prefix };
  }
  return { kind: "custom", hostname: h };
}
