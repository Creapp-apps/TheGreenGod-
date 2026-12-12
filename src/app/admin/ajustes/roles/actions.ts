"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/roles";
import { ROLES, type Role } from "@/lib/auth/permissions";
import { validateRoleChange } from "@/lib/auth/role-rules";
import { getTenantDb, type TenantDb } from "@/lib/tenant/db";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";
import { validatePassword } from "@/lib/auth/password-rules";
import { normalizeEmail } from "@/lib/identity/email";
import {
  changeLoginEmail,
  createTenantUser,
  deleteTenantUser,
  hasPendingInvite,
  setTenantUserAccess,
  setTenantUserPassword,
  tenantUserDirectory,
} from "@/lib/identity/users";

export type OrgUser = {
  id: string;
  /** Email de ingreso real (tenant_users.login_email). Nunca el alias de Auth. */
  email: string | null;
  full_name: string | null;
  role: Role;
  active: boolean;
  doctor_id: string | null;
  doctor_name: string | null;
  last_sign_in_at: string | null;
  /** Tiene una invitación vigente sin usar: todavía no eligió su contraseña. */
  invite_pending: boolean;
};

/** Cupo de usuarios del plan: "cupo_staff" si sumar una persona al staff pasa el tope duro; null si entra (o falla abierto). */
async function staffQuotaError(tenantId: string): Promise<"cupo_staff" | null> {
  try {
    await assertQuota(tenantId, "staff");
    return null;
  } catch (e) {
    if (e instanceof QuotaError) return "cupo_staff";
    throw e;
  }
}

export type RoleActionResult = { ok: boolean; error?: string };
export type CreateUserResult = RoleActionResult & {
  /** Se mandó (o se intentó mandar) una invitación. */
  invited?: boolean;
  /** Solo si el mail de invitación no salió: el enlace para copiarlo y mandarlo por otro medio. */
  inviteLink?: string;
};

// profiles y doctors van por getTenantDb(profile.tenantId): la ONG sale de la sesión verificada. Todo lo de Auth y
// tenant_users pasa por identity/users.ts.

type ProfileRow = { id: string; role: Role; active: boolean; doctor_id: string | null; full_name: string | null };

async function loadProfiles(db: Db, tenantId: string): Promise<ProfileRow[]> {
  const { data } = await db.from("profiles").select("id, role, active, doctor_id, full_name").eq("tenant_id", tenantId);
  return (data ?? []) as ProfileRow[];
}

type Db = TenantDb;

export type DoctorExtras = { matricula?: string; refeps?: string; especialidad?: string };

const clean = (v?: string) => (v && v.trim() !== "" ? v.trim() : null);

/**
 * Ficha profesional del usuario con rol Médico: el médico existe en el sistema porque tiene una cuenta con ese rol.
 * Si la persona fue Médico antes (ficha desactivada con su mismo nombre y sin cuenta vinculada) se reutiliza y se
 * reactiva, para no duplicar fichas; si no, se crea una. `reused` dice cuál de las dos pasó (para deshacerlo).
 */
async function ensureDoctorFor(
  db: Db,
  tenantId: string,
  p: { fullName: string; extras?: DoctorExtras; email?: string; users: ProfileRow[] },
): Promise<{ id: string; reused: boolean } | null> {
  const { data: candidates } = await db
    .from("doctors")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("full_name", p.fullName)
    .eq("active", false);
  const linked = new Set(p.users.map((u) => u.doctor_id).filter(Boolean));
  const reusable = ((candidates ?? []) as { id: string }[]).find((d) => !linked.has(d.id));
  if (reusable) {
    const { error } = await db.from("doctors").update({ active: true, ...(p.email ? { email: p.email } : {}) }).eq("id", reusable.id).eq("tenant_id", tenantId);
    return error ? null : { id: reusable.id, reused: true };
  }
  const { data, error } = await db
    .from("doctors")
    .insert({
      full_name: p.fullName,
      matricula: clean(p.extras?.matricula),
      refeps: clean(p.extras?.refeps),
      especialidad: clean(p.extras?.especialidad),
      email: p.email ?? null,
      active: true,
      tenant_id: tenantId,
    })
    .select("id")
    .single();
  if (error || !data) return null;
  return { id: (data as { id: string }).id, reused: false };
}

