import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import type { Role } from "@/lib/auth/permissions";
import { getMailer } from "@/lib/mail/mailer";
import { inviteEmail } from "@/lib/mail/templates";
import { emailBrand } from "@/lib/mail/brand";
import { createPlatformClient } from "@/lib/platform/db";
import { assertQuota, QuotaError } from "@/lib/usage/quotas";
import { getTenantDb } from "@/lib/tenant/db";
import { buildAlias, isAlias } from "./alias";
import { normalizeEmail } from "./email";
import { createToken, requestLinkBase, orgDisplayName, siteBaseUrl, voidPendingTokens, type Db } from "./reset";

export { siteBaseUrl };

/**
 * Usuarios de una ONG (spec §7.1, §7.3). Auth guarda un alias (formato en ./alias.ts); el email
 * real vive en `tenant_users.login_email`, que es el que se muestra y al que se mandan los mails.
 * Todas las funciones reciben la ONG explícita y filtran por ella: el cliente admin (service_role) ve todas las ONG.
 * Cliente de plataforma (createPlatformClient) solo para GoTrue Admin, tenant_users y password_resets;
 * los perfiles (`profiles`) van por getTenantDb(tenantId).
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
  | { ok: false; error: "email_invalido" | "ya_existe" | "cupo_staff" | "error" };

const UNIQUE_VIOLATION = "23505";
const AUTH_CONCURRENCY = 10;

/** Email de ingreso válido: formato correcto y nunca un alias ni un dominio `.invalid` (no recibe mails). */
function loginEmailFrom(raw: string): string | null {
  const email = normalizeEmail(raw);
  if (!email || isAlias(email) || email.endsWith(".invalid")) return null;
  return email;
}

export async function createTenantUser(tenantId: string, input: CreateTenantUserInput): Promise<CreateTenantUserResult> {
  const loginEmail = loginEmailFrom(input.loginEmail);
  if (!loginEmail) return { ok: false, error: "email_invalido" };
  if (!input.invite && !input.password) return { ok: false, error: "error" };
  // El enlace apunta al host de esta ONG (el del request), donde consumeToken lo acepta.
  const base = input.invite ? await requestLinkBase(tenantId) : null;
  if (input.invite && !base) {
    console.error("[users] sin base para el enlace de invitación (host de la ONG o SITE_URL)");
    return { ok: false, error: "error" };
  }
  const fullName = input.fullName.trim() || null;
  const db = createPlatformClient();

  // Verificación previa para no crear un usuario de Auth de más (la unicidad real la da la base: 23505 abajo).
  const { data: existing } = await db
    .from("tenant_users")
    .select("auth_user_id")
    .eq("tenant_id", tenantId)
    .eq("login_email", loginEmail)
    .maybeSingle();
  if (existing) return { ok: false, error: "ya_existe" };

  // Cupo de usuarios del plan: ANTES de crear la cuenta de Auth (un rechazo no deja nada a medias).
  if (input.role !== "paciente") {
    try {
      await assertQuota(tenantId, "staff");
    } catch (e) {
      if (e instanceof QuotaError) return { ok: false, error: "cupo_staff" };
      throw e;
    }
  }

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
    if (undoPrepare) {
      try {
        await undoPrepare();
      } catch (e) {
        console.error("[users] no se pudo deshacer la ficha del médico", { message: (e as Error).message });
      }
    }
    const { error: de } = await db.auth.admin.deleteUser(userId);
    if (de) {
      console.error("[users] no se pudo deshacer el usuario de Auth", { message: de.message });
      // Sin la fila de tenant_users el usuario huérfano no puede ingresar ni ocupa el email en la ONG.
      await db.from("tenant_users").delete().eq("tenant_id", tenantId).eq("auth_user_id", userId);
    }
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

  // El trigger crea el perfil como 'paciente'; acá se fija el rol real en la misma ONG. Update y no upsert:
  // getTenantDb exige un conflicto con tenant_id y profiles no tiene esa clave. Sin fila (el trigger no corrió) falla.
  const { data: fixed, error: pe } = await getTenantDb(tenantId)
    .from("profiles")
    .update({ role: input.role, full_name: fullName, doctor_id: doctorId, active: true })
    .eq("id", userId)
    .eq("tenant_id", tenantId)
    .select("id");
  if (pe || !fixed || fixed.length === 0) {
    console.error("[users] no se pudo fijar el rol del usuario nuevo", { code: pe?.code ?? "sin_perfil" });
    return rollback("error");
  }

  if (!input.invite) return { ok: true, userId };

  const inv = await createToken(db, tenantId, userId, "invite", base!);
  if (!inv) return rollback("error");
  // La cuenta ya existe: si el mail no salió, el enlace se muestra para copiarlo y mandarlo por otro medio.
  const sent = await sendInvite(tenantId, loginEmail, inv.link);
  return sent ? { ok: true, userId } : { ok: true, userId, inviteLink: inv.link };
}

