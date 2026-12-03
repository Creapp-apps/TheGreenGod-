"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { ROLES, type Role } from "@/lib/auth/permissions";
import { validateRoleChange } from "@/lib/auth/role-rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { validatePassword } from "@/lib/auth/password-rules";
import { DEFAULT_TENANT_ID } from "@/lib/tenant/constants";

export type OrgUser = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  active: boolean;
  doctor_id: string | null;
  doctor_name: string | null;
  last_sign_in_at: string | null;
};

export type RoleActionResult = { ok: boolean; error?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BAN_FOREVER = "876000h"; // ~100 años: equivale a "bloqueado" para el inicio de sesión

// ONG de las cuentas que se administran acá. El cliente admin (service_role) ve todas las ONG, así que cada
// consulta y escritura filtra por esta. Fase 1: la ONG por defecto; la Fase 3 la toma del request.
const TENANT_ID = DEFAULT_TENANT_ID;

type ProfileRow = { id: string; role: Role; active: boolean; doctor_id: string | null; full_name: string | null };

async function loadProfiles(db: Db): Promise<ProfileRow[]> {
  const { data } = await db.from("profiles").select("id, role, active, doctor_id, full_name").eq("tenant_id", TENANT_ID);
  return (data ?? []) as ProfileRow[];
}

type Db = ReturnType<typeof createAdminClient>;

export type DoctorExtras = { matricula?: string; refeps?: string; especialidad?: string };

const clean = (v?: string) => (v && v.trim() !== "" ? v.trim() : null);

/**
 * Ficha profesional del usuario con rol Médico: el médico existe en el sistema porque tiene una cuenta con ese rol.
 * Si la persona fue Médico antes (ficha desactivada con su mismo nombre y sin cuenta vinculada) se reutiliza y se
 * reactiva, para no duplicar fichas; si no, se crea una.
 */
async function ensureDoctorFor(
  db: Db,
  p: { fullName: string; extras?: DoctorExtras; users: ProfileRow[] },
): Promise<string | null> {
  const { data: candidates } = await db
    .from("doctors")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .eq("full_name", p.fullName)
    .eq("active", false);
  const linked = new Set(p.users.map((u) => u.doctor_id).filter(Boolean));
  const reusable = ((candidates ?? []) as { id: string }[]).find((d) => !linked.has(d.id));
  if (reusable) {
    const { error } = await db.from("doctors").update({ active: true }).eq("id", reusable.id).eq("tenant_id", TENANT_ID);
    return error ? null : reusable.id;
  }
  const { data, error } = await db
    .from("doctors")
    .insert({
      full_name: p.fullName,
      matricula: clean(p.extras?.matricula),
      refeps: clean(p.extras?.refeps),
      especialidad: clean(p.extras?.especialidad),
      active: true,
      tenant_id: TENANT_ID,
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return (data as { id: string }).id;
}

/** Activa o desactiva la ficha (un médico sin acceso no puede recibir turnos nuevos). */
async function setDoctorActiveFlag(db: Db, doctorId: string | null, active: boolean) {
  if (!doctorId) return;
  const { error } = await db.from("doctors").update({ active }).eq("id", doctorId).eq("tenant_id", TENANT_ID);
  if (error) console.error("[roles] no se pudo actualizar la ficha del médico", { code: error.code });
}

export async function listOrgUsers(): Promise<OrgUser[]> {
  await requirePermission("roles");
  const db = createAdminClient();
  const [profiles, authRes, doctors] = await Promise.all([
    loadProfiles(db),
    db.auth.admin.listUsers({ page: 1, perPage: 200 }),
    db.from("doctors").select("id, full_name").eq("tenant_id", TENANT_ID),
  ]);
  const byId = new Map((authRes.data?.users ?? []).map((u) => [u.id, u]));
  const docName = new Map(((doctors.data ?? []) as { id: string; full_name: string }[]).map((d) => [d.id, d.full_name]));
  return profiles
    .map((p) => ({
      id: p.id,
      email: byId.get(p.id)?.email ?? null,
      full_name: p.full_name,
      role: p.role,
      active: p.active,
      doctor_id: p.doctor_id,
      doctor_name: p.doctor_id ? (docName.get(p.doctor_id) ?? null) : null,
      last_sign_in_at: byId.get(p.id)?.last_sign_in_at ?? null,
    }))
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.full_name ?? "").localeCompare(b.full_name ?? ""));
}

const looksDuplicate = (m?: string) => /already|registered|exists|duplicate/i.test(m ?? "");

/** El Presidente crea la cuenta: define el email de ingreso y la contraseña inicial. */
export async function createUser(input: {
  email: string;
  full_name: string;
  password: string;
  role: Role;
  /** Datos profesionales opcionales (solo rol Médico). */
  doctor?: DoctorExtras;
}): Promise<RoleActionResult> {
  await requirePermission("roles");
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "email_invalido" };
  if (input.role === "paciente" || !ROLES.includes(input.role)) return { ok: false, error: "rol_invalido" };
  const pw = validatePassword(input.password);
  if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };
  const full_name = input.full_name.trim();
  if (input.role === "medico" && !full_name) return { ok: false, error: "medico_requiere_nombre" };

  const db = createAdminClient();
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true, // la cuenta queda lista para ingresar: no hay correo de confirmación
    user_metadata: { full_name: full_name || null },
    // La ONG va en app_metadata (solo la escribe service_role), nunca en user_metadata (la edita el usuario).
    // Al escribirse, el trigger de auth.users crea el perfil en esa ONG (migraciones 0027 y 0032).
    app_metadata: { tenant_id: TENANT_ID },
  });
  if (error || !data?.user) {
    return { ok: false, error: looksDuplicate(error?.message) ? "ya_existe" : "error" };
  }
  const userId = data.user.id;

  // Rol Médico: se crea su ficha profesional junto con la cuenta.
  let doctorId: string | null = null;
  if (input.role === "medico") {
    doctorId = await ensureDoctorFor(db, { fullName: full_name, extras: input.doctor, users: [] });
    if (!doctorId) {
      await db.auth.admin.deleteUser(userId);
      return { ok: false, error: "error" };
    }
  }

  // El trigger de auth.users crea el perfil como 'paciente'; acá se fija el rol real. Se manda la misma ONG: si el
  // perfil ya existe se actualiza esa fila (tenant_id no cambia); si no, se crea en la ONG.
  const { error: pe } = await db.from("profiles").upsert({
    id: userId,
    tenant_id: TENANT_ID,
    role: input.role,
    full_name: full_name || null,
    doctor_id: doctorId,
    active: true,
  });
  if (pe) {
    console.error("[roles] no se pudo fijar el rol del usuario nuevo", { code: pe.code });
    // Sin rol asignado quedaría como Paciente: se deshace todo lo creado.
    if (doctorId) await db.from("doctors").delete().eq("id", doctorId).eq("tenant_id", TENANT_ID);
    await db.auth.admin.deleteUser(userId);
    return { ok: false, error: "error" };
  }
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