/** Activa o desactiva la ficha (un médico sin acceso no puede recibir turnos nuevos). */
async function setDoctorActiveFlag(db: Db, tenantId: string, doctorId: string | null, active: boolean) {
  if (!doctorId) return;
  const { error } = await db.from("doctors").update({ active }).eq("id", doctorId).eq("tenant_id", tenantId);
  if (error) console.error("[roles] no se pudo actualizar la ficha del médico", { code: error.code });
}

/**
 * Borra de verdad la ficha del médico al eliminar su cuenta. Solo si tiene turnos registrados la base lo impide
 * (FK restrict): ahí queda desactivada para conservar el historial y no recibe turnos nuevos.
 */
async function removeDoctorRecord(db: Db, tenantId: string, doctorId: string | null) {
  if (!doctorId) return;
  const { error } = await db.from("doctors").delete().eq("id", doctorId).eq("tenant_id", tenantId);
  if (error) await setDoctorActiveFlag(db, tenantId, doctorId, false);
}

export async function listOrgUsers(): Promise<OrgUser[]> {
  const { tenantId } = await requirePermission("roles");
  const db = getTenantDb(tenantId);
  const [profiles, directory, doctors] = await Promise.all([
    loadProfiles(db, tenantId),
    tenantUserDirectory(tenantId),
    db.from("doctors").select("id, full_name").eq("tenant_id", tenantId),
  ]);
  const docName = new Map(((doctors.data ?? []) as { id: string; full_name: string }[]).map((d) => [d.id, d.full_name]));
  return profiles
    .map((p) => {
      const acc = directory.get(p.id);
      return {
        id: p.id,
        email: acc?.loginEmail ?? null,
        full_name: p.full_name,
        role: p.role,
        active: p.active,
        doctor_id: p.doctor_id,
        doctor_name: p.doctor_id ? (docName.get(p.doctor_id) ?? null) : null,
        last_sign_in_at: acc?.lastSignInAt ?? null,
        invite_pending: acc?.invitePending ?? false,
      };
    })
    .sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || (a.full_name ?? "").localeCompare(b.full_name ?? ""));
}

/**
 * El Presidente crea la cuenta con el email real y el rol. Por defecto se le manda a la persona una invitación
 * para que elija su contraseña; sin invitación, el Presidente define la contraseña inicial.
 */
export async function createUser(input: {
  email: string;
  full_name: string;
  role: Role;
  /** Mandar invitación por email (por defecto, sí). */
  invite?: boolean;
  /** Solo sin invitación. */
  password?: string;
  /** Datos profesionales opcionales (solo rol Médico). */
  doctor?: DoctorExtras;
}): Promise<CreateUserResult> {
  const { tenantId } = await requirePermission("roles");
  const invite = input.invite ?? true;
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, error: "email_invalido" };
  if (input.role === "paciente" || !ROLES.includes(input.role)) return { ok: false, error: "rol_invalido" };
  if (!invite) {
    const pw = validatePassword(input.password ?? "");
    if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };
  }
  const full_name = input.full_name.trim();
  if (input.role === "medico" && !full_name) return { ok: false, error: "medico_requiere_nombre" };

  const db = getTenantDb(tenantId);
  // Rol Médico: se crea (o reutiliza) su ficha profesional junto con la cuenta; si algo falla después, se deshace.
  // Se pasan los usuarios de la ONG para no reutilizar una ficha que ya está vinculada a otra cuenta.
  const prepare =
    input.role === "medico"
      ? async () => {
          const users = await loadProfiles(db, tenantId);
          const doc = await ensureDoctorFor(db, tenantId, { fullName: full_name, extras: input.doctor, email, users });
          if (!doc) return null;
          return {
            doctorId: doc.id,
            undo: async () => {
              if (doc.reused) await setDoctorActiveFlag(db, tenantId, doc.id, false);
              else await db.from("doctors").delete().eq("id", doc.id).eq("tenant_id", tenantId);
            },
          };
        }
      : undefined;

  const res = await createTenantUser(tenantId, {
    loginEmail: email,
    fullName: full_name,
    role: input.role,
    invite,
    password: invite ? undefined : input.password,
    prepare,
  });
  if (!res.ok) return { ok: false, error: res.error };
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return res.inviteLink ? { ok: true, invited: invite, inviteLink: res.inviteLink } : { ok: true, invited: invite };
}

