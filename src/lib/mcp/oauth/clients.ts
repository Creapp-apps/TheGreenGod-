import "server-only";
import { sign, verify } from "./signed";

// Registro dinámico de clientes (RFC 7591), sin guardar nada: el client_id ES el registro firmado (nombre + redirecciones).
// Abierto a cualquiera, así que no da ningún permiso: quien manda es la persona en la pantalla de autorización, que ve
// el nombre y el destino. Las redirecciones tienen que ser https (o localhost) y se comparan exactas.
export type OAuthClient = { name: string; redirectUris: string[] };

const MAX_URIS = 5;
const ALLOWED_HOSTS = ["claude.ai", "claude.com", "localhost", "127.0.0.1", "[::1]"];

export function validRedirectUri(u: unknown): u is string {
  if (typeof u !== "string" || u.length > 300) return false;
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  // Solo los sitios de los asistentes conocidos (o un puerto local): con registro abierto, cualquier destino sería un desvío de phishing.
  if (!ALLOWED_HOSTS.includes(url.hostname)) return false;
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  return url.protocol === "https:" || (url.protocol === "http:" && local);
}

export type RegisterResult = { ok: true; response: Record<string, unknown> } | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata" };

export function registerClient(body: unknown): RegisterResult {
  const b = (body && typeof body === "object" ? body : {}) as { client_name?: unknown; redirect_uris?: unknown };
  if (!Array.isArray(b.redirect_uris) || b.redirect_uris.length === 0 || b.redirect_uris.length > MAX_URIS) return { ok: false, error: "invalid_redirect_uri" };
  if (!b.redirect_uris.every(validRedirectUri)) return { ok: false, error: "invalid_redirect_uri" };
  const redirectUris = [...new Set(b.redirect_uris as string[])];
  // Nombre mostrado a la persona: solo texto corto y sin caracteres de control.
  const name = (typeof b.client_name === "string" ? b.client_name : "").replace(/[\u0000-\u001f\u007f<>​-‏‪-‮⁦-⁩]/g, "").trim().slice(0, 60) || "Asistente";
  const clientId = `tggc_${sign("client", { n: name, r: redirectUris })}`;
  return {
    ok: true,
    response: {
      client_id: clientId,
      client_name: name,
      redirect_uris: redirectUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
  };
}

export function readClient(clientId: unknown): OAuthClient | null {
  if (typeof clientId !== "string" || !clientId.startsWith("tggc_")) return null;
  const p = verify<{ n?: unknown; r?: unknown }>("client", clientId.slice(5));
  if (!p || typeof p.n !== "string" || !Array.isArray(p.r) || !p.r.every(validRedirectUri)) return null;
  return { name: p.n, redirectUris: p.r as string[] };
}
