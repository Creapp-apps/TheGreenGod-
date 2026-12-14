import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { tenantHeaderSecret } from "@/lib/tenant/signed-header";

// Valores firmados (client_id y código de autorización): sin tabla, sin estado. Clave derivada del secreto del
// servidor con un contexto por uso, así un client_id no sirve de código ni al revés.
type Kind = "client" | "code";

// Secreto propio (MCP_OAUTH_SECRET, 32+ bytes) para que rotar el de ruteo no invalide los clientes ya registrados; sin él, se usa el de ruteo.
const secret = () => {
  const own = process.env.MCP_OAUTH_SECRET;
  return own && Buffer.byteLength(own, "utf8") >= 32 ? own : tenantHeaderSecret();
};
const key = (kind: Kind) => createHmac("sha256", secret()).update(`mcp-oauth:${kind}`).digest();
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function sign(kind: Kind, payload: Record<string, unknown>): string {
  const body = b64(JSON.stringify(payload));
  return `${body}.${b64(createHmac("sha256", key(kind)).update(body).digest())}`;
}

export function verify<T = Record<string, unknown>>(kind: Kind, value: string): T | null {
  if (typeof value !== "string" || value.length > 4000) return null;
  const [body, mac, ...rest] = value.split(".");
  if (!body || !mac || rest.length > 0) return null;
  const expected = createHmac("sha256", key(kind)).update(body).digest();
  let given: Buffer;
  try {
    given = Buffer.from(mac, "base64url");
  } catch {
    return null;
  }
  // b64(given) !== mac: el último carácter base64url tiene bits sobrantes; solo vale la forma canónica.
  if (given.length !== expected.length || b64(given) !== mac || !timingSafeEqual(given, expected)) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}
