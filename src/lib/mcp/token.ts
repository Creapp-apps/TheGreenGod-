import { createHash, randomBytes } from "node:crypto";

const PREFIX = "tgg_mcp_";
const TOKEN_RE = /^tgg_mcp_[A-Za-z0-9_-]{43}$/;

/** Credencial de una conexión: se muestra una sola vez; en base solo queda el hash. */
export function generateToken(): { token: string; hash: string } {
  const token = PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Token de una cabecera `Authorization: Bearer <token>`; null si no tiene exactamente esa forma. */
export function parseBearer(header: string | null): string | null {
  if (!header) return null;
  const m = /^bearer\s+(\S+)$/i.exec(header.trim());
  return m && TOKEN_RE.test(m[1]) ? m[1] : null;
}
