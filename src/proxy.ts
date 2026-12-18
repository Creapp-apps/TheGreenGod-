import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";
import { PLATFORM_TENANT_ID, PLATFORM_TENANT_NAME, PLATFORM_TENANT_SLUG } from "@/lib/tenant/constants";
import { hostConfigFromEnv, type HostConfig } from "@/lib/tenant/host";
import type { ResolvedTenant } from "@/lib/tenant/host-cache";
import { decideGate, PORTAL_COOKIE } from "@/lib/portal/gate";
import { getGateSnapshot } from "@/lib/portal/store";
import { resolveHost } from "@/lib/tenant/lookup";
import { stripTenantHeaders, tenantHeaderSecret, writeTenantHeaders } from "@/lib/tenant/signed-header";

// Next.js 16: middleware.ts ahora es proxy.ts (export `proxy`), y corre en Node.js.
// Guías: node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md (matcher negativo,
// orden de ejecución, nota de Server Functions, headers de request con NextResponse.next({ request: { headers } }))
// y node_modules/next/dist/docs/01-app/03-api-reference/04-functions/next-response.md (rewrite, redirect, next).

const PLATFORM_PREFIX = "/plataforma";
// Rutas técnicas: no se resuelven por Host (el cron llega por el dominio de Vercel y Meta por uno fijo).
// Cada handler resuelve su ONG por su cuenta.
const TECHNICAL_PREFIXES = ["/api/cron", "/api/webhooks"];
// Panel y cuenta: nunca se guardan en una caché compartida.
const PRIVATE_PREFIXES = ["/admin", "/plataforma", "/login", "/recuperar", "/invitacion", "/acceso-denegado", "/paciente"];

const underPrefix = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);
const underAny = (path: string, prefixes: string[]) => prefixes.some((p) => underPrefix(path, p));
// Recursos internos de Next (HMR en desarrollo, chunks fuera de _next/static): pasan sin chequeo de rutas ni sesión.
const isFrameworkPath = (path: string) => path.startsWith("/_next/") || path.startsWith("/__nextjs");

/** Headers del request sin ningún `x-tenant-*` del cliente. */
function cleanHeaders(request: NextRequest): Headers {
  const h = new Headers(request.headers);
  stripTenantHeaders(h);
  return h;
}

/**
 * 404 uniforme: host desconocido, ONG en alta, dominio sin verificar o ruta de otro tipo de host.
 * Siempre la misma respuesta, para no revelar si una ONG existe. GET/HEAD muestran la página 404 de Next;
 * el resto (p. ej. un Server Action) recibe un 404 directo: reescrito, Next intentaría ejecutar la acción
 * y respondería 400 (verificado con `next start`).
 */
function notFound(request: NextRequest): NextResponse {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const res = NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404, request: { headers: cleanHeaders(request) } });
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}

/** 503 genérico: falla cerrado, sin detalles en el cuerpo. */
function unavailable(): NextResponse {
  return new NextResponse("Servicio no disponible", {
    status: 503,
    headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8" },
  });
}

// Bajo /acceso-denegado: ese primer segmento ya es slug reservado (migración 0038); uno nuevo exigiría tocar la lista SQL
const INACTIVE_PATH = "/acceso-denegado/servicio-no-disponible";

/**
 * ONG suspendida o cancelada: TODA ruta (pública, /admin, /api) sirve la misma página genérica con 503 y sin caché.
 * No se resuelve sesión ni se entrega ningún dato: el render solo recibe la ONG firmada para mostrar su nombre y marca.
 * Los Server Actions y /api reciben un 503 de texto directo: reescritos, Next intentaría ejecutar la acción.
 */
function inactive(request: NextRequest, tenant: ResolvedTenant, secret: string): NextResponse {
  const path = request.nextUrl.pathname;
  if ((request.method !== "GET" && request.method !== "HEAD") || underPrefix(path, "/api")) return unavailable();
  const headers = cleanHeaders(request);
  writeTenantHeaders(headers, tenant, secret);
  const res = NextResponse.rewrite(new URL(INACTIVE_PATH, request.url), { status: 503, request: { headers } });
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.append("Vary", "Host");
  return res;
}

/** Panel y cuenta (y todo el host de plataforma): privado. El resto de una ONG: `Vary: Host` sin pisar el que haya. */
function withCacheHeaders(res: NextResponse, path: string, platform: boolean): NextResponse {
  if (platform || underAny(path, PRIVATE_PREFIXES)) {
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }
  const vary = res.headers.get("Vary");
  if (!vary || !/(^|,)\s*host\s*(,|$)/i.test(vary)) res.headers.append("Vary", "Host");
  return res;
}

