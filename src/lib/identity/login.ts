import "server-only";
import { randomInt } from "node:crypto";
import { isIP } from "node:net";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { resolveRequestTenant } from "@/lib/tenant/resolve";
import { buildAlias } from "./alias";
import { normalizeEmail } from "./email";
import { checkThrottle, recordFailure, recordSuccess } from "./throttle";

/**
 * Login por ONG (spec §7.2, §8.5 f). El usuario escribe su email real; auth.users guarda un alias por ONG.
 * Anti-enumeración: email desconocido, mal formado, contraseña mala o bloqueo responden con el mismo error
 * (salvo "bloqueado") y con un tiempo mínimo, porque GoTrue responde un usuario inexistente sin calcular bcrypt
 * (~2 ms contra ~100 ms). Nunca se loguea ni se devuelve el email ni el alias.
 */

export type AuthResult = { ok: true } | { ok: false; error: "credenciales" | "bloqueado"; retryAfterSec?: number };

/** uuid fijo y válido en formato para el alias ficticio. No existe en auth.users. */
const DUMMY_AUTH_UUID = "00000000-0000-4000-8000-000000000000";
const CREDENCIALES: AuthResult = { ok: false, error: "credenciales" };

/**
 * Tiempo mínimo de un intento fallido (o que lanzó): MIN_FAIL_MS + jitter de 0 a 100 ms. El éxito no se rellena.
 * `sleep` y `jitter` son reemplazables en tests.
 */
export const MIN_FAIL_MS = 300;
export const failTiming = {
  jitter: (): number => randomInt(0, 101),
  sleep: (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms)),
};

export async function authenticate(input: {
  email: string;
  password: string;
  ip: string;
  tenantId?: string;
}): Promise<AuthResult> {
  const t0 = Date.now();
  let ok = false;
  try {
    const result = await attempt(input);
    ok = result.ok;
    return result;
  } finally {
    if (!ok) {
      const wait = MIN_FAIL_MS + failTiming.jitter() - (Date.now() - t0);
      if (wait > 0) await failTiming.sleep(wait);
    }
  }
}

async function attempt(input: { email: string; password: string; ip: string; tenantId?: string }): Promise<AuthResult> {
  const tenantId = input.tenantId ?? (await resolveRequestTenant()).id;
  const email = normalizeEmail(input.email);
  // throttle normaliza por su cuenta (y usa un centinela si el formato es inválido).
  const throttleEmail = email ?? input.email;
  const { ip, password } = input;

  const gate = await checkThrottle(tenantId, throttleEmail, ip);
  if (!gate.allowed) return { ok: false, error: "bloqueado", retryAfterSec: gate.retryAfterSec };

  const alias = email ? await lookupAlias(tenantId, email) : null;
  const supabase = await createServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: alias ?? buildAlias(tenantId, DUMMY_AUTH_UUID),
    password,
  });

  const fail = async (): Promise<AuthResult> => {
    await recordFailure(tenantId, throttleEmail, ip);
    return CREDENCIALES;
  };

  if (error || !data.user) return fail();

  // Desde acá hay sesión abierta: cualquier rechazo o error la cierra.
  try {
    // Un éxito contra el alias ficticio no debería pasar nunca; si pasa, igual se rechaza.
    // §8.5 f: la sesión tiene que ser de esta ONG.
    let accepted = Boolean(alias) && data.user.app_metadata?.tenant_id === tenantId;
    if (accepted) {
      // Perfil inactivo -> no entra. RLS deja leer el perfil propio con la sesión recién abierta.
      const { data: profile } = await supabase.from("profiles").select("active").eq("id", data.user.id).maybeSingle();
      accepted = profile?.active === true;
    }
    if (!accepted) {
      await closeLocalSession(supabase);
      return fail();
    }
  } catch (e) {
    await closeLocalSession(supabase);
    throw e;
  }

  await recordSuccess(tenantId, throttleEmail, ip);
  return { ok: true };
}

/**
 * Cierra la sesión de este navegador. `scope: "local"` borra la sesión (cookies sb-*) ANTES del request de red,
 * así que un fallo de GoTrue no la deja viva (el scope global por defecto no borra nada si el request falla).
 */
export async function closeLocalSession(supabase: { auth: { signOut: (o: { scope: "local" }) => Promise<unknown> } }) {
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    console.error("[login] signOut local lanzó");
  }
}

/** Alias del usuario activo de esa ONG, o null. Un error de base se trata como "no existe". */
async function lookupAlias(tenantId: string, email: string): Promise<string | null> {
  try {
    const { data, error } = await createAdminClient().rpc("tenant_user_for_login", {
      p_tenant: tenantId,
      p_email: email,
    });
    if (error) {
      console.error("[login] tenant_user_for_login falló", { code: error.code });
      return null;
    }
    return typeof data === "string" && data ? data : null;
  } catch {
    console.error("[login] tenant_user_for_login lanzó");
    return null;
  }
}

/**
 * IP del cliente para el throttle. Se usa el primer header presente, en este orden: `x-vercel-forwarded-for`,
 * `x-real-ip`, `x-forwarded-for` (primer valor). Se recorta y se le saca el zone id (`%eth0`).
 * Depende de que el proxy de borde (Vercel) reemplace estos headers: si el cliente pudiera fijarlos, podría
 * elegir su IP. Un valor que no es una IP válida se trata como ausente (null): el que llama decide (fail closed).
 */
export function clientIp(h: Headers): string | null {
  const raw = h.get("x-vercel-forwarded-for") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for");
  if (!raw) return null;
  const first = raw.split(",")[0].trim().split("%")[0];
  return isIP(first) ? first : null;
}
