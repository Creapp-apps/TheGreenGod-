import { can, type Role } from "./permissions";

type ScopeProfile = { role: Role; doctor_id: string | null; active: boolean };
type Area = "turnos" | "expedientes" | "socios" | "horarios";

/**
 * Alcance de un perfil sobre un área: "all" (todos los médicos), el id de su ficha (solo lo propio)
 * o null (nada: sin ficha vinculada, sin permiso o cuenta inactiva).
 */
export function scopeDoctorId(profile: ScopeProfile, area: Area): "all" | string | null {
  if (!profile.active) return null;
  if (can(profile.role, `${area}.todos` as never)) return "all";
  if (can(profile.role, `${area}.propios` as never)) return profile.doctor_id;
  return null;
}

export function allowsDoctor(scope: "all" | string | null, doctorId: string): boolean {
  return scope === "all" || (scope !== null && scope === doctorId);
}
