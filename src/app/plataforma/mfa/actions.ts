"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { clientIp } from "@/lib/identity/login";
import { checkMfaThrottle, recordMfaFailure, recordMfaSuccess } from "@/lib/identity/throttle";
import { requirePlatformSession } from "@/lib/platform/auth";
import { createServerClient } from "@/lib/supabase/server";

const ERROR_CODIGO = "El código no es válido. Probá con el que muestra la app ahora.";
const ERROR_ENROLAR = "No pudimos generar el código QR. Probá de nuevo en unos minutos.";
const ERROR_BLOQUEO = "Demasiados intentos. Probá de nuevo en unos minutos.";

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
  const { data: en, error: ee } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Panel de plataforma", issuer: "MiONG" });
  if (ee || !en) {
    console.error("[plataforma] enroll falló");
    return { error: ERROR_ENROLAR };
  }
  return { factorId: en.id, qrCode: en.totp.qr_code, secret: en.totp.secret };
}

/**
 * Verifica el código TOTP del superadmin (challenge + verify). Sirve para los dos casos: el primer código de un
 * factor recién enrolado (lo deja verificado) y el código de cada ingreso. Si sale bien, la sesión pasa a aal2.
 * Límite propio de códigos fallidos (migración 0042, separado del login por contraseña): por (usuario, IP), 5 fallos
 * en 15 min bloquean 15 min con backoff ×2 hasta 24 h; por usuario desde cualquier IP, 20 fallos en 15 min. Se
 * consulta ANTES de verificar y, bloqueado, ni se llama a GoTrue.
 *
 * Límite de alcance: este contador solo frena a quien pasa por esta acción. Quien tenga una sesión aal1 puede llamar
 * a GoTrue directo (`/auth/v1/factors/.../verify`) con la anon key y su token, y esos intentos no pasan por acá. La
 * barrera real contra eso es el rate limit de verificación MFA de GoTrue del proyecto hospedado (y, si se usa, el
 * hook `mfa_verification_attempt`), que se configura a mano: ver docs/runbooks/auth-config-hospedado.md.
 */
export async function verifyMfa(
  _prev: { error?: string } | undefined,
  formData: FormData,
): Promise<{ error?: string }> {
  const session = await requirePlatformSession();

  const factorId = String(formData.get("factorId") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) return { error: "Escribí los 6 números del código." };

  // La IP solo se usa para el límite: nunca se devuelve ni se loguea. Sin IP en producción no se verifica.
  let ip = clientIp(await headers());
  if (!ip) {
    if (process.env.NODE_ENV === "production") return { error: ERROR_BLOQUEO };
    ip = "0.0.0.0";
  }
  if (!(await checkMfaThrottle(session.id, ip)).allowed) return { error: ERROR_BLOQUEO };

  const supabase = await createServerClient();
  // El factor tiene que ser TOTP y del usuario de esta sesión.
  const { data } = await supabase.auth.mfa.listFactors();
  const own = data?.all.some((f) => f.id === factorId && f.factor_type === "totp");
  if (!own) return { error: ERROR_CODIGO };

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) {
    await recordMfaFailure(session.id, ip);
    return { error: ERROR_CODIGO };
  }
  await recordMfaSuccess(session.id, ip);

  redirect("/plataforma");
}
