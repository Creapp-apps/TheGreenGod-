"use server";

import { redirect } from "next/navigation";
import { requirePlatformSession } from "@/lib/platform/auth";
import { createServerClient } from "@/lib/supabase/server";

const ERROR_CODIGO = "El código no es válido. Probá con el que muestra la app ahora.";
const ERROR_ENROLAR = "No pudimos generar el código QR. Probá de nuevo en unos minutos.";

export type EnrollResult = { factorId: string; qrCode: string; secret: string } | { error: string };

/**
 * Enrola un factor TOTP nuevo (botón "Generar código QR"). Antes borra los TOTP sin verificar que quedaron de
 * intentos anteriores. Si ya hay un factor verificado, no enrola otro (se entra con el código de ese).
 */
export async function startEnroll(): Promise<EnrollResult> {
  await requirePlatformSession();
  const supabase = await createServerClient();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) {
    console.error("[plataforma] listFactors falló");
    return { error: ERROR_ENROLAR };
  }
  if (data.totp.some((f) => f.status === "verified")) {
    return { error: "Ya tenés la verificación activada. Recargá la página y escribí el código de tu app." };
  }
  for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data: en, error: ee } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Panel de plataforma" });
  if (ee || !en) {
    console.error("[plataforma] enroll falló");
    return { error: ERROR_ENROLAR };
  }
  return { factorId: en.id, qrCode: en.totp.qr_code, secret: en.totp.secret };
}

/**
 * Verifica el código TOTP del superadmin (challenge + verify). Sirve para los dos casos: el primer código de un
 * factor recién enrolado (lo deja verificado) y el código de cada ingreso. Si sale bien, la sesión pasa a aal2.
 * Los intentos los limita GoTrue (límite de verificaciones MFA del proyecto).
 */
export async function verifyMfa(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string }> {
  await requirePlatformSession();

  const factorId = String(formData.get("factorId") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "Escribí los 6 números del código." };

  const supabase = await createServerClient();
  // El factor tiene que ser TOTP y del usuario de esta sesión.
  const { data } = await supabase.auth.mfa.listFactors();
  const own = data?.all.some((f) => f.id === factorId && f.factor_type === "totp");
  if (!own) return { error: ERROR_CODIGO };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { error: ERROR_CODIGO };

  redirect("/plataforma");
}
