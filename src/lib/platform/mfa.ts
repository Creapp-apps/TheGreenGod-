import "server-only";
import { createServerClient } from "@/lib/supabase/server";

/**
 * Qué pide la pantalla de MFA del superadmin (spec §7.4: MFA obligatorio).
 * - verify: ya tiene un factor TOTP verificado → pedir el código (challenge + verify).
 * - enroll: no tiene → se enrola uno nuevo (QR y secreto) y se pide el primer código, que lo verifica.
 * Los factores TOTP sin verificar que quedaron de intentos anteriores se borran antes de enrolar uno nuevo.
 * Quien llama ya validó la sesión de superadmin (requirePlatformSession).
 */
export type MfaStep =
  | { mode: "verify"; factorId: string }
  | { mode: "enroll"; factorId: string; qrCode: string; secret: string }
  | { mode: "error" };

export async function prepareMfa(): Promise<MfaStep> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) {
    console.error("[plataforma] listFactors falló");
    return { mode: "error" };
  }
  const verified = data.totp.find((f) => f.status === "verified");
  if (verified) return { mode: "verify", factorId: verified.id };

  for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data: en, error: ee } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Panel de plataforma" });
  if (ee || !en) {
    console.error("[plataforma] enroll falló");
    return { mode: "error" };
  }
  return { mode: "enroll", factorId: en.id, qrCode: en.totp.qr_code, secret: en.totp.secret };
}
