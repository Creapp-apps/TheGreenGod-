import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";

export type Role = "admin" | "agente";

export type Profile = {
  id: string;
  role: Role;
  full_name: string | null;
};

const RANK: Record<Role, number> = { agente: 1, admin: 2 };

// Jerárquico: admin cumple también "agente".
export function hasRole(
  profile: { role: Role } | null | undefined,
  role: Role,
): boolean {
  if (!profile) return false;
  return RANK[profile.role] >= RANK[role];
}

// Devuelve el usuario autenticado o redirige a /login.
// cache(): el layout y la página piden el usuario en el mismo render; se resuelve
// una sola vez por request. Usa getClaims (valida el JWT localmente cuando el proyecto
// usa claves asimétricas) en vez de getUser, que es una llamada de red en cada request.
export type SessionUser = { id: string; email: string | null };

export const requireUser = cache(async (): Promise<SessionUser> => {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect("/login");
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
});

const getProfile = cache(async (userId: string) => {
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, role, full_name")
    .eq("id", userId)
    .maybeSingle();
  return data as Profile | null;
});

// Garantiza que el perfil del usuario tenga al menos `role`; si no, redirige.
export async function requireRole(role: Role): Promise<Profile> {
  const user = await requireUser();
  const profile = await getProfile(user.id);

  // Autenticado pero sin permiso: página de acceso denegado (no /login).
  if (!profile || !hasRole(profile, role)) redirect("/acceso-denegado");
  return profile;
}

/** Perfil del usuario logueado (o null). Una sola consulta por request. */
export async function getSessionProfile(): Promise<Profile | null> {
  const user = await requireUser();
  return getProfile(user.id);
}
