import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveRequestTenant } from "@/lib/tenant/resolve";

const PLATFORM_PREFIX = "/plataforma";
const PLATFORM_LOGIN = "/plataforma/login";

/**
 * Caché en memoria de la ONG que resuelve el proxy (solo este camino; el resto sigue llamando a
 * resolveRequestTenant() sin caché). Evita una consulta a `tenants` por request del panel.
 * Costo: una suspensión de la ONG se aplica en el proxy con hasta PROXY_TENANT_TTL_MS de retraso
 * (la RLS la aplica al instante: current_tenant_id() devuelve null si la ONG no está activa).
 * Solo se guardan éxitos; un error no se cachea. La Fase 3 lo reemplaza por la resolución por Host.
 */
export const PROXY_TENANT_TTL_MS = 30_000;
let proxyTenant: { id: string; expiresAt: number } | null = null;

/** Solo para tests. */
export function resetProxyTenantCache() {
  proxyTenant = null;
}

async function proxyTenantId(): Promise<string> {
  const now = Date.now();
  if (proxyTenant && proxyTenant.expiresAt > now) return proxyTenant.id;
  // resolveRequestTenant lanza si la ONG no existe o no está `active`: lo que se guarda es siempre una ONG activa
  const { id } = await resolveRequestTenant();
  proxyTenant = { id, expiresAt: now + PROXY_TENANT_TTL_MS };
  return id;
}

const underPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

const tenantOf = (appMetadata: unknown): string | null => {
  const t = (appMetadata as { tenant_id?: unknown } | null | undefined)?.tenant_id;
  return typeof t === "string" && t.length > 0 ? t : null;
};

/**
 * Refresca la sesión de Supabase y protege /admin/* (spec §8.5 f).
 * - Sin sesión en una ruta protegida: a /login.
 * - Con sesión pero sin `app_metadata.tenant_id` (JWT emitido antes de la Fase 2): refresca la sesión UNA vez;
 *   si sigue sin ONG, cierra la sesión local y manda a /login.
 * - Con la ONG de otra organización (≠ la ONG de la request): cierra la sesión local y manda a /login.
 * - Bajo /plataforma no se chequea la ONG (lo hace requirePlatformAdmin con `_platform`, más platform_admins y MFA).
 *   Sin sesión: a /plataforma/login (que no está protegido). Una sesión de `_platform` que entra a /admin se
 *   cierra, como cualquier sesión de otra ONG.
 *
 * El proxy de Next 16 corre en Node.js y su capa admite `server-only`, así que usa resolveRequestTenant()
 * (Fase 2: TGG fija; la Fase 3 la resuelve por Host), con caché de PROXY_TENANT_TTL_MS. Solo se consulta si hay
 * sesión fuera de /plataforma. Si no se puede resolver la ONG: 307 a /acceso-denegado sin cerrar sesión.
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const path = request.nextUrl.pathname;

  // Redirección que conserva las cookies que Supabase haya escrito (refresco o borrado de sesión).
  const redirectTo = (pathname: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };
  const toLogin = () => redirectTo("/login");
  const dropSession = async () => {
    await supabase.auth.signOut({ scope: "local" });
    return toLogin();
  };

  // getClaims valida el JWT localmente (JWKS en caché) y solo va a la red si hay que
  // refrescar el token o el proyecto usa claves simétricas: evita una ida y vuelta
  // a Supabase Auth en cada request del panel.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ?? null;

  if (!claims) {
    // Bajo /plataforma, el login es el de plataforma, y ese login no está protegido (sin loop).
    if (underPrefix(path, PLATFORM_PREFIX)) return path === PLATFORM_LOGIN ? response : redirectTo(PLATFORM_LOGIN);
    return underPrefix(path, "/admin") ? toLogin() : response;
  }

  if (underPrefix(path, PLATFORM_PREFIX)) return response;

  let tenantId = tenantOf(claims.app_metadata);
  if (!tenantId) {
    // Sesión previa a la Fase 2: el JWT no trae la ONG. Un solo refresco (setAll propaga las cookies nuevas).
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    tenantId = error ? null : tenantOf(refreshed?.session?.user?.app_metadata);
    if (!tenantId) return dropSession();
  }

  let requestTenantId: string;
  try {
    requestTenantId = await proxyTenantId();
  } catch {
    // ONG suspendida, inexistente o base caída: no se deja pasar, pero tampoco se cierra la sesión (no es culpa
    // del usuario) ni se devuelve 500. /acceso-denegado no está en el matcher: sin loop. Log fijo, sin PII.
    console.error("[proxy] no se pudo resolver la ONG de la request");
    return redirectTo("/acceso-denegado");
  }
  if (tenantId !== requestTenantId) return dropSession();

  return response;
}
