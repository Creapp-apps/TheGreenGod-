import "server-only";
import { validatePassword } from "@/lib/auth/password-rules";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { getMailer } from "@/lib/mail/mailer";
import { resetEmail } from "@/lib/mail/templates";
import { emailBrand } from "@/lib/mail/brand";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createPlatformClient } from "@/lib/platform/db";
import { getTenantDb } from "@/lib/tenant/db";
import type { Database } from "@/types/database.types";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";
import { hostConfigFromEnv, normalizeHost } from "@/lib/tenant/host";
import type { ResolvedTenant } from "@/lib/tenant/host-cache";
import { isAlias } from "./alias";
import { normalizeEmail } from "./email";
import { checkThrottle, recordFailure } from "./throttle";
import { padSince } from "./timing";
import { hashToken, newToken, tokenExpiry } from "./tokens";

/**
 * Enlaces de un solo uso para fijar la contraseña (spec §7.3): invitación (24 h) y recuperación (1 h).
 * En password_resets se guarda solo el hash SHA-256 del token; el token viaja únicamente en el enlace.
 * Un enlace nuevo anula los anteriores sin usar del mismo usuario. Nunca se loguea el token ni el email.
 */

/** Cliente de plataforma: GoTrue Admin, tenant_users, password_resets, platform_admins y tenants. */
export type Db = SupabaseClient<Database>;
type TokenKind = "invite" | "reset";

export type ConsumeResult =
  | { ok: true }
  | { ok: false; error: "invalido" | "vencido" | "password_corta" | "password_larga" | "error" };

/** Formato de newToken(): 32 bytes en base64url. Cualquier otra cosa ni se busca. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/**
 * Base de los enlaces cuando no hay request (scripts y tests): SITE_URL sin barra final; en desarrollo,
 * http://localhost:3000. null si falta en producción. En un request se usa requestLinkBase (el host de la ONG).
 */
export function siteBaseUrl(): string | null {
  const raw = (process.env.SITE_URL ?? "").trim().replace(/\/+$/, "");
  if (raw) return raw;
  return process.env.NODE_ENV === "production" ? null : "http://localhost:3000";
}

/** Solo NODE_ENV development/test es desarrollo (mismo criterio que hostConfigFromEnv). */
const isDev = () => process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";

/**
 * Base de los enlaces de una ONG (o de la plataforma): `https://<host>`. En desarrollo, `http://<host>:<PORT>`
 * (por defecto 3000), porque `next dev` no tiene https. El host es el que resolvió el proxy, nunca un dato del cliente.
 */
export function linkBaseFor(tenant: Pick<ResolvedTenant, "host">): string {
  const host = normalizeHost(tenant.host);
  if (!host) throw new Error("linkBaseFor: host inválido");
  if (!isDev()) return `https://${host}`;
  const port = /^\d{1,5}$/.test(process.env.PORT ?? "") ? process.env.PORT : "3000";
  return `http://${host}:${port}`;
}

/** Base de los enlaces del superadmin: siempre el host de plataforma del entorno (PLATFORM_HOST). null si falta. */
export function platformLinkBase(): string | null {
  try {
    return linkBaseFor({ host: hostConfigFromEnv().platformHost });
  } catch {
    return null;
  }
}

/**
 * Base de los enlaces para un usuario de `tenantId`, dentro de un request:
 * - superadmin (`_platform`): el host de plataforma del entorno;
 * - ONG: el host del request, si es de esa misma ONG (lo firmó el proxy); si el request es de otra ONG o de la
 *   plataforma, null (no se arma un enlace que después no serviría: consumeToken exige el host de la ONG del token).
 * Sin request (scripts, tests sin headers) cae a siteBaseUrl().
 */
export async function requestLinkBase(tenantId: string): Promise<string | null> {
  if (tenantId === PLATFORM_TENANT_ID) return platformLinkBase();
  let tenant: ResolvedTenant;
  try {
    tenant = await getTenant();
  } catch (e) {
    // TenantResolutionError: hay request pero sin ONG válida → no se arma nada. Otro error: no hay request.
    if ((e as Error)?.name === "TenantResolutionError") return null;
    return siteBaseUrl();
  }
  return tenant.id === tenantId ? linkBaseFor(tenant) : null;
}

