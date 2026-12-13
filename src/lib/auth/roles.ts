import { cache } from "react";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { isAlias } from "@/lib/identity/alias";
import { PLATFORM_TENANT_ID } from "@/lib/tenant/constants";
import { getTenant } from "@/lib/tenant/current";
import { jwtTenantId, sameTenant } from "@/lib/tenant/match";
import { can, canAny, normalizeRole, type Permission, type Role } from "./permissions";

export type { Role, Permission } from "./permissions";

export type Profile = {
  id: string;
  role: Role;
  full_name: string | null;
  /** Ficha de Médicos vinculada (solo rol médico). */
  doctor_id: string | null;
  active: boolean;
  /** ONG de la sesión, de `claims.app_metadata.tenant_id` (la escribe solo service_role). */
  tenantId: string;
};

export type SessionUser = {
  id: string;
  email: string | null;
  /** ONG de la sesión: siempre igual a la del pedido (getTenant). */
  tenantId: string;
  /** Id de la sesión de Auth (claim `session_id` del JWT): ata las conexiones MCP a esta sesión web. */
  sessionId?: string | null;
};

const DENIED = "/acceso-denegado";

/** Resultado de revisar la sesión contra la ONG del pedido. */
type SessionCheck =
  | { kind: "ok"; user: SessionUser }
  /** No hay sesión. */
  | { kind: "none" }
  /** No se sabe la ONG del pedido (getTenant lanzó). La sesión no se toca. */
  | { kind: "no_tenant" }
  /** La ONG del JWT falta, no es un uuid o es otra. La sesión local ya se cerró. */
  | { kind: "mismatch" };

/**
 * Puerta de la Fase 3: la ONG del JWT tiene que ser la del pedido. Única lógica, la usan requireUser
 * (redirige) y getVerifiedSession (devuelve null). El proxy ya compara, pero hay rutas que no pasan por él
 * (archivos con extensión excluidos del matcher, cron, webhooks), y la guía de Next pide verificar dentro de
 * cada Server Function y route handler (node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md).
 * - Si getTenant lanza (no hay header firmado): "no_tenant". No se cierra la sesión: puede ser válida,
 *   lo que falta es saber de qué ONG es el pedido. Nunca se cae a otra ONG.
 * - Si la ONG del JWT falta, no es un uuid o es otra (incluye `_platform` en un host de ONG y una ONG en el
 *   host de plataforma): `signOut({ scope: "local" })` y "mismatch".
 *   Ojo: desde un Server Component el signOut no puede borrar cookies (Next no deja escribirlas al renderizar,
 *   node_modules/next/dist/docs/01-app/03-api-reference/04-functions/cookies.md; el setAll de server.ts lo ignora).
 *   El proxy limpia la sesión en el próximo request. En route handlers y Server Actions sí se borra en el momento.
 * Compara con el mismo criterio que el proxy (tenant/match.ts).
 * Usa getClaims (valida el JWT localmente con claves asimétricas) en vez de getUser, que va a la red cada vez.
 * cache(): se resuelve una sola vez por request (y el signOut corre una sola vez).
 */
const checkSession = cache(async (): Promise<SessionCheck> => {
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return { kind: "none" };

  let requestTenantId: string;
  try {
    requestTenantId = (await getTenant()).id;
  } catch {
    // TenantResolutionError (o falta configuración): se deniega sin dar detalles.
    return { kind: "no_tenant" };
  }

  const tenantId = jwtTenantId(claims.app_metadata);
  if (!tenantId || !sameTenant(tenantId, requestTenantId)) {
    await supabase.auth.signOut({ scope: "local" });
    return { kind: "mismatch" };
  }

  return {
    kind: "ok",
    user: {
      id: claims.sub,
      // El email del JWT es el alias de Auth (ver identity/alias.ts): nunca se expone.
      email: typeof claims.email === "string" && !isAlias(claims.email) ? claims.email : null,
      tenantId,
      sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    },
  };
});

