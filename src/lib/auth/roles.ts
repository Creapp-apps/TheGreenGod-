import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { isAlias } from "@/lib/identity/alias";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";
import { can, canAny, normalizeRole, type Permission, type Role } from "./permissions";

export type { Role, Permission } from "./permissions";

export type Profile = {
  id: string;
  role: Role;
  full_name: string | null;
  /** Ficha de Médicos vinculada (solo rol médico). */
  doctor_id: string | null;
  active: boolean;
  /** ONG de la sesión, de `claims.app_metadata.tenant_id` (la escribe solo service_role). */
  tenantId: string;
};

export type SessionUser = { id: string; email: string | null; /** ONG de la sesión: siempre igual a la del pedido (getTenant). */ tenantId: string };

const DENIED = "/acceso-denegado";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Devuelve el usuario autenticado o redirige. Puerta de la Fase 3: la ONG del JWT tiene que ser la del pedido.
 * El proxy ya hace esta comparación, pero hay rutas que no pasan por él (archivos con extensión excluidos del
 * matcher, cron, webhooks) y la guía de Next pide verificar dentro de cada Server Function y route handler
 * (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md). Por eso se repite acá.
 * - Sin sesión: /login.
 * - No se sabe la ONG del pedido (getTenant lanza: no hay header firmado): /acceso-denegado, sin cerrar la sesión
 *   (la sesión puede ser válida; lo que falta es el contexto del pedido). Nunca cae a otra ONG.
 * - La ONG del JWT falta, no es un uuid o es otra (incluye `_platform` en un host de ONG y una ONG en el host de
 *   plataforma): `signOut({ scope: "local" })` y /login. Nunca se devuelve un usuario de otra ONG.
 *   Ojo: desde un Server Component el signOut no puede escribir cookies (Next no deja setearlas al renderizar,
 *   node_modules/next/dist/docs/01-app/03-api-reference/04-functions/cookies.md; el setAll de server.ts lo ignora).
 *   Igual se redirige, y el proxy limpia la sesión en el próximo request. En route handlers y Server Actions sí se borra.
 * cache(): el layout y la página piden el usuario en el mismo render; se resuelve una sola vez por request.
 * Usa getClaims (valida el JWT localmente con claves asimétricas) en vez de getUser, que va a la red cada vez.
 * `redirect` se llama fuera de todo try/catch (lo pide node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md).
 */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");

  let requestTenantId: string | null = null;
  try {
    requestTenantId = (await getTenant()).id.toLowerCase();
  } catch {
    // TenantResolutionError (o falta configuración): se deniega sin dar detalles.
    requestTenantId = null;
  }
  if (!requestTenantId) redirect(DENIED);

  const t = (claims.app_metadata as { tenant_id?: unknown } | undefined)?.tenant_id;
  const jwtTenantId = typeof t === "string" && UUID.test(t) ? t.toLowerCase() : null;
  if (jwtTenantId !== requestTenantId) {
    await supabase.auth.signOut({ scope: "local" });
    redirect("/login");
  }

  return {
    id: claims.sub,
    // El email del JWT es el alias de Auth (ver identity/alias.ts): nunca se expone.
    email: typeof claims.email === "string" && !isAlias(claims.email) ? claims.email : null,
    tenantId: jwtTenantId,
  };
});

type RawProfile = { id: string; role: string; full_name: string | null; doctor_id?: string | null; active?: boolean | null };

// tenantId ya viene verificado por requireUser (JWT = ONG del pedido). El tenant técnico `_platform`
// no es una ONG: ahí no hay perfil de ONG y no se consulta profiles.
const getProfile = cache(async (userId: string, tenantId: string): Promise<Profile | null> => {
  if (tenantId === PLATFORM_TENANT_ID) return null;
  const supabase = await createServerClient();
  let raw: RawProfile | null = null;
  const full = await supabase
    .from("profiles")
    .select("id, role, full_name, doctor_id, active")
    .eq("id", userId)
    .maybeSingle();
  if (!full.error) raw = full.data as RawProfile | null;
  else if ((full.error as { code?: string }).code === "42703") {
    // Antes de aplicar la migración 0024 no existen doctor_id/active: se lee lo básico.
    const base = await supabase.from("profiles").select("id, role, full_name").eq("id", userId).maybeSingle();
    raw = base.data as RawProfile | null;
  }
  // Cualquier otro error (red, permisos): sin perfil, no se asume nada.
  const role = normalizeRole(raw?.role);
  if (!raw || !role) return null;
  return { id: raw.id, role, full_name: raw.full_name, doctor_id: raw.doctor_id ?? null, active: raw.active ?? true, tenantId };
});

/** ¿El perfil (activo) tiene el permiso? Para decidir qué mostrar en la UI. */
export function canProfile(profile: Profile | null | undefined, p: Permission): boolean {
  return !!profile && profile.active && can(profile.role, p);
}

/** Perfil del usuario logueado (o null). Una sola consulta por request. */
export async function getSessionProfile(): Promise<Profile | null> {
  const user = await requireUser();
  return getProfile(user.id, user.tenantId);
}

/** Cualquier cuenta de staff activa (todo rol salvo Paciente). */
export async function requireStaff(): Promise<Profile> {
  const profile = await getSessionProfile();
  if (!profile || !profile.active || profile.role === "paciente") redirect(DENIED);
  return profile;
}

export async function requirePermission(p: Permission): Promise<Profile> {
  const profile = await getSessionProfile();
  if (!canProfile(profile, p)) redirect(DENIED);
  return profile as Profile;
}

export async function requireAnyPermission(...ps: Permission[]): Promise<Profile> {
  const profile = await getSessionProfile();
  if (!profile || !profile.active || !canAny(profile.role, ps)) redirect(DENIED);
  return profile;
}
