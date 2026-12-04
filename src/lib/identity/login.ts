import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";
import { resolveRequestTenant } from "@/lib/tenant/resolve";
import { buildAlias } from "./alias";
import { normalizeEmail } from "./email";
import { checkThrottle, recordFailure, recordSuccess } from "./throttle";

/**
 * Login por ONG (spec §7.2, §8.5 f). El usuario escribe su email real; auth.users guarda un alias por ONG.
 * Anti-enumeración: email desconocido, mal formado o contraseña mala responden igual y con un costo de red
 * parecido (siempre hay un signInWithPassword, contra un alias ficticio si no hay usuario).
 * Nunca se loguea ni se devuelve el email ni el alias.
 */

export type AuthResult = { ok: true } | { ok: false; error: "credenciales" | "bloqueado"; retryAfterSec?: number };

/** uuid fijo y válido en formato para el alias ficticio. No existe en auth.users. */
const DUMMY_AUTH_UUID = "00000000-0000-4000-8000-000000000000";

const CREDENCIALES: AuthResult = { ok: false, error: "credenciales" };

export async function authenticate(input: {
  email: string;
  password: string;
  ip: string;
  tenantId?: string;
}): Promise<AuthResult> {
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

  const fail = async (closeSession: boolean): Promise<AuthResult> => {
    if (closeSession) await supabase.auth.signOut();
    await recordFailure(tenantId, throttleEmail, ip);
    return CREDENCIALES;
  };

  if (error || !data.user) return fail(false);
  // Un éxito contra el alias ficticio no debería pasar nunca; si pasa, igual se rechaza.
  if (!alias) return fail(true);

  // §8.5 f: la sesión tiene que ser de esta ONG.
  if (data.user.app_metadata?.tenant_id !== tenantId) return fail(true);

  // Perfil inactivo -> no entra. RLS deja leer el perfil propio con la sesión recién abierta.
  const { data: profile } = await supabase.from("profiles").select("active").eq("id", data.user.id).maybeSingle();
  if (!profile?.active) return fail(true);

  await recordSuccess(tenantId, throttleEmail, ip);
  return { ok: true };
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

/** Primera IP de x-forwarded-for, recortada y sin zone id (`%eth0`). null si falta. */
export function ipFromForwardedFor(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",")[0].trim().split("%")[0];
  return first || null;
}