/** Nombre y email de ingreso (el real, en tenant_users). El alias de Auth no cambia. */
export async function updateUserDetails(
  userId: string,
  input: { full_name: string; email: string },
): Promise<RoleActionResult & { reinvited?: boolean; inviteLink?: string }> {
  const { tenantId } = await requirePermission("roles");
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, error: "email_invalido" };
  const full_name = input.full_name.trim() || null;
  const db = getTenantDb(tenantId);
  const users = await loadProfiles(db, tenantId);
  const target = users.find((u) => u.id === userId);
  if (!target) return { ok: false, error: "no_encontrado" };

  // Si tenía una invitación pendiente, changeLoginEmail la anula y manda una nueva al email nuevo.
  const changed = await changeLoginEmail(tenantId, userId, email);
  if (!changed.ok) return changed;
  const { error: pe } = await db.from("profiles").update({ full_name }).eq("id", userId).eq("tenant_id", tenantId);
  if (pe) {
    console.error("[roles] no se pudo guardar el nombre", { code: pe.code });
    return { ok: false, error: "error" };
  }
  // El nombre del médico en la agenda y en los turnos es el de su cuenta.
  // Y su email profesional es siempre el de ingreso: nunca puede haber dos distintos.
  if (target.doctor_id) {
    await db.from("doctors").update({ ...(full_name ? { full_name } : {}), email }).eq("id", target.doctor_id).eq("tenant_id", tenantId);
  }
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  if (!changed.reinvited) return { ok: true };
  return changed.inviteLink ? { ok: true, reinvited: true, inviteLink: changed.inviteLink } : { ok: true, reinvited: true };
}

/**
 * Define una contraseña nueva para el usuario (el Presidente se la comunica). No si tiene una invitación pendiente:
 * en ese caso la contraseña la elige la persona desde el enlace.
 */
export async function setUserPassword(userId: string, password: string): Promise<RoleActionResult> {
  const { tenantId } = await requirePermission("roles");
  const pw = validatePassword(password);
  if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };
  const db = getTenantDb(tenantId);
  const users = await loadProfiles(db, tenantId);
  if (!users.some((u) => u.id === userId)) return { ok: false, error: "no_encontrado" };
  if (await hasPendingInvite(tenantId, userId)) return { ok: false, error: "invitacion_pendiente" };
  return setTenantUserPassword(tenantId, userId, password);
}

/** Elimina la cuenta. Si tiene historial en el sistema no se puede: hay que desactivarla. */
export async function deleteUser(userId: string): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  const db = getTenantDb(me.tenantId);
  const users = await loadProfiles(db, me.tenantId);
  // Mismas protecciones que desactivar: no la propia y nunca el último Presidente.
  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newActive: false, users });
  if (!rule.ok) return rule;
  const doctorId = users.find((u) => u.id === userId)?.doctor_id ?? null;
  const res = await deleteTenantUser(me.tenantId, userId);
  if (!res.ok) return res;
  await removeDoctorRecord(db, me.tenantId, doctorId);
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

