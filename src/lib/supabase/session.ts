import { isAuthorizePath } from "@/lib/mcp/oauth-next";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { raiseTenantAlert } from "@/lib/platform/alerts";
import { jwtTenantId, sameTenant } from "@/lib/tenant/match";
import { SESSION_COOKIE_OPTIONS } from "./cookie-options";

const PLATFORM_PREFIX = "/plataforma";
const PLATFORM_LOGIN = "/plataforma/login";
// Pantallas del host de plataforma que se usan sin sesión: login, recuperar contraseña y enlace de invitación.
const PLATFORM_PUBLIC = [PLATFORM_LOGIN, "/plataforma/recuperar", "/plataforma/invitacion"];

/** ONG que el proxy ya resolvió por Host (en el host de plataforma, el tenant técnico `_platform`). */
export type SessionContext = { tenantId: string; platform: boolean };

const underPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/**
 * Refresca la sesión de Supabase y protege el panel (spec §8.5 f). Lo llama el proxy con la ONG del Host
 * ya resuelta (Fase 3): acá no se consulta la base.
 * - Sin sesión: /admin/* va a /login; /plataforma/* (salvo /plataforma/login, /plataforma/recuperar y
 *   /plataforma/invitacion/*) va a /plataforma/login.
 *   El resto (sitio público, /login, /recuperar, /invitacion, /acceso-denegado) pasa.
 * - Con sesión pero sin `app_metadata.tenant_id` (JWT emitido antes de la Fase 2): refresca la sesión UNA vez;
 *   si sigue sin ONG, cierra la sesión local.
 * - Con la ONG de otra organización (≠ ctx.tenantId): cierra la sesión local. También en el host de plataforma,
 *   donde ctx.tenantId es `_platform`: una sesión de ONG ahí se cierra, y una de `_platform` en un host de ONG también.
 * Al cerrar la sesión manda a /login (o a /plataforma/login en el host de plataforma).
 * El permiso real del panel de plataforma (platform_admins y MFA) lo sigue exigiendo requirePlatformAdmin.
 */
export async function updateSession(request: NextRequest, ctx: SessionContext): Promise<NextResponse> {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // Cookies por host, sin dominio (ver cookie-options.ts).
      cookieOptions: SESSION_COOKIE_OPTIONS,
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
  const loginPath = ctx.platform ? PLATFORM_LOGIN : "/login";

  // Redirección que conserva las cookies que Supabase haya escrito (refresco o borrado de sesión).
  const redirectTo = (pathname: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };
  const dropSession = async () => {
    await supabase.auth.signOut({ scope: "local" });
    return redirectTo(loginPath);
  };

  // getClaims valida el JWT localmente (JWKS en caché) y solo va a la red si hay que
  // refrescar el token o el proyecto usa claves simétricas: evita una ida y vuelta
  // a Supabase Auth en cada request.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ?? null;

  if (!claims) {
    // En el host de plataforma todo es panel (incluido `/`, que el proxy reescribe a /plataforma).
    // El login de plataforma no está protegido (sin loop).
    if (ctx.platform || underPrefix(path, PLATFORM_PREFIX)) {
      return PLATFORM_PUBLIC.some((p) => underPrefix(path, p)) ? response : redirectTo(PLATFORM_LOGIN);
    }
    if (underPrefix(path, "/admin")) {
      const res = redirectTo("/login");
      // El pedido de autorización de un asistente no se pierde: vuelve acá después de iniciar sesión.
      if (isAuthorizePath(path)) res.headers.set("location", new URL(`/login?next=${encodeURIComponent(path + request.nextUrl.search)}`, request.url).toString());
      return res;
    }
    return response;
  }

  // Mismo criterio que auth/roles.ts (tenant/match.ts): uuid en minúsculas; si no es uuid, cuenta como sin ONG.
  let tenantId = jwtTenantId(claims.app_metadata);
  if (!tenantId) {
    // Sesión previa a la Fase 2: el JWT no trae la ONG. Un solo refresco (setAll propaga las cookies nuevas).
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    tenantId = error ? null : jwtTenantId(refreshed?.session?.user?.app_metadata);
    if (!tenantId) return dropSession();
  }

  if (!sameTenant(tenantId, ctx.tenantId)) {
    // Sesión de otra ONG en este Host: se corta (como siempre) y queda una alerta del día; si falla, igual se corta.
    if (!ctx.platform) await raiseTenantAlert({ kind: "cross_tenant_session", severity: "warning", tenantId: ctx.tenantId }).catch(() => {});
    return dropSession();
  }

  return response;
}
