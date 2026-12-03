"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { ROLES, type Role } from "@/lib/auth/permissions";
import { validateRoleChange } from "@/lib/auth/role-rules";
import { createAdminClient } from "@/lib/supabase/admin";
import { validatePassword } from "@/lib/auth/password-rules";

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

type ProfileRow = { id: string; role: Role; active: boolean; doctor_id: string | null; full_name: string | null };

async function loadProfiles(db: ReturnType<typeof createAdminClient>): Promise<ProfileRow[]> {
  const { data } = await db.from("profiles").select("id, role, active, doctor_id, full_name");
  return (data ?? []) as ProfileRow[];
}

/** Ficha de médico libre: no vinculada a otra cuenta distinta de `exceptUserId`. */
async function doctorIsFree(db: ReturnType<typeof createAdminClient>, doctorId: string, exceptUserId?: string) {
  const { data } = await db.from("profiles").select("id").eq("doctor_id", doctorId).maybeSingle();
  const row = data as { id: string } | null;
  return !row || row.id === exceptUserId;
}

export async function listOrgUsers(): Promise<OrgUser[]> {
  await requirePermission("roles");
  const db = createAdminClient();
  const [profiles, authRes, doctors] = await Promise.all([
    loadProfiles(db),
    db.auth.admin.listUsers({ page: 1, perPage: 200 }),
    db.from("doctors").select("id, full_name"),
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
  doctor_id?: string;
}): Promise<RoleActionResult> {
  await requirePermission("roles");
  const email = input.email.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { ok: false, error: "email_invalido" };
  if (input.role === "paciente" || !ROLES.includes(input.role)) return { ok: false, error: "rol_invalido" };
  const pw = validatePassword(input.password);
  if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };

  const db = createAdminClient();
  if (input.role === "medico") {
    if (!input.doctor_id) return { ok: false, error: "medico_requiere_ficha" };
    if (!(await doctorIsFree(db, input.doctor_id))) return { ok: false, error: "ficha_ocupada" };
  }

  const full_name = input.full_name.trim() || null;
  const { data, error } = await db.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true, // la cuenta queda lista para ingresar: no hay correo de confirmación
    user_metadata: { full_name },
  });
  if (error || !data?.user) {
    return { ok: false, error: looksDuplicate(error?.message) ? "ya_existe" : "error" };
  }

  // El trigger de auth.users crea el perfil como 'paciente'; acá se fija el rol real.
  const { error: pe } = await db.from("profiles").upsert({
    id: data.user.id,
    role: input.role,
    full_name,
    doctor_id: input.role === "medico" ? (input.doctor_id ?? null) : null,
    active: true,
  });
  if (pe) {
    console.error("[roles] no se pudo fijar el rol del usuario nuevo", { code: pe.code });
    // Sin rol asignado quedaría como Paciente: se deshace la creación.
    await db.auth.admin.deleteUser(data.user.id);
    return { ok: false, error: pe.code === "23505" ? "ficha_ocupada" : "error" };
  }
  revalidatePath("/admin/ajustes/roles");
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
  if (!users.some((u) => u.id === userId)) return { ok: false, error: "no_encontrado" };

  const { error } = await db.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
    user_metadata: { full_name },
  });
  if (error) return { ok: false, error: looksDuplicate(error.message) ? "ya_existe" : "error" };
  const { error: pe } = await db.from("profiles").update({ full_name }).eq("id", userId);
  if (pe) {
    console.error("[roles] no se pudo guardar el nombre", { code: pe.code });
    return { ok: false, error: "error" };
  }
  revalidatePath("/admin/ajustes/roles");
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
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error) {
    console.error("[roles] eliminar usuario falló", { message: error.message });
    return { ok: false, error: "tiene_historial" };
  }
  revalidatePath("/admin/ajustes/roles");
  return { ok: true };
}

export async function setUserRole(userId: string, role: Role, doctorId?: string | null): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  if (!ROLES.includes(role)) return { ok: false, error: "rol_invalido" };
  const db = createAdminClient();
  const users = await loadProfiles(db);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newRole: role, users });
  if (!rule.ok) return rule;

  if (role === "medico") {
    if (!doctorId) return { ok: false, error: "medico_requiere_ficha" };
    if (!(await doctorIsFree(db, doctorId, userId))) return { ok: false, error: "ficha_ocupada" };
  }

  const { error } = await db
    .from("profiles")
    .update({ role, doctor_id: role === "medico" ? (doctorId ?? null) : null })
    .eq("id", userId);
  if (error) {
    console.error("[roles] cambio de rol falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  revalidatePath("/admin/ajustes/roles");
  return { ok: true };
}

export async function setUserActive(userId: string, active: boolean): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  const db = createAdminClient();
  const users = await loadProfiles(db);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newActive: active, users });
  if (!rule.ok) return rule;

  const { error } = await db.from("profiles").update({ active }).eq("id", userId);
  if (error) {
    console.error("[roles] activar/desactivar falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  // Desactivar también bloquea el inicio de sesión; reactivar lo habilita.
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : BAN_FOREVER });
  if (banError) console.error("[roles] no se pudo (des)bloquear el inicio de sesión", { message: banError.message });
  revalidatePath("/admin/ajustes/roles");
  return { ok: true };
}
