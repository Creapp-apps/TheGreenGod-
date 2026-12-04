import "server-only";
import { createServerClient } from "@/lib/supabase/server";

/**
 * Qué pide la pantalla de MFA del superadmin (spec §7.4: MFA obligatorio). Solo lee: un GET no crea ni borra factores.
 * - verify: ya tiene un factor TOTP verificado → pedir el código (challenge + verify).
 * - enroll: no tiene → la pantalla ofrece generar el QR (acción startEnroll) y pedir el primer código.
 *   Un factor sin verificar no se puede "reusar": Supabase da el QR y la clave solo al enrolar.
 * Quien llama ya validó la sesión de superadmin (requirePlatformSession).
 */
export type MfaStep = { mode: "verify"; factorId: string } | { mode: "enroll" } | { mode: "error" };

export async function prepareMfa(): Promise<MfaStep> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) {
    console.error("[plataforma] listFactors falló");
    return { mode: "error" };
  }
  const verified = data.totp.find((f) => f.status === "verified");
  return verified ? { mode: "verify", factorId: verified.id } : { mode: "enroll" };
}
