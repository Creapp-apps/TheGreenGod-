import { createHash, randomBytes } from "node:crypto";

const HOUR_MS = 3600_000;

/** Token de un solo uso (32 bytes, base64url = 43 chars). En base se guarda solo el hash. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

/** SHA-256 en hex del token. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Vencimiento: invitación 24 h, restablecimiento de contraseña 1 h. */
export function tokenExpiry(kind: "invite" | "reset", now: Date = new Date()): Date {
  return new Date(now.getTime() + (kind === "invite" ? 24 : 1) * HOUR_MS);
}
