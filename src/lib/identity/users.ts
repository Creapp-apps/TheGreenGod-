import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Role } from "@/lib/auth/permissions";
import { getMailer } from "@/lib/mail/mailer";
import { inviteEmail } from "@/lib/mail/templates";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildAlias, isAlias } from "./alias";
import { normalizeEmail } from "./email";
import { newToken, tokenExpiry } from "./tokens";

/**
 * Usuarios de una ONG (spec §7.1, §7.3). Auth guarda un alias (`u_<uuid>@t-<short>.id.miong.invalid`); el email
 * real vive en `tenant_users.login_email`, que es el que se muestra y al que se mandan los mails.
 * Todas las funciones reciben la ONG explícita y filtran por ella: el cliente admin (service_role) ve todas las ONG.
 * Cliente de plataforma = createAdminClient (acceso de plataforma; la Fase 3 lo reemplaza por getTenantDb).
 */

export type UserResult = { ok: boolean; error?: string };

export type CreateTenantUserInput = {
  loginEmail: string;
  fullName: string;
  role: Role;
  /** true: contraseña aleatoria que nadie conoce + enlace de invitación al email real. */
  invite: boolean;
  /** Obligatoria si invite = false (el llamador ya la validó). */
  password?: string;
  /**
   * Paso extra antes de fijar el perfil (la ficha del Médico). Devuelve su doctor_id y cómo deshacerlo;
   * null si falló (se deshace la cuenta).
   */
  prepare?: () => Promise<{ doctorId: string | null; undo: () => Promise<void> } | null>;
};

export type CreateTenantUserResult =
  | { ok: true; userId: string; inviteLink?: string }
  | { ok: false; error: "email_invalido" | "ya_existe" | "error" };

const UNIQUE_VIOLATION = "23505";
const LIST_PER_PAGE = 200;
const LIST_MAX_PAGES = 500; // tope de seguridad: 100.000 usuarios de Auth