/** Manda el enlace de invitación al email real. false si no salió (nunca lanza). */
async function sendInvite(tenantId: string, loginEmail: string, link: string): Promise<boolean> {
  const orgName = await orgDisplayName(tenantId);
  try {
    const mail = inviteEmail({ orgName, link, expiresHours: 24, brand: await emailBrand(tenantId) });
    return (await getMailer().send({ to: loginEmail, fromName: orgName, ...mail })).ok;
  } catch (e) {
    console.error("[users] falló el envío de la invitación", { message: (e as Error).message });
    return false;
  }
}

export type ChangeLoginEmailResult = UserResult & {
  /** Tenía una invitación pendiente: se anuló y se mandó una nueva al email nuevo. */
  reinvited?: boolean;
  /** Solo si el mail de la nueva invitación no salió: el enlace para copiarlo. */
  inviteLink?: string;
};

/**
 * Cambia el email de ingreso (tenant_users.login_email). El alias y el email de Auth no cambian.
 * Spec §7.3 pide reconfirmar el email nuevo; ruling de la Fase 2: el cambio lo hace el Presidente (autorizado por
 * la ONG), así que no se exige reconfirmación. Al cambiarlo, los enlaces sin usar (mandados al email viejo) dejan
 * de servir; si había una invitación pendiente, se manda una nueva al email nuevo.
 */
export async function changeLoginEmail(tenantId: string, userId: string, newEmail: string): Promise<ChangeLoginEmailResult> {
  const loginEmail = loginEmailFrom(newEmail);
  if (!loginEmail) return { ok: false, error: "email_invalido" };
  const db = createPlatformClient();
  const { data: current } = await db
    .from("tenant_users")
    .select("login_email")
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .maybeSingle();
  if (!current) return { ok: false, error: "no_encontrado" };
  const oldEmail = (current as { login_email: string }).login_email;
  if (oldEmail === loginEmail) return { ok: true };

  const reinvite = (await pendingInvites(db, tenantId, userId)).has(userId);
  const base = reinvite ? await requestLinkBase(tenantId) : null;
  if (reinvite && !base) {
    console.error("[users] sin base para reenviar la invitación (host de la ONG o SITE_URL)");
    return { ok: false, error: "error" };
  }

  // Orden pensado para que un fallo no deje nada a medias (y el reintento pueda completarse):
  // 1) se crea la invitación nueva (sin mandarla); 2) se guarda el email; 3) se anulan los enlaces viejos;
  // 4) recién ahí se manda el mail. Si falla 2 o 3, se deshace lo anterior.
  let fresh: { id: string; link: string } | null = null;
  if (reinvite) {
    fresh = await createToken(db, tenantId, userId, "invite", base!);
    if (!fresh) return { ok: false, error: "error" };
  }
  const dropFresh = async () => {
    if (fresh) await db.from("password_resets").delete().eq("id", fresh.id).eq("tenant_id", tenantId);
  };

  // Update condicional: si otro cambio ganó la carrera (el email ya no es el que se leyó), no se pisa.
  const { data: updated, error } = await db
    .from("tenant_users")
    .update({ login_email: loginEmail })
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .eq("login_email", oldEmail)
    .select("auth_user_id");
  if (error || !updated || (updated as unknown[]).length === 0) {
    await dropFresh();
    if (error?.code === UNIQUE_VIOLATION) return { ok: false, error: "ya_existe" };
    console.error("[users] no se pudo cambiar el email de ingreso", { code: error?.code ?? "cambio_concurrente" });
    return { ok: false, error: "error" };
  }

  // Los enlaces mandados al email viejo (invitación o recuperación) ya no sirven; la invitación nueva sí.
  if (!(await voidPendingTokens(db, tenantId, userId, fresh?.id))) {
    // Se vuelve al estado anterior: email viejo y sin la invitación nueva.
    const { error: re } = await db
      .from("tenant_users")
      .update({ login_email: oldEmail })
      .eq("tenant_id", tenantId)
      .eq("auth_user_id", userId)
      .eq("login_email", loginEmail);
    if (re) console.error("[users] no se pudo restaurar el email anterior", { code: re.code });
    await dropFresh();
    return { ok: false, error: "error" };
  }

  if (!fresh) return { ok: true };
  const sent = await sendInvite(tenantId, loginEmail, fresh.link);
  return sent ? { ok: true, reinvited: true } : { ok: true, reinvited: true, inviteLink: fresh.link };
}