/** Ruta del enlace: el superadmin lo abre en /plataforma/invitacion (host de plataforma); una ONG, en /invitacion. */
export const invitePath = (tenantId: string) => (tenantId === PLATFORM_TENANT_ID ? "/plataforma/invitacion" : "/invitacion");

/** Nombre de la ONG para los mails: el nombre visible de su marca (o, sin marca propia, el de la ONG). Nunca lanza. */
export async function orgDisplayName(tenantId: string): Promise<string> {
  return (await getBrandingForDocument(tenantId)).displayName || "tu ONG";
}

/** Guarda un enlace nuevo (solo el hash). Devuelve su id y el enlace; null si falla. */
export async function createToken(
  db: Db,
  tenantId: string,
  userId: string,
  kind: TokenKind,
  base: string,
): Promise<{ id: string; link: string } | null> {
  const { token, hash } = newToken();
  const { data, error } = await db
    .from("password_resets")
    .insert({
      tenant_id: tenantId,
      auth_user_id: userId,
      kind,
      token_hash: hash,
      expires_at: tokenExpiry(kind).toISOString(),
    })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[reset] no se pudo guardar el enlace", { kind, code: error?.code });
    return null;
  }
  return { id: (data as { id: string }).id, link: `${base}${invitePath(tenantId)}/${token}` };
}

/** Anula (used_at = ahora) los enlaces sin usar del usuario, salvo `exceptId`. Devuelve false si falló. */
export async function voidPendingTokens(db: Db, tenantId: string, userId: string, exceptId?: string): Promise<boolean> {
  let q = db
    .from("password_resets")
    .update({ used_at: new Date().toISOString() })
    .eq("tenant_id", tenantId)
    .eq("auth_user_id", userId)
    .is("used_at", null);
  if (exceptId) q = q.neq("id", exceptId);
  const { error } = await q;
  if (error) console.error("[reset] no se pudieron anular los enlaces anteriores", { code: error.code });
  return !error;
}

/**
 * ¿El usuario puede usar un enlace? Tiene que pertenecer a la ONG (tenant_users, sin disabled_at), tener el
 * perfil activo en esa ONG, no estar baneado en Auth y tener esa ONG en app_metadata.
 */