/**
 * Resuelve la ONG por el `Host` y la pasa firmada al resto del request. Orden:
 * 1. borra siempre los `x-tenant-*` del cliente;
 * 2. /api/cron/* y /api/webhooks/* siguen sin resolver Host;
 * 3. resolveHost: not_found → 404; inactive (suspendida o cancelada) → 503 con la página de servicio no disponible; redirect (slug viejo) → 308 conservando path y query; error de base → 503;
 * 4. host de plataforma: solo /plataforma/* (y `/` → /plataforma); host de ONG: /plataforma/* → 404;
 * 5. firma los headers; 6. updateSession con la ONG resuelta; 7. cabeceras de caché.
 * Los Server Actions son POST a la ruta donde viven: pasan por acá y quedan firmados (igual se verifica en cada uno).
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const path = request.nextUrl.pathname;

  if (underAny(path, TECHNICAL_PREFIXES)) {
    return NextResponse.next({ request: { headers: cleanHeaders(request) } });
  }

  let cfg: HostConfig;
  let secret: string;
  try {
    cfg = hostConfigFromEnv();
    secret = tenantHeaderSecret();
  } catch {
    // Log fijo, sin el mensaje (que nombra variables) ni datos del request.
    console.error("[proxy] falta configuración de ruteo");
    return unavailable();
  }

  let resolution: Awaited<ReturnType<typeof resolveHost>>;
  try {
    resolution = await resolveHost(request.headers.get("host"), cfg);
  } catch {
    // Base caída: no se cae a otra ONG ni se filtra el error.
    console.error("[proxy] no se pudo resolver el Host");
    return unavailable();
  }

  if (resolution.kind === "not_found") return notFound(request);
  if (resolution.kind === "inactive") {
    // Recursos internos de Next (estáticos, HMR): pasan sin datos de la ONG; todo lo demás, la página genérica.
    if (isFrameworkPath(path)) return NextResponse.next({ request: { headers: cleanHeaders(request) } });
    return inactive(request, resolution.tenant, secret);
  }
  if (resolution.kind === "redirect") {
    const target = `${resolution.location}${path}${request.nextUrl.search}`;
    // 308 es cacheable por defecto: sin esto un navegador o CDN fijaría la redirección aunque el slug cambie otra vez.
    const res = withCacheHeaders(NextResponse.redirect(target, 308), path, false);
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  }

  const platform = resolution.kind === "platform";
  let rewriteTo: string | null = null;
  if (!isFrameworkPath(path)) {
    if (platform) {
      if (path === "/") rewriteTo = PLATFORM_PREFIX;
      else if (!underPrefix(path, PLATFORM_PREFIX)) return notFound(request);
    } else if (underPrefix(path, PLATFORM_PREFIX)) {
      return notFound(request);
    }
  }

  const tenant: ResolvedTenant =
    resolution.kind === "platform"
      ? { id: PLATFORM_TENANT_ID, slug: PLATFORM_TENANT_SLUG, name: PLATFORM_TENANT_NAME, host: resolution.host }
      : resolution.tenant;

  const sign = (h: Headers) => {
    writeTenantHeaders(h, tenant, secret); // borra antes todo x-tenant-*
    return h;
  };

  if (isFrameworkPath(path)) return NextResponse.next({ request: { headers: sign(cleanHeaders(request)) } });

  // Compuerta del portal de ingreso (solo ONG): con el portal activo, el sitio público exige un ingreso gastado.
  // Falla abierto: si la base no responde, no se corta el sitio (el cupo igual lo cuida claim_access).
  let gateActive = false;
  if (!platform) {
    try {
      const snap = await getGateSnapshot(tenant.id);
      gateActive = snap.mode !== "off";
      const decision = decideGate(path, snap, request.cookies.get(PORTAL_COOKIE)?.value, request.nextUrl.searchParams.get("vista") === "1");
      if (decision.kind === "redirect") {
        const res = NextResponse.redirect(new URL(decision.to, request.url));
        res.headers.set("Cache-Control", "private, no-store");
        res.headers.append("Vary", "Host");
        return res;
      }
    } catch {
      console.error("[proxy] no se pudo leer la compuerta del portal");
    }
  }

  const session = await updateSession(request, { tenantId: tenant.id, platform });
  const effectivePath = rewriteTo ?? path;
  // Redirección de sesión (a /login, /plataforma/login): se devuelve tal cual, con sus cookies y sin firmar.
  if (session.headers.has("location")) return withCacheHeaders(session, effectivePath, platform);

  // Headers firmados sobre el request ya actualizado por updateSession (cookies refrescadas incluidas).
  const headers = sign(new Headers(request.headers));
  const res = rewriteTo
    ? NextResponse.rewrite(new URL(rewriteTo, request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  // Lo que haya escrito updateSession en la respuesta: cookies y headers propios (no los internos de Next).
  session.cookies.getAll().forEach((c) => res.cookies.set(c));
  session.headers.forEach((value, key) => {
    if (key === "set-cookie" || key.startsWith("x-middleware-")) return;
    res.headers.set(key, value);
  });
  const out = withCacheHeaders(res, effectivePath, platform);
  // Con el portal activo la respuesta depende de la cookie de ingreso: nunca en una caché compartida.
  if (gateActive) out.headers.set("Cache-Control", "private, no-store");
  return out;
}

export const config = {
  // Matcher negativo de proxy.md, pero SOLO con lo que de verdad es estático (public/: favicon, /landing/*, /miong/*, /reprocann/*)
  // y los estáticos de Next. No se excluye "todo lo que tenga extensión": una ruta dinámica como /guias/[slug] o
  // /asociarme/firmar/[token] también matchea `/guias/x.png` y, sin pasar por el proxy, renderizaría sin Host ni firma.
  // Los Server Actions de cualquier ruta pasan.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico$|sw\\.js$|offline\\.html$|landing/|miong/|tarjetas/|reprocann/).*)"],
};
