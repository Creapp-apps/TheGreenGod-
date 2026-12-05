import "server-only";
import { isIP } from "node:net";
import { createPlatformClient } from "@/lib/platform/db";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { normalizeEmail } from "./email";

/**
 * Throttling de login, capa de aplicación. La política vive en SQL (migración 0035):
 * 5 fallos/15 min por (ONG, email, IP) -> bloqueo 15 min con backoff x2 hasta 24 h;
 * 20 fallos/15 min por (ONG, IP) -> 15 min. Acá solo se consulta y se registra.
 */

/**
 * Email centinela para entradas con formato inválido. Así un email mal formado, uno inexistente y uno
 * válido se comportan igual (mismo contador, mismo bloqueo): no se puede enumerar cuentas por la respuesta.
 */
const SENTINEL_EMAIL = "invalid@invalid.invalid";
const FALLBACK_IP = "0.0.0.0";
const FAIL_CLOSED_RETRY_SEC = 60;
const PURGE_EVERY = 50;
const PURGE_AGE_MS = 48 * 3600_000;

let failureCalls = 0;

function key(loginEmail: string, ip: string) {
  return { email: normalizeEmail(loginEmail) ?? SENTINEL_EMAIL, ip: isIP(ip) ? ip : FALLBACK_IP };
}

/** Consultar ANTES de intentar el login. Falla cerrado si la base no responde. Nunca loguea el email. */
export async function checkThrottle(
  tenantId: string,
  loginEmail: string,
  ip: string,
): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  const k = key(loginEmail, ip);
  try {
    const { data, error } = await createPlatformClient().rpc("login_throttle_locked_until", {
      p_tenant: tenantId,
      p_email: k.email,
      p_ip: k.ip,
    });
    if (error) {
      console.error("[throttle] checkThrottle falló", { code: error.code });
      return { allowed: false, retryAfterSec: FAIL_CLOSED_RETRY_SEC };
    }
    if (!data) return { allowed: true };
    const ms = new Date(data as string).getTime() - Date.now();
    if (!(ms > 0)) return { allowed: true };
    return { allowed: false, retryAfterSec: Math.ceil(ms / 1000) };
  } catch {
    console.error("[throttle] checkThrottle lanzó");
    return { allowed: false, retryAfterSec: FAIL_CLOSED_RETRY_SEC };
  }
}

/** Registrar un fallo de login. No lanza: un error de registro no debe tumbar la respuesta. */
export async function recordFailure(tenantId: string, loginEmail: string, ip: string): Promise<void> {
  const k = key(loginEmail, ip);
  try {
    const { error } = await createPlatformClient().rpc("login_throttle_hit", {
      p_tenant: tenantId,
      p_email: k.email,
      p_ip: k.ip,
    });
    if (error) console.error("[throttle] recordFailure falló", { code: error.code });
  } catch {
    console.error("[throttle] recordFailure lanzó");
  }
  if (++failureCalls % PURGE_EVERY === 0) void purgeOldThrottle();
}

/** Login OK: limpia la fila propia (ONG, email, IP). La fila '*' de la IP no se toca. */
export async function recordSuccess(tenantId: string, loginEmail: string, ip: string): Promise<void> {
  const k = key(loginEmail, ip);
  try {
    const { error } = await createPlatformClient()
      .from("login_throttle")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("login_email", k.email)
      .eq("ip", k.ip);
    if (error) console.error("[throttle] recordSuccess falló", { code: error.code });
  } catch {
    console.error("[throttle] recordSuccess lanzó");
  }
}

/** Borra filas viejas (window_start y locked_until > 48 h). Best-effort, no lanza. */
export async function purgeOldThrottle(): Promise<void> {
  const cutoff = new Date(Date.now() - PURGE_AGE_MS).toISOString();
  try {
    const { error } = await createPlatformClient()
      .from("login_throttle")
      .delete()
      .lt("window_start", cutoff)
      .or(`locked_until.is.null,locked_until.lt.${cutoff}`);
    if (error) console.error("[throttle] purge falló", { code: error.code });
  } catch {
    console.error("[throttle] purge lanzó");
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Límite de códigos TOTP fallidos del superadmin (migración 0042). Usa la misma tabla login_throttle con claves
// propias ('mfa:<usuario>'), así que no comparte contadores con el login por contraseña.
// Por (usuario, IP): 5 fallos/15 min → 15 min de bloqueo, ×2 por fallo extra hasta 24 h.
// Por usuario desde cualquier IP: 20 fallos/15 min → 15 min.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mfaIp = (ip: string) => (isIP(ip) ? ip : FALLBACK_IP);

/** Consultar ANTES de verificar el código. Falla cerrado (bloquea) si la base no responde o el usuario no es un uuid. */
export async function checkMfaThrottle(userId: string, ip: string): Promise<{ allowed: boolean; retryAfterSec?: number }> {
  if (!UUID.test(userId)) return { allowed: false, retryAfterSec: FAIL_CLOSED_RETRY_SEC };
  try {
    const { data, error } = await createPlatformClient().rpc("mfa_throttle_locked_until", { p_user: userId, p_ip: mfaIp(ip) });
    if (error) {
      console.error("[throttle] checkMfaThrottle falló", { code: error.code });
      return { allowed: false, retryAfterSec: FAIL_CLOSED_RETRY_SEC };
    }
    if (!data) return { allowed: true };
    const ms = new Date(data as string).getTime() - Date.now();
    if (!(ms > 0)) return { allowed: true };
    return { allowed: false, retryAfterSec: Math.ceil(ms / 1000) };
  } catch {
    console.error("[throttle] checkMfaThrottle lanzó");
    return { allowed: false, retryAfterSec: FAIL_CLOSED_RETRY_SEC };
  }
}

/** Registrar un código TOTP fallido. No lanza. */
export async function recordMfaFailure(userId: string, ip: string): Promise<void> {
  if (!UUID.test(userId)) return;
  try {
    const { error } = await createPlatformClient().rpc("mfa_throttle_hit", { p_user: userId, p_ip: mfaIp(ip) });
    if (error) console.error("[throttle] recordMfaFailure falló", { code: error.code });
  } catch {
    console.error("[throttle] recordMfaFailure lanzó");
  }
}

/** Código correcto: limpia la fila (usuario, IP). La fila por usuario (cualquier IP) no se toca. */
export async function recordMfaSuccess(userId: string, ip: string): Promise<void> {
  if (!UUID.test(userId)) return;
  try {
    const { error } = await createPlatformClient()
      .from("login_throttle")
      .delete()
      .eq("tenant_id", PLATFORM_TENANT_ID)
      .eq("login_email", `mfa:${userId.toLowerCase()}`)
      .eq("ip", mfaIp(ip));
    if (error) console.error("[throttle] recordMfaSuccess falló", { code: error.code });
  } catch {
    console.error("[throttle] recordMfaSuccess lanzó");
  }
}