/** Base de los enlaces: SITE_URL sin barra final; en desarrollo, http://localhost:3000. null si falta en producción. */
export function siteBaseUrl(): string | null {
  const raw = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (raw) return raw;
  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

async function tenantName(db: Db, tenantId: string): Promise<string> {
  const { data } = await db.from("tenants").select("name").eq("id", tenantId).maybeSingle();
  return (data as { name?: string } | null)?.name || "tu ONG";
}

type Db = ReturnType<typeof createAdminClient>;

export async function createTenantUser(tenantId: string, input: CreateTenantUserInput): Promise<CreateTenantUserResult> {
  const loginEmail = normalizeEmail(input.loginEmail);
  if (!loginEmail) return { ok: false, error: "email_invalido" };
  if (!input.invite && !input.password) return { ok: false, error: "error" };
  const base = input.invite ? siteBaseUrl() : null;
  if (input.invite && !base) {
    console.error("[users] falta SITE_URL: no se puede armar el enlace de invitación");
    return { ok: false, error: "error" };
  }
  const fullName = input.fullName.trim() || null;
  const db = createAdminClient();

  // Verificación previa para no crear un usuario de Auth de más (la unicidad real la da la base: 23505 abajo).
  const { data: existing } = await db
    .from("tenant_users")
    .select("auth_user_id")
    .eq("tenant_id", tenantId)
    .eq("login_email", loginEmail)
    .maybeSingle();
  if (existing) return { ok: false, error: "ya_existe" };

  // El uuid del alias lo genera la app; el id del usuario de Auth lo asigna GoTrue (son independientes).
  const alias = buildAlias(tenantId, randomUUID());
  const { data, error } = await db.auth.admin.createUser({
    email: alias,
    // Con invitación, una contraseña aleatoria que nadie conoce hasta que la persona use el enlace.
    password: input.invite ? randomBytes(32).toString("base64url") : input.password,
    email_confirm: true, // no hay correo de confirmación de Supabase: el alias no es una casilla real
    user_metadata: { full_name: fullName },
    // La ONG va en app_metadata (solo la escribe service_role). El trigger de auth.users crea el perfil ahí.
    app_metadata: { tenant_id: tenantId },
  });
  if (error || !data?.user) {
    console.error("[users] no se pudo crear el usuario de Auth", { message: error?.message });
    return { ok: false, error: "error" };
  }
  const userId = data.user.id;
  let undoPrepare: (() => Promise<void>) | null = null;
  // Borrar el usuario de Auth arrastra en cascada tenant_users, password_resets y el perfil.
  const rollback = async (err: "ya_existe" | "error"): Promise<CreateTenantUserResult> => {
    if (undoPrepare) await undoPrepare();
    const { error: de } = await db.auth.admin.deleteUser(userId);
    if (de) console.error("[users] no se pudo deshacer el usuario de Auth", { message: de.message });
    return { ok: false, error: err };
  };

  const { error: tue } = await db
    .from("tenant_users")
    .insert({ auth_user_id: userId, tenant_id: tenantId, login_email: loginEmail, alias_email: alias });
  if (tue) {
    if (tue.code !== UNIQUE_VIOLATION) console.error("[users] no se pudo guardar tenant_users", { code: tue.code });
    return rollback(tue.code === UNIQUE_VIOLATION ? "ya_existe" : "error");
  }

  let doctorId: string | null = null;
  if (input.prepare) {
    const prep = await input.prepare();
    if (!prep) return rollback("error");
    doctorId = prep.doctorId;
    undoPrepare = prep.undo;
  }

  // El trigger crea el perfil como 'paciente'; acá se fija el rol real en la misma ONG.
  const { error: pe } = await db.from("profiles").upsert({
    id: userId,
    tenant_id: tenantId,
    role: input.role,
    full_name: fullName,
    doctor_id: doctorId,
    active: true,
  });
  if (pe) {
    console.error("[users] no se pudo fijar el rol del usuario nuevo", { code: pe.code });
    return rollback("error");
  }

  if (!input.invite) return { ok: true, userId };

  const { token, hash } = newToken();
  const { error: re } = await db.from("password_resets").insert({
    tenant_id: tenantId,
    auth_user_id: userId,
    kind: "invite",
    token_hash: hash,
    expires_at: tokenExpiry("invite").toISOString(),
  });
  if (re) {
    console.error("[users] no se pudo guardar la invitación", { code: re.code });
    return rollback("error");
  }

  const inviteLink = `${base}/invitacion/${token}`;
  const orgName = await tenantName(db, tenantId);
  let sent = false;
  try {
    const mail = inviteEmail({ orgName, link: inviteLink, expiresHours: 24 });
    sent = (await getMailer().send({ to: loginEmail, fromName: orgName, ...mail })).ok;
  } catch (e) {
    console.error("[users] falló el envío de la invitación", { message: (e as Error).message });
  }
  // La cuenta ya existe: si el mail no salió, el enlace se muestra para copiarlo y mandarlo por otro medio.
  return sent ? { ok: true, userId } : { ok: true, userId, inviteLink };
}

/** Cambia el email de ingreso (tenant_users.login_email). El alias y el email de Auth no cambian. */
export async function changeLoginEmail(tenantId: string, userId: string, newEmail: string): Promise<UserResult> {
  const loginEmail = normalizeEmail(newEmail);
  if (!loginEmail) return { ok: false, error: "email_invalido" };
  const db = createAdminClient();
  const { data, error } = await db
    .from("tenant_users")
    .update({ login_email: loginEmail })
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .select("auth_user_id");
  if (error) {
    if (error.code === UNIQUE_VIOLATION) return { ok: false, error: "ya_existe" };
    console.error("[users] no se pudo cambiar el email de ingreso", { code: error.code });
    return { ok: false, error: "error" };
  }
  if (!data || (data as unknown[]).length === 0) return { ok: false, error: "no_encontrado" };
  return { ok: true };
}

/** Borra el usuario de Auth de la ONG (cascada a tenant_users y al perfil). Con historial, la base lo impide. */
export async function deleteTenantUser(tenantId: string, userId: string): Promise<UserResult> {
  const db = createAdminClient();
  const { data } = await db
    .from("tenant_users")
    .select("auth_user_id")
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .maybeSingle();
  if (!data) return { ok: false, error: "no_encontrado" };
  const { error } = await db.auth.admin.deleteUser(userId);
  if (error) {
    console.error("[users] eliminar usuario falló", { message: error.message });
    return { ok: false, error: "tiene_historial" };
  }
  return { ok: true };
}

/** Invitaciones vigentes y sin usar de la ONG (ids de usuario). */
async function pendingInvites(db: Db, tenantId: string, userId?: string): Promise<Set<string>> {
  let q = db
    .from("password_resets")
    .select("auth_user_id")
    .eq("tenant_id", tenantId)
    .eq("kind", "invite")
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString());
  if (userId) q = q.eq("auth_user_id", userId);
  const { data } = await q;
  return new Set(((data ?? []) as { auth_user_id: string }[]).map((r) => r.auth_user_id));
}

/** ¿El usuario tiene una invitación vigente sin usar? */
export async function hasPendingInvite(tenantId: string, userId: string): Promise<boolean> {
  return (await pendingInvites(createAdminClient(), tenantId, userId)).has(userId);
}

export type DirectoryEntry = { loginEmail: string | null; lastSignInAt: string | null; invitePending: boolean };

/**
 * Datos de cuenta de los usuarios de la ONG: email de ingreso real (nunca el alias), último ingreso e invitación
 * pendiente. El último ingreso sale de auth.admin.listUsers, que no filtra por ONG: se pagina completo.
 */
export async function tenantUserDirectory(tenantId: string): Promise<Map<string, DirectoryEntry>> {
  const db = createAdminClient();
  const [tu, pending] = await Promise.all([
    db.from("tenant_users").select("auth_user_id, login_email").eq("tenant_id", tenantId),
    pendingInvites(db, tenantId),
  ]);
  const out = new Map<string, DirectoryEntry>();
  for (const r of (tu.data ?? []) as { auth_user_id: string; login_email: string }[]) {
    out.set(r.auth_user_id, {
      loginEmail: isAlias(r.login_email) ? null : r.login_email,
      lastSignInAt: null,
      invitePending: pending.has(r.auth_user_id),
    });
  }
  for (let page = 1; page <= LIST_MAX_PAGES; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: LIST_PER_PAGE });
    if (error) {
      console.error("[users] listUsers falló", { message: error.message });
      break;
    }
    const users = data?.users ?? [];
    for (const u of users) {
      const e = out.get(u.id);
      if (e) e.lastSignInAt = u.last_sign_in_at ?? null;
    }
    if (users.length < LIST_PER_PAGE) break;
  }
  return out;
}
