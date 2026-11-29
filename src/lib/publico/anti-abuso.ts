import { createHmac } from "node:crypto";

/** true si el campo trampa vino relleno (= bot). */
export function checkHoneypot(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Pepper para el HMAC. En producción definir RATE_LIMIT_PEPPER; el fallback
 * es solo para desarrollo/tests (no secreto, no usar en prod).
 */
const DEV_PEPPER = "dev-only-pepper-change-me";

let avisoPepperEmitido = false;

/** HMAC-SHA256 hex con pepper: estable, y no reversible por fuerza bruta sin el pepper. */
export function hashId(raw: string): string {
  const pepper = process.env.RATE_LIMIT_PEPPER || DEV_PEPPER;
  if (
    pepper === DEV_PEPPER &&
    process.env.NODE_ENV === "production" &&
    !avisoPepperEmitido
  ) {
    avisoPepperEmitido = true;
    console.warn(
      "RATE_LIMIT_PEPPER no está seteada en producción; usando pepper de desarrollo (inseguro). Configurala.",
    );
  }
  return createHmac("sha256", pepper).update(raw).digest("hex");
}

export function isRateLimited(recentCount: number, limit: number): boolean {
  return recentCount >= limit;
}
