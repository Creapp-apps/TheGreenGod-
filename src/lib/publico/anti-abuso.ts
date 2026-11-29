import { createHash } from "node:crypto";

/** true si el campo trampa vino relleno (= bot). */
export function checkHoneypot(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** Hash estable (sha256 hex) para guardar IP/identidad sin el dato crudo. */
export function hashId(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export function isRateLimited(recentCount: number, limit: number): boolean {
  return recentCount >= limit;
}