/** Nombre y email de ingreso de cualquier usuario. */
export async function updateUserDetails(
  userId: string,
  input: { full_name: string; email: string },
): Promise<RoleActionResult> {
  await requirePermission("roles");
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "email_invalido" };
  const full_name = input.full_name.trim() || null;
  const db = createAdminClient();
  const users = await loadProfiles(db);
  const target = users.find((u) => u.id === userId);
  if (!target) return { ok: false, error: "no_encontrado" };

  const { error } = await db.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
    user_metadata: { full_name },
  });
  if (error) return { ok: false, error: looksDuplicate(error.message) ? "ya_existe" : "error" };
  const { error: pe } = await db.from("profiles").update({ full_name }).eq("id", userId).eq("tenant_id", TENANT_ID);
  if (pe) {
    console.error("[roles] no se pudo guardar el nombre", { code: pe.code });
    return { ok: false, error: "error" };
  }
  // El nombre del médico en la agenda y en los turnos es el de su cuenta.
  if (target.doctor_id && full_name) {
    await db.from("doctors").update({ full_name }).eq("id", target.doctor_id).eq("tenant_id", TENANT_ID);
  }
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

/** Define una contraseña nueva para el usuario (el Presidente se la comunica). */
export async function setUserPassword(userId: string, password: string): Promise<RoleActionResult> {
  await requirePermission("roles");
  const pw = validatePassword(password);
  if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };
  const db = createAdminClient();
  const users = await loadProfiles(db);
  if (!users.some((u) => u.id === userId)) return { ok: false, error: "no_encontrado" };
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  if (error) return { ok: false, error: "error" };
  return { ok: true };
}

/** Elimina la cuenta. Si tiene historial en el sistema no se puede: hay que desactivarla. */
export async function deleteUser(userId: string): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  const db = createAdminClient();
  const users = await loadProfiles(db);
  // Mismas protecciones que desactivar: no la propia y nunca el último Presidente.
  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newActive: false, users });
  if (!rule.ok) return rule;
  const doctorId = users.find((u) => u.id === userId)?.doctor_id ?? null;
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error) {
    console.error("[roles] eliminar usuario falló", { message: error.message });
    return { ok: false, error: "tiene_historial" };
  }
  await setDoctorActiveFlag(db, doctorId, false); // su historial de turnos queda, pero ya no recibe nuevos
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

export async function setUserRole(userId: string, role: Role): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  if (!ROLES.includes(role)) return { ok: false, error: "rol_invalido" };
  const db = createAdminClient();
  const users = await loadProfiles(db);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newRole: role, users });
  if (!rule.ok) return rule;
  const target = users.find((u) => u.id === userId)!;

  let doctorId: string | null = null;
  if (role === "medico") {
    if (target.doctor_id) doctorId = target.doctor_id;
    else {
      if (!target.full_name?.trim()) return { ok: false, error: "medico_requiere_nombre" };
      doctorId = await ensureDoctorFor(db, { fullName: target.full_name.trim(), users });
      if (!doctorId) return { ok: false, error: "error" };
    }
  }

  const { error } = await db
    .from("profiles")
    .update({ role, doctor_id: doctorId })
    .eq("id", userId)
    .eq("tenant_id", TENANT_ID);
  if (error) {
    console.error("[roles] cambio de rol falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  // Deja de ser Médico: su ficha se desactiva (el historial queda, pero no recibe turnos nuevos).
  if (role !== "medico" && target.doctor_id) await setDoctorActiveFlag(db, target.doctor_id, false);
  if (role === "medico") await setDoctorActiveFlag(db, doctorId, target.active);
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

export async function setUserActive(userId: string, active: boolean): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  const db = createAdminClient();
  const users = await loadProfiles(db);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newActive: active, users });
  if (!rule.ok) return rule;

  const doctorId = users.find((u) => u.id === userId)?.doctor_id ?? null;
  const { error } = await db.from("profiles").update({ active }).eq("id", userId).eq("tenant_id", TENANT_ID);
  if (error) {
    console.error("[roles] activar/desactivar falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  // Desactivar también bloquea el inicio de sesión; reactivar lo habilita.
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : BAN_FOREVER });
  await setDoctorActiveFlag(db, doctorId, active);
  if (banError) console.error("[roles] no se pudo (des)bloquear el inicio de sesión", { message: banError.message });
  revalidatePath("/admin/ajustes/roles");
  return { ok: true };
}