/**
 * Usuario de la ONG del pedido, o redirige: sin sesión o con la ONG equivocada a /login (en este último caso
 * después de cerrar la sesión local); sin ONG del pedido a /acceso-denegado. Ver checkSession.
 * `redirect` va fuera de todo try/catch (node_modules/next/dist/docs/01-app/03-api-reference/04-functions/redirect.md).
 */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const check = await checkSession();
  if (check.kind === "no_tenant") redirect(DENIED);
  if (check.kind !== "ok") redirect("/login");
  return check.user;
});

/**
 * Como requireUser pero sin redirigir: para route handlers donde un 307 no sirve (por ejemplo, el sondeo de badges).
 * Devuelve null si no hay sesión, si no se sabe la ONG del pedido o si la ONG del JWT es otra
 * (en este caso la sesión local ya quedó cerrada). Quien la llama responde 401.
 */
export async function getVerifiedSession(): Promise<SessionUser | null> {
  const check = await checkSession();
  return check.kind === "ok" ? check.user : null;
}

type RawProfile = { id: string; role: string; full_name: string | null; doctor_id?: string | null; active?: boolean | null };

// tenantId ya viene verificado por checkSession (JWT = ONG del pedido). El tenant técnico `_platform`
// no es una ONG: ahí no hay perfil de ONG y no se consulta profiles.
const getProfile = cache(async (userId: string, tenantId: string): Promise<Profile | null> => {
  if (tenantId === PLATFORM_TENANT_ID) return null;
  const supabase = await createServerClient();
  let raw: RawProfile | null = null;
  const full = await supabase
    .from("profiles")
    .select("id, role, full_name, doctor_id, active")
    .eq("id", userId)
    .maybeSingle();
  if (!full.error) raw = full.data as RawProfile | null;
  else if ((full.error as { code?: string }).code === "42703") {
    // Antes de aplicar la migración 0024 no existen doctor_id/active: se lee lo básico.
    const base = await supabase.from("profiles").select("id, role, full_name").eq("id", userId).maybeSingle();
    raw = base.data as RawProfile | null;
  }
  // Cualquier otro error (red, permisos): sin perfil, no se asume nada.
  const role = normalizeRole(raw?.role);
  if (!raw || !role) return null;
  let doctorId = raw.doctor_id ?? null;
  // Un médico siempre tiene su ficha: si todavía no la tiene, se crea y se vincula acá (no hay paso manual).
  if (role === "medico" && !doctorId && raw.active !== false) {
    try {
      const [{ getTenantDb }, { ensureMyDoctor }] = await Promise.all([import("@/lib/tenant/db"), import("@/lib/clinica/ensure-doctor")]);
      doctorId = await ensureMyDoctor({ id: raw.id, role, full_name: raw.full_name, doctor_id: null, tenantId }, getTenantDb(tenantId));
    } catch {
      console.error("[roles] no se pudo crear la ficha del médico");
    }
  }
  return { id: raw.id, role, full_name: raw.full_name, doctor_id: doctorId, active: raw.active ?? true, tenantId };
});

/** ¿El perfil (activo) tiene el permiso? Para decidir qué mostrar en la UI. */
export function canProfile(profile: Profile | null | undefined, p: Permission): boolean {
  return !!profile && profile.active && can(profile.role, p);
}

/** Perfil del usuario logueado (o null). Una sola consulta por request. */
export async function getSessionProfile(): Promise<Profile | null> {
  const user = await requireUser();
  return getProfile(user.id, user.tenantId);
}

/** Perfil verificado sin redirigir (null si no hay sesión válida para esta ONG). Para route handlers: responder 401. */
export async function getVerifiedProfile(): Promise<Profile | null> {
  const user = await getVerifiedSession();
  return user ? getProfile(user.id, user.tenantId) : null;
}

/** Id de la sesión web verificada (null si no hay sesión válida para esta ONG). */
export async function getSessionId(): Promise<string | null> {
  return (await getVerifiedSession())?.sessionId ?? null;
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