/** Email de ingreso real del usuario en su ONG (null si no tiene fila). Nunca el alias. */
export async function loginEmailOf(tenantId: string, userId: string): Promise<string | null> {
  const db = createPlatformClient();
  const { data } = await db
    .from("tenant_users")
    .select("login_email")
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .maybeSingle();
  const email = (data as { login_email?: string } | null)?.login_email ?? null;
  return email && !isAlias(email) ? email : null;
}

/** Borra el usuario de Auth de la ONG (cascada a tenant_users y al perfil). Con historial, la base lo impide. */
export async function deleteTenantUser(tenantId: string, userId: string): Promise<UserResult> {
  const db = createPlatformClient();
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
    return { ok: false, error: error.message?.includes("ultimo_presidente") ? "ultimo_presidente" : "tiene_historial" };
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
  return (await pendingInvites(createPlatformClient(), tenantId, userId)).has(userId);
}

export type DirectoryEntry = { loginEmail: string | null; lastSignInAt: string | null; invitePending: boolean };

/**
 * Datos de cuenta de los usuarios de la ONG: email de ingreso real (nunca el alias), último ingreso e invitación
 * pendiente. El último ingreso se pide a Auth solo para los usuarios de esta ONG (getUserById), de a
 * AUTH_CONCURRENCY pedidos a la vez.
 */
export async function tenantUserDirectory(tenantId: string): Promise<Map<string, DirectoryEntry>> {
  const db = createPlatformClient();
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
  const ids = [...out.keys()];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const { data, error } = await db.auth.admin.getUserById(id);
      if (error) console.error("[users] getUserById falló", { message: error.message });
      else out.get(id)!.lastSignInAt = data?.user?.last_sign_in_at ?? null;
    }
  };
  await Promise.all(Array.from({ length: Math.min(AUTH_CONCURRENCY, ids.length) }, worker));
  return out;
}

const BAN_FOREVER = "876000h"; // ~100 años: equivale a "bloqueado" para el inicio de sesión

async function isMemberOf(db: Db, tenantId: string, userId: string): Promise<boolean> {
  const { data } = await db.from("tenant_users").select("auth_user_id").eq("tenant_id", tenantId).eq("auth_user_id", userId).maybeSingle();
  return !!data;
}

/** Define la contraseña de un usuario de la ONG (no_encontrado si no pertenece a ella). */
export async function setTenantUserPassword(tenantId: string, userId: string, password: string): Promise<UserResult> {
  const db = createPlatformClient();
  if (!(await isMemberOf(db, tenantId, userId))) return { ok: false, error: "no_encontrado" };
  const { error } = await db.auth.admin.updateUserById(userId, { password });
  return error ? { ok: false, error: "error" } : { ok: true };
}

/**
 * Bloquea o habilita el inicio de sesión de un usuario de la ONG: ban de Auth + tenant_users.disabled_at (que mira
 * el login por ONG). `ok` es false si alguno de los dos pasos falló (el llamador avisa para reintentar).
 */
export async function setTenantUserAccess(tenantId: string, userId: string, active: boolean): Promise<UserResult> {
  const db = createPlatformClient();
  if (!(await isMemberOf(db, tenantId, userId))) return { ok: false, error: "no_encontrado" };
  const { error: banError } = await db.auth.admin.updateUserById(userId, { ban_duration: active ? "none" : BAN_FOREVER });
  const { error: duError } = await db
    .from("tenant_users")
    .update({ disabled_at: active ? null : new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId);
  if (duError) console.error("[users] no se pudo actualizar disabled_at", { code: duError.code });
  if (banError) console.error("[users] no se pudo (des)bloquear el inicio de sesión", { message: banError.message });
  return banError || duError ? { ok: false, error: "error" } : { ok: true };
}
