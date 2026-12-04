"use server";

import { redirect } from "next/navigation";
import { requirePlatformSession } from "@/lib/platform/auth";
import { createServerClient } from "@/lib/supabase/server";

const ERROR_CODIGO = "El código no es válido. Probá con el que muestra la app ahora.";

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
