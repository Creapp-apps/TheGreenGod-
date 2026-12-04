import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { resolveRequestTenant } from "@/lib/tenant/resolve";

const PLATFORM_PREFIX = "/plataforma";
const PROTECTED_PREFIXES = ["/admin", PLATFORM_PREFIX];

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
 * - Bajo /plataforma no se chequea la ONG (lo maneja el panel de plataforma con `_platform`).
 *
 * El proxy de Next 16 corre en Node.js y su capa admite `server-only`, así que usa resolveRequestTenant()
 * (Fase 2: TGG fija; la Fase 3 la resuelve por Host). Solo se consulta si hay sesión fuera de /plataforma.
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

  // Redirección a /login que conserva las cookies que Supabase haya escrito (refresco o borrado de sesión).
  const toLogin = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };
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
    return PROTECTED_PREFIXES.some((p) => underPrefix(path, p)) ? toLogin() : response;
  }

  if (underPrefix(path, PLATFORM_PREFIX)) return response;

  let tenantId = tenantOf(claims.app_metadata);
  if (!tenantId) {
    // Sesión previa a la Fase 2: el JWT no trae la ONG. Un solo refresco (setAll propaga las cookies nuevas).
    const { data: refreshed, error } = await supabase.auth.refreshSession();
    tenantId = error ? null : tenantOf(refreshed?.session?.user?.app_metadata);
    if (!tenantId) return dropSession();
  }

  const tenant = await resolveRequestTenant();
  if (tenantId !== tenant.id) return dropSession();

  return response;
}
