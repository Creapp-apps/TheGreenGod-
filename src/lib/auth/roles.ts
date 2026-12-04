import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { isAlias } from "@/lib/identity/alias";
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

// Devuelve el usuario autenticado o redirige a /login.
// cache(): el layout y la página piden el usuario en el mismo render; se resuelve
// una sola vez por request. Usa getClaims (valida el JWT localmente cuando el proyecto
// usa claves asimétricas) en vez de getUser, que es una llamada de red en cada request.
export type SessionUser = { id: string; email: string | null; /** null si el JWT no trae una ONG válida. */ tenantId: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const requireUser = cache(async (): Promise<SessionUser> => {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  const t = (claims.app_metadata as { tenant_id?: unknown } | undefined)?.tenant_id;
  return {
    id: claims.sub,
    // El email del JWT es el alias de Auth (ver identity/alias.ts): nunca se expone.
    email: typeof claims.email === "string" && !isAlias(claims.email) ? claims.email : null,
    tenantId: typeof t === "string" && UUID.test(t) ? t.toLowerCase() : null,
  };
});

type RawProfile = { id: string; role: string; full_name: string | null; doctor_id?: string | null; active?: boolean | null };

// Sin ONG en el JWT no hay perfil: nunca se asume la ONG por defecto.
const getProfile = cache(async (userId: string, tenantId: string | null): Promise<Profile | null> => {
  if (!tenantId) return null;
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

const DENIED = "/acceso-denegado";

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