async function isActiveMember(db: Db, tenantId: string, userId: string): Promise<boolean> {
  // El superadmin (tenant `_platform`) no tiene perfil (0037): en su lugar se exige su fila en platform_admins.
  const platform = tenantId === PLATFORM_TENANT_ID;
  const [tu, profile, auth] = await Promise.all([
    db.from("tenant_users").select("disabled_at").eq("tenant_id", tenantId).eq("auth_user_id", userId).maybeSingle(),
    platform
      ? db.from("platform_admins").select("role").eq("auth_user_id", userId).maybeSingle()
      : getTenantDb(tenantId).from("profiles").select("active").eq("id", userId).eq("tenant_id", tenantId).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  if (tu.error || !tu.data || (tu.data as { disabled_at: string | null }).disabled_at) return false;
  if (profile.error || !profile.data) return false;
  if (!platform && (profile.data as { active?: boolean }).active !== true) return false;
  const user = auth.data?.user;
  if (auth.error || !user || user.app_metadata?.tenant_id !== tenantId) return false;
  const bannedUntil = (user as { banned_until?: string | null }).banned_until;
  return !(bannedUntil && new Date(bannedUntil).getTime() > Date.now());
}

/**
 * Pedido de recuperación. Siempre resuelve `undefined` y tarda al menos MIN_FAIL_MS + jitter, exista o no el
 * email: la respuesta no permite saber si hay cuenta. `tenantId` lo resuelve el servidor, nunca el formulario.
 * `base` es la base del enlace que arma quien llama con requestLinkBase/platformLinkBase ANTES de after() (ahí ya no
 * hay request): el host de la ONG, o el de plataforma para `_platform`. Nunca viene del cliente.
 * Solo busca la cuenta dentro de `tenantId`: /recuperar en el host de una ONG nunca encuentra a un superadmin.
 * Throttle: cada pedido suma un fallo en (ONG, email, IP), así que ~5 pedidos/15 min; bloqueado, no manda nada.
 */
export async function requestReset(tenantId: string, rawEmail: string, ip: string, base: string | null): Promise<void> {
  const t0 = Date.now();
  try {
    await issueReset(tenantId, rawEmail, ip, base);
  } catch {
    console.error("[reset] requestReset lanzó");
  } finally {
    await padSince(t0);
  }
}

async function issueReset(tenantId: string, rawEmail: string, ip: string, base: string | null): Promise<void> {
  const email = normalizeEmail(rawEmail);
  // throttle normaliza por su cuenta (y usa un centinela si el formato es inválido)
  const throttleEmail = email ?? rawEmail;
  const gate = await checkThrottle(tenantId, throttleEmail, ip);
  if (!gate.allowed) return;
  await recordFailure(tenantId, throttleEmail, ip);
  if (!email || isAlias(email)) return;

  const db = createPlatformClient();
  const { data: tu } = await db
    .from("tenant_users")
    .select("auth_user_id, login_email")
    .eq("tenant_id", tenantId)
    .eq("login_email", email)
    .maybeSingle();
  if (!tu) return;
  const { auth_user_id: userId, login_email: loginEmail } = tu as { auth_user_id: string; login_email: string };
  if (isAlias(loginEmail) || !(await isActiveMember(db, tenantId, userId))) return;

  if (!base) {
    console.error("[reset] sin base para el enlace (host de la ONG o PLATFORM_HOST)");
    return;
  }
  // Primero el enlace nuevo, después se anulan los demás; si eso falla, se borra el nuevo y no se manda nada.
  const fresh = await createToken(db, tenantId, userId, "reset", base);
  if (!fresh) return;
  if (!(await voidPendingTokens(db, tenantId, userId, fresh.id))) {
    await db.from("password_resets").delete().eq("id", fresh.id).eq("tenant_id", tenantId);
    return;
  }

  const orgName = await orgDisplayName(tenantId);
  try {
    const mail = resetEmail({ orgName, link: fresh.link, expiresHours: 1, brand: await emailBrand(tenantId) });
    const { ok } = await getMailer().send({ to: loginEmail, fromName: orgName, ...mail });
    if (!ok) console.error("[reset] no salió el mail de recuperación");
  } catch (e) {
    console.error("[reset] falló el envío del mail de recuperación", { message: (e as Error).message });
  }
}

export type TokenStatus = "ok" | "used" | "expired" | "invalid";

/**
 * Estado de un enlace SIN gastarlo, para que la página no ofrezca el formulario con un enlace que ya no sirve.
 * Un enlace de otra ONG o inexistente es "invalid" (no revela nada de otra ONG). Solo lo ve quien tiene el token.
 */
export async function peekToken(token: string): Promise<TokenStatus> {
  if (!TOKEN_RE.test(token)) return "invalid";
  try {
    const requestTenantId = (await getTenant()).id;
    const { data } = await createPlatformClient()
      .from("password_resets")
      .select("tenant_id, expires_at, used_at")
      .eq("token_hash", hashToken(token))
      .maybeSingle();
    const r = data as { tenant_id: string; expires_at: string; used_at: string | null } | null;
    if (!r || r.tenant_id !== requestTenantId) return "invalid";
    if (r.used_at) return "used";
    if (new Date(r.expires_at).getTime() <= Date.now()) return "expired";
    return "ok";
  } catch {
    return "ok"; // ante un fallo de lectura se muestra el formulario: el POST valida igual
  }
}

/**
 * Usa un enlace (invitación o recuperación) para fijar la contraseña. El token queda gastado con un único
 * update condicional (used_at null y sin vencer): de dos consumos simultáneos, solo uno gana. Una vez gastado no
 * se libera nunca: si Auth no guarda la contraseña, devuelve `error` y hay que pedir un enlace nuevo. Cambiar la contraseña con la API admin de GoTrue cierra
 * todas las sesiones del usuario (borra sus sesiones y refresh tokens; lo verifica identity.db.test.ts).
 * Solo cambia la contraseña: los factores TOTP del usuario (superadmin) quedan como estaban, así que la sesión nueva
 * sigue necesitando el código (aal2) para entrar al panel.
 * El token tiene que ser de la ONG del pedido (getTenant()): uno de otra ONG responde `invalido` sin gastarse.
 */
export async function consumeToken(token: string, newPassword: string): Promise<ConsumeResult> {
  const pw = validatePassword(newPassword);
  if (pw) return { ok: false, error: pw === "corta" ? "password_corta" : "password_larga" };
  if (!TOKEN_RE.test(token)) return { ok: false, error: "invalido" };

  // El enlace solo sirve en el host de su ONG (o en el de plataforma, si es de un superadmin). Sin ONG del pedido,
  // no sirve en ningún lado.
  let requestTenantId: string;
  try {
    requestTenantId = (await getTenant()).id;
  } catch {
    return { ok: false, error: "invalido" };
  }

  const db = createPlatformClient();
  const hash = hashToken(token);
  const { data: row, error } = await db
    .from("password_resets")
    .select("id, tenant_id, auth_user_id, expires_at, used_at")
    .eq("token_hash", hash)
    .maybeSingle();
  if (error) {
    console.error("[reset] no se pudo leer el enlace", { code: error.code });
    return { ok: false, error: "error" };
  }
  const r = row as { id: string; tenant_id: string; auth_user_id: string; expires_at: string; used_at: string | null } | null;
  if (!r || r.used_at) return { ok: false, error: "invalido" };
  // Enlace de otra ONG (o de la plataforma en el host de una ONG, o al revés): no sirve y NO se gasta.
  if (r.tenant_id !== requestTenantId) return { ok: false, error: "invalido" };
  if (new Date(r.expires_at).getTime() <= Date.now()) return { ok: false, error: "vencido" };
  // El token está atado a (ONG, usuario): el usuario tiene que ser miembro activo de ESA ONG.
  if (!(await isActiveMember(db, r.tenant_id, r.auth_user_id))) return { ok: false, error: "invalido" };

  const usedAt = new Date().toISOString();
  const { data: won, error: ue } = await db
    .from("password_resets")
    .update({ used_at: usedAt })
    .eq("id", r.id)
    .eq("tenant_id", r.tenant_id)
    .is("used_at", null)
    .gt("expires_at", usedAt)
    .select("id");
  if (ue) {
    console.error("[reset] no se pudo marcar el enlace", { code: ue.code });
    return { ok: false, error: "error" };
  }
  if (!won || (won as unknown[]).length === 0) return { ok: false, error: "invalido" };

  // Desde acá el token está gastado y NO se libera nunca, ni siquiera si algo falla: liberarlo podría revivir
  // un enlace que otro pedido anuló mientras tanto, o dejar reusable un token con el que Auth sí guardó la
  // contraseña (respuesta con timeout o 5xx). Si falla, la persona pide un enlace nuevo.
  // Se vuelve a verificar al usuario: lo pudieron deshabilitar entre la primera verificación y el update.
  if (!(await isActiveMember(db, r.tenant_id, r.auth_user_id))) return { ok: false, error: "invalido" };

  const { error: pe } = await db.auth.admin.updateUserById(r.auth_user_id, { password: newPassword });
  if (pe) {
    console.error("[reset] Auth no guardó la contraseña", { message: pe.message });
    return { ok: false, error: "error" };
  }

  // Los demás enlaces pendientes del usuario (otra invitación o recuperación) dejan de servir.
  await voidPendingTokens(db, r.tenant_id, r.auth_user_id);
  return { ok: true };
}
