import { createHmac, timingSafeEqual } from "node:crypto";
import { normalizeHost } from "./host";
import type { ResolvedTenant } from "./host-cache";

/**
 * Headers que el proxy fija en cada request con la ONG resuelta por el Host (spec §8, spike S5).
 * Nunca se confía en los que manda el cliente: el proxy borra todo `x-tenant-*` entrante antes de firmar.
 */
export const TENANT_HEADERS = {
  id: "x-tenant-id",
  slug: "x-tenant-slug",
  host: "x-tenant-host",
  name: "x-tenant-name",
  sig: "x-tenant-sig",
} as const;

const PREFIX = "x-tenant-";
const VERSION = "v1";
const MIN_SECRET_BYTES = 32;

/** Secreto de servidor para firmar los headers. Lanza si falta o mide menos de 32 bytes (falla cerrado). */
export function tenantHeaderSecret(env: Record<string, string | undefined> = process.env): string {
  const secret = env.TENANT_HEADER_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < MIN_SECRET_BYTES) {
    throw new Error(`TENANT_HEADER_SECRET falta o mide menos de ${MIN_SECRET_BYTES} bytes`);
  }
  return secret;
}

/**
 * HMAC-SHA256 (base64url) de `v1|id|slug|host|encodeURIComponent(name)`. La firma incluye el host:
 * un header copiado de una ONG no vale en el host de otra.
 */
export function signTenant(t: ResolvedTenant, secret: string): string {
  // `|` separa los campos: si id, slug o host lo trajeran, dos tenants distintos firmarían igual.
  // El nombre no hace falta: viaja con encodeURIComponent, que codifica `|`.
  if ([t.id, t.slug, t.host].some((v) => v.includes("|"))) throw new Error("signTenant: `|` no permitido en id, slug ni host");
  return createHmac("sha256", secret)
    .update(`${VERSION}|${t.id}|${t.slug}|${t.host}|${encodeURIComponent(t.name)}`)
    .digest("base64url");
}

/** Borra todo header cuyo nombre empiece con `x-tenant-` (Headers ya compara sin distinguir mayúsculas). */
export function stripTenantHeaders(h: Headers): void {
  // Se copian las claves antes de borrar: borrar mientras se itera saltea entradas.
  for (const key of [...h.keys()]) {
    if (key.toLowerCase().startsWith(PREFIX)) h.delete(key);
  }
}

/** Escribe la ONG firmada. Borra antes todo `x-tenant-*` (incluidos los inyectados por el cliente). */
export function writeTenantHeaders(h: Headers, t: ResolvedTenant, secret: string): void {
  stripTenantHeaders(h);
  h.set(TENANT_HEADERS.id, t.id);
  h.set(TENANT_HEADERS.slug, t.slug);
  h.set(TENANT_HEADERS.host, t.host);
  // Los valores de header son ByteString: el nombre (con tildes) viaja codificado.
  h.set(TENANT_HEADERS.name, encodeURIComponent(t.name));
  h.set(TENANT_HEADERS.sig, signTenant(t, secret));
}

const decode = (v: string): string | null => {
  try {
    return decodeURIComponent(v);
  } catch {
    return null;
  }
};

/**
 * Lee y verifica la ONG firmada. Devuelve null (nunca lanza) si falta algún campo, la firma no cierra
 * (comparación en tiempo constante) o el host firmado no es el `Host` real del request.
 * Solo se mira `Host`: `X-Forwarded-Host`, `Forwarded` y `X-Original-Host` se ignoran (S5).
 */
export function readSignedTenant(h: Headers, secret: string): ResolvedTenant | null {
  const id = h.get(TENANT_HEADERS.id);
  const slug = h.get(TENANT_HEADERS.slug);
  const host = h.get(TENANT_HEADERS.host);
  const rawName = h.get(TENANT_HEADERS.name);
  const sig = h.get(TENANT_HEADERS.sig);
  if (!id || !slug || !host || rawName === null || !sig) return null;

  const realHost = normalizeHost(h.get("host"));
  if (!realHost || realHost !== host) return null;

  const name = decode(rawName);
  if (name === null) return null;

  const tenant: ResolvedTenant = { id, slug, host, name };
  // Un `|` en id o slug (inyectado por el cliente) no puede tener firma válida: null, sin lanzar.
  if (id.includes("|") || slug.includes("|")) return null;
  const expected = Buffer.from(signTenant(tenant, secret), "utf8");
  const given = Buffer.from(sig, "utf8");
  // timingSafeEqual lanza si los largos difieren: se descarta antes (el largo no es secreto).
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return tenant;
}
