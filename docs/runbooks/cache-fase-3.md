# Cachés y cabeceras (MiONG Fase 3, spec §6.5)

Regla: nada que dependa de una ONG se guarda en una caché compartida sin el id de la ONG en la clave.
Hoy el repo **no usa** `unstable_cache`, `"use cache"`, `cacheTag/cacheLife`, `fetch` con `force-cache` o `revalidate`, ISR ni
`generateStaticParams` con datos de ONG. Todo el sitio público es dinámico (`export const dynamic = "force-dynamic"` en
`src/app/(public)/layout.tsx`) y Next responde `Cache-Control: private, no-cache, no-store` en cada página.

## Auditoría automática
- `src/lib/tenant/cache-audit.ts` (parser de TypeScript) + `cache-audit.test.ts`: falla si aparece un uso nuevo de caché sin
  `tenantCacheKey(tenantId, ...)` en la clave (`unstable_cache`, `"use cache"`, `cacheTag/cacheLife`), `fetch` cacheado, `revalidate`
  distinto de 0, `dynamic` distinto de `force-dynamic`, `generateStaticParams` con datos de ONG, estado de módulo que no esté en
  `MODULE_CACHE_ALLOWLIST`, o un `cache()` de React / `generateStaticParams` que no esté en `CACHE_CLASSIFICATION` (hallazgo `sin_clasificar`).
- Para agregar una caché legítima: usá `tenantCacheKey` (`src/lib/tenant/cache-key.ts`) o, si no tiene datos de ONG, agregá la entrada
  con su justificación en `cache-audit.ts`.

## Inventario (generado por `inventoryCaches(["src"])`)
| Uso | Tipo | Clasificación |
|---|---|---|
| `lib/tenant/current.ts` `getTenant`, `getOngTenant` | React `cache()` | por request (sin argumentos: el header firmado del request) |
| `lib/auth/roles.ts` `checkSession`, `requireUser`, `getProfile` | React `cache()` | por request (`getProfile` además lleva `tenantId`) |
| `lib/site-copy/public.ts` `getSiteCopy` | React `cache()` sin argumentos | por request: la ONG sale de `requestTenantDb()`; React descarta la entrada al terminar el render, no se comparte entre requests ni ONG |
| `lib/tenant/db.ts` `tokenCache`, `activeCache`; `lib/tenant/storage.ts` `activeCache` | Map de proceso | clave = `tenantId` |
| `lib/tenant/host-cache.ts` `hostCache` | Map de proceso (dentro de `createHostCache`) | clave = Host (resuelve a una ONG), invalidable por ONG; TTL `tenant` 30 s, `inactive` y `not_found` 5 s |
| `lead-drawer.tsx` `drawerCache`, `smooth-scroll.tsx` `lenisRef`, `use-persistent.ts` `listeners` | estado de cliente | navegador, una sola ONG; sin datos de ONG |
| `identity/throttle.ts` `failureCalls`, `publico/anti-abuso.ts` `avisoPepperEmitido` | contador / bandera | sin datos de ONG |
| 29 `export const dynamic = "force-dynamic"` (panel, layout público, turnos, rutas) | segmento | dinámico, sin caché |

`next build` marca como estáticas (`○`) solo `/_not-found`, `/acceso-denegado`, `/login`, `/plataforma/login` y `/ui-mobile`:
formularios y mensajes genéricos, idénticos para toda ONG, sin lectura de datos de ONG.
**Revisar a mano** (se prerenderizan como estáticas): abrir `/login` y `/ui-mobile` en un navegador con el host de una ONG y confirmar que **no muestran el nombre de ninguna ONG** (hoy son formularios y mensajes genéricos; si F4 pone marca en `/login`, tiene que pasar a ser dinámica).
Pendiente de Fase 4: el `metadata` del layout público sigue diciendo "The Green God" (título/descripción fijos); pasarlo a `generateMetadata` por ONG.

## Qué protege de verdad (y qué es defensa en profundidad)

La protección real contra mezclar ONG en una caché es **`Cache-Control: private, no-store` más renderizado dinámico**: ningún intermediario (CDN, navegador compartido) guarda una respuesta de una ONG, y el servidor renderiza cada pedido con su ONG. `Vary: Host` es **defensa en profundidad**: si alguna vez una respuesta llegara a ser cacheable, las cachés la separarían por host. Pero no hay que apoyarse en él: Next 16 pisa el `Vary` al renderizar páginas (por eso se agrega por `writeHead`) y no se probó a través de la CDN de Vercel.

## Cabeceras
- **Público (host de ONG)**: `Vary: Host` en toda respuesta. Next 16 hace `res.setHeader('Vary', …)` al renderizar páginas y pisa el `Vary`
  que ponga el proxy o `headers()` de `next.config.ts` (verificado con `next start`), por eso se agrega en `writeHead` desde
  `src/instrumentation.ts` -> `src/lib/tenant/vary-host.ts` (se excluyen `/_next/static` y `/_next/image`).
- **Panel, cuenta y host de plataforma** (`/admin`, `/plataforma`, `/login`, `/recuperar`, `/invitacion`, `/acceso-denegado`):
  `Cache-Control: private, no-store`, lo pone el proxy.
- Matcher del proxy: ya no excluye "todo lo que tenga extensión" (una ruta dinámica `/guias/x.png` renderizaba sin Host ni firma y daba 500);
  solo deja fuera `/_next/static`, `/_next/image`, `favicon.ico`, `/landing/*` y `/logo-*.png`.

## Verificación contra `next start` real
`scripts/verify-cache-headers.sh` (primer plano; requiere Supabase local con la ONG `the-green-god`): compila en `.next-verify`, levanta
`next start` en el puerto 3217, hace los `curl -H "Host: …"` y mata el servidor y borra `.next-verify` al terminar (`--no-build` reutiliza).
Sale con código 1 si alguna cabecera no es la esperada. Usa `curl --path-as-is` y cubre `/landing/../admin` y `/_next/static/../admin` (rutas que el matcher del proxy exime) en una ONG y en un host desconocido: ninguna debe dar el panel ni quedar cacheable (27 casos). Correrlo antes de cada despliegue que toque proxy, instrumentation o `next.config.ts`.

Guías de Next 16 usadas: `01-app/02-guides/caching-without-cache-components.md`, `02-guides/cdn-caching.md`, `02-guides/how-revalidation-works.md`,
`02-guides/instrumentation.md`, `03-api-reference/03-file-conventions/proxy.md`, `03-api-reference/05-config/01-next-config-js/headers.md`.