export async function setUserRole(userId: string, role: Role): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  if (!ROLES.includes(role)) return { ok: false, error: "rol_invalido" };
  const db = getTenantDb(me.tenantId);
  const users = await loadProfiles(db, me.tenantId);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newRole: role, users });
  if (!rule.ok) return rule;
  const target = users.find((u) => u.id === userId)!;
  // Un paciente activo que pasa a staff suma al cupo de usuarios: se chequea ANTES de escribir.
  if (target.role === "paciente" && role !== "paciente" && target.active) {
    const q = await staffQuotaError(me.tenantId);
    if (q) return { ok: false, error: q };
  }

  let doctorId: string | null = null;
  const loginEmail = role === "medico" ? ((await tenantUserDirectory(me.tenantId)).get(userId)?.loginEmail ?? undefined) : undefined;
  if (role === "medico") {
    if (target.doctor_id) doctorId = target.doctor_id;
    else {
      if (!target.full_name?.trim()) return { ok: false, error: "medico_requiere_nombre" };
      const doc = await ensureDoctorFor(db, me.tenantId, { fullName: target.full_name.trim(), email: loginEmail, users });
      if (!doc) return { ok: false, error: "error" };
      doctorId = doc.id;
    }
  }

  const { error } = await db
    .from("profiles")
    .update({ role, doctor_id: doctorId })
    .eq("id", userId)
    .eq("tenant_id", me.tenantId);
  if (error) {
    console.error("[roles] cambio de rol falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  // Deja de ser Médico: su ficha se desactiva (el historial queda, pero no recibe turnos nuevos).
  if (role !== "medico" && target.doctor_id) await setDoctorActiveFlag(db, me.tenantId, target.doctor_id, false);
  if (role === "medico") {
    await setDoctorActiveFlag(db, me.tenantId, doctorId, target.active);
    if (doctorId && loginEmail) await db.from("doctors").update({ email: loginEmail }).eq("id", doctorId).eq("tenant_id", me.tenantId);
  }
  revalidatePath("/admin/ajustes/roles");
  revalidatePath("/admin/medicos");
  return { ok: true };
}

export async function setUserActive(userId: string, active: boolean): Promise<RoleActionResult> {
  const me = await requirePermission("roles");
  const db = getTenantDb(me.tenantId);
  const users = await loadProfiles(db, me.tenantId);

  const rule = validateRoleChange({ actorId: me.id, targetId: userId, newActive: active, users });
  if (!rule.ok) return rule;

  const target = users.find((u) => u.id === userId);
  // Reactivar a alguien del staff suma al cupo de usuarios: se chequea ANTES de escribir.
  if (active && target && !target.active && target.role !== "paciente") {
    const q = await staffQuotaError(me.tenantId);
    if (q) return { ok: false, error: q };
  }
  const doctorId = target?.doctor_id ?? null;
  const { error } = await db.from("profiles").update({ active }).eq("id", userId).eq("tenant_id", me.tenantId);
  if (error) {
    console.error("[roles] activar/desactivar falló", { code: error.code });
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "error" };
  }
  // Desactivar también bloquea el inicio de sesión (ban de Auth + tenant_users.disabled_at, que mira el login
  // por ONG); reactivar lo habilita.
  const access = await setTenantUserAccess(me.tenantId, userId, active);
  if (!access.ok) {
    // El bloqueo del login quedó a medias: se revierte el perfil al valor previo para no dejar un usuario "activo" que no
    // puede entrar (o "inactivo" que sí). Si hasta la reversa falla, se avisa y el Presidente reintenta (el paso es idempotente).
    const prior = target ? target.active : !active;
    const { error: revertError } = await db.from("profiles").update({ active: prior }).eq("id", userId).eq("tenant_id", me.tenantId);
    if (revertError) console.error("[roles] no se pudo revertir el perfil tras un bloqueo fallido", { code: revertError.code });
    // Auth y tenant_users se escriben por separado: uno pudo salir y el otro no. Se reintenta best-effort llevar AMBOS al valor previo.
    try {
      const undo = await setTenantUserAccess(me.tenantId, userId, prior);
      if (!undo.ok) console.error("[roles] el bloqueo del login quedó a medias y no se pudo deshacer");
    } catch {
      console.error("[roles] el bloqueo del login quedó a medias y no se pudo deshacer");
    }
    revalidatePath("/admin/ajustes/roles");
    return { ok: false, error: "error" };
  }
  await setDoctorActiveFlag(db, me.tenantId, doctorId, active);
  revalidatePath("/admin/ajustes/roles");
  return { ok: true };
}
