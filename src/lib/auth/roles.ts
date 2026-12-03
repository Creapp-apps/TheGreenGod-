import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { can, canAny, normalizeRole, type Permission, type Role } from "./permissions";

export type { Role, Permission } from "./permissions";

export type Profile = {
  id: string;
  role: Role;
  full_name: string | null;
  /** Ficha de Médicos vinculada (solo rol médico). */
  doctor_id: string | null;
  active: boolean;
};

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

type RawProfile = { id: string; role: string; full_name: string | null; doctor_id?: string | null; active?: boolean | null };

const getProfile = cache(async (userId: string): Promise<Profile | null> => {
  const supabase = await createServerClient();
  let raw: RawProfile | null = null;
  const full = await supabase
    .from("profiles")
    .select("id, role, full_name, doctor_id, active")
    .eq("id", userId)
    .maybeSingle();
  if (!full.error) raw = full.data as RawProfile | null;
  else {
    // Antes de aplicar la migración 0024 no existen doctor_id/active: se lee lo básico.
    const base = await supabase.from("profiles").select("id, role, full_name").eq("id", userId).maybeSingle();
    raw = base.data as RawProfile | null;
  }
  const role = normalizeRole(raw?.role);
  if (!raw || !role) return null;
  return { id: raw.id, role, full_name: raw.full_name, doctor_id: raw.doctor_id ?? null, active: raw.active ?? true };
});

const DENIED = "/acceso-denegado";

/** ¿El perfil (activo) tiene el permiso? Para decidir qué mostrar en la UI. */
export function canProfile(profile: Profile | null | undefined, p: Permission): boolean {
  return !!profile && profile.active && can(profile.role, p);
}

/** Perfil del usuario logueado (o null). Una sola consulta por request. */
export async function getSessionProfile(): Promise<Profile | null> {
  const user = await requireUser();
  return getProfile(user.id);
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

// ── Envoltorios temporales (se eliminan al terminar el refactor a permisos) ──────────────
type LegacyRole = "admin" | "agente";
const legacyOk = (p: Profile | null | undefined, role: LegacyRole) =>
  !!p && p.active && (role === "admin" ? p.role === "presidente" : p.role !== "paciente");

export function hasRole(profile: Profile | null | undefined, role: LegacyRole): boolean {
  return legacyOk(profile, role);
}

export async function requireRole(role: LegacyRole): Promise<Profile> {
  const user = await requireUser();
  const profile = await getProfile(user.id);
  if (!legacyOk(profile, role)) redirect(DENIED);
  return profile as Profile;
}
