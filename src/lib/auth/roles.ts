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
export async function requireUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return user;
}

// Garantiza que el perfil del usuario tenga al menos `role`; si no, redirige.
export async function requireRole(role: Role): Promise<Profile> {
  const user = await requireUser();
  const supabase = await createServerClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, role, full_name")
    .eq("id", user.id)
    .maybeSingle();

  // Autenticado pero sin permiso: página de acceso denegado (no /login).
  if (!profile || !hasRole(profile as Profile, role)) redirect("/acceso-denegado");
  return profile as Profile;
}
