import "server-only";
import { notFound, redirect } from "next/navigation";
import { createPlatformClient } from "@/lib/platform/db";
import { createServerClient } from "@/lib/supabase/server";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";

/**
 * Acceso al panel de plataforma (superadmin, spec §7.4 y §21 P3). Tres condiciones:
 * 1) sesión del tenant técnico `_platform` (app_metadata.tenant_id);
 * 2) fila en platform_admins (solo la lee service_role: el cliente de plataforma, filtrando por auth_user_id);
 * 3) MFA: nivel de aseguramiento `aal2`.
 * Además (Fase 3) el pedido tiene que venir del host de plataforma: `getTenant().id === PLATFORM_TENANT_ID`.
 * Una sesión de `_platform` presentada en el host de una ONG no entra, aunque tenga fila y aal2.
 * Sin sesión, con la sesión de una ONG, fuera del host de plataforma, sin ONG del pedido (getTenant lanza)
 * o sin fila: a /plataforma/login, sin decir por qué. Sin aal2: a /plataforma/mfa.
 */

export type PlatformRole = "owner" | "support" | "readonly";
const ROLES: readonly string[] = ["owner", "support", "readonly"];

export const PLATFORM_LOGIN_PATH = "/plataforma/login";
export const PLATFORM_MFA_PATH = "/plataforma/mfa";

type Supabase = Awaited<ReturnType<typeof createServerClient>>;

/**
 * ¿El pedido viene del host de plataforma? Si no se puede saber (sin header firmado), no. Lo usan también las
 * pantallas sin sesión del host de plataforma (/plataforma/recuperar, /plataforma/invitacion) para responder 404
 * fuera de ese host.
 */
export async function isPlatformRequest(): Promise<boolean> {
  try {
    return (await getTenant()).id === PLATFORM_TENANT_ID;
  } catch {
    return false;
  }
}

/** Sesión de `_platform` en el host de plataforma con fila en platform_admins, o redirige a /plataforma/login. */
async function platformUser(supabase: Supabase): Promise<{ id: string; role: PlatformRole }> {
  // redirect fuera del try/catch (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md).
  if (!(await isPlatformRequest())) redirect(PLATFORM_LOGIN_PATH);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || user.app_metadata?.tenant_id !== PLATFORM_TENANT_ID) redirect(PLATFORM_LOGIN_PATH);

  const { data, error } = await createPlatformClient()
    .from("platform_admins")
    .select("role")
    .eq("auth_user_id", user.id)
    .maybeSingle();
  if (error) console.error("[plataforma] platform_admins falló", { code: error.code });
  const role = (data as { role?: unknown } | null)?.role;
  if (error || typeof role !== "string" || !ROLES.includes(role)) redirect(PLATFORM_LOGIN_PATH);
  return { id: user.id, role: role as PlatformRole };
}

/** Niveles de MFA de la sesión (null si no se pudieron leer). */
async function assurance(supabase: Supabase) {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return { currentLevel: data?.currentLevel ?? null, nextLevel: data?.nextLevel ?? null };
}

/** Exige superadmin con MFA (aal2). Devuelve su id y su rol de plataforma. */
export async function requirePlatformAdmin(): Promise<{ id: string; role: PlatformRole }> {
  const supabase = await createServerClient();
  const admin = await platformUser(supabase);
  const { currentLevel } = await assurance(supabase);
  if (currentLevel !== "aal2") redirect(PLATFORM_MFA_PATH);
  return admin;
}

/**
 * Exige superadmin con MFA (requirePlatformAdmin) y además uno de los roles dados. Si el rol no está en la lista,
 * responde 404 (notFound): no redirige al panel (podría hacer un loop) ni dice qué rol hace falta.
 * Ejemplo: `await requirePlatformRole("owner")` en una acción que solo puede hacer el dueño.
 */
export async function requirePlatformRole(...roles: PlatformRole[]): Promise<{ id: string; role: PlatformRole }> {
  const admin = await requirePlatformAdmin();
  if (!roles.includes(admin.role)) notFound();
  return admin;
}

/**
 * Para la pantalla de MFA: exige la sesión de superadmin pero NO aal2 (es la pantalla donde se consigue).
 * Devuelve también los niveles de MFA, para saber si hay que enrolar (nextLevel aal1) o verificar (aal2).
 */
export async function requirePlatformSession(): Promise<{
  id: string;
  role: PlatformRole;
  currentLevel: string | null;
  nextLevel: string | null;
}> {
  const supabase = await createServerClient();
  const admin = await platformUser(supabase);
  return { ...admin, ...(await assurance(supabase)) };
}
