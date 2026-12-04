# E2E de la Fase 3 (ruteo por Host, sesión entre ONG, caché A/B)

Comando: `pnpm e2e:f3` (en primer plano; levanta y mata el servidor solo, también si algo falla).

## Qué hace
1. `scripts/e2e-f3.sh` toma las credenciales del Supabase LOCAL (`supabase status`) y se niega a correr si `API_URL` no es local.
   Todo el entorno va por línea de comandos: no lee ni edita `.env.local` (que apunta al proyecto hospedado) ni `.env.development.local`.
2. Compila con `next build` en `.next-e2e` (no toca el `.next` del `next dev`) y levanta `next start` en el puerto `E2E_PORT` (3219).
   Variables de prueba: `MIONG_ROOT_DOMAIN=localhost`, `PLATFORM_HOST=plataforma.localhost`, `TENANT_HEADER_SECRET` aleatorio,
   `CRON_SECRET` y `META_APP_SECRET` aleatorios (el E2E nunca los usa: prueba que sin ellos el endpoint dice 401).
3. Corre `vitest run -c vitest.e2e.config.ts` DOS veces: `TENANT_DB_MODE=jwt` y `filter` (con el servidor reiniciado en cada pasada).
4. `tests/e2e/global-setup.ts` siembra con `seedTenants()` (ONG A y B activas, C suspendida), textos y contacto distintos para A y B
   (`MARCAALFA` / `MARCABETA`, ver `markers.ts`), un slug viejo de A, dominios propios (A verificado; B pendiente y B `misconfigured`)
   y un usuario de `_platform`. Al terminar borra todo (`cleanupTenants`).
5. Los pedidos son HTTP reales a `127.0.0.1:$E2E_PORT` con el `Host` que corresponda (`ong-a.localhost`, `plataforma.localhost`...).
   Las sesiones son reales: login contra GoTrue con `@supabase/ssr` y las mismas opciones de cookie de la app.

## Qué cubre
- `routing.e2e.ts`: cada ONG sirve lo suyo; 404 uniforme (desconocido, suspendida, dominio sin verificar o `misconfigured`); slug viejo
  → 308 con `no-store`; `/admin` en plataforma y `/plataforma` en ONG → 404; spoofing (`X-Forwarded-Host`, `Forwarded`, `X-Original-Host`,
  `x-tenant-*`, Host duplicado, mayúsculas, puerto, punto final, basura, request-line absoluta).
- `session.e2e.ts`: sesión de A en B, de B en A, de A en plataforma, de `_platform` en una ONG → 307 al login y cookie borrada, sin datos;
  Server Action con cookie ajena sin efectos en la base (huella md5 de tablas); refresh real; ninguna cookie con `Domain=`.
- `cache-ab.e2e.ts`: A/B/A/B x10 y ráfaga concurrente en rutas públicas y del panel; `Vary: Host` en lo público; `private, no-store`
  en panel, cuenta y plataforma; `If-None-Match` de A no produce 304 en B.
- `security.e2e.ts`: cron y webhook de Meta sin secret/firma (o con uno falso, con cualquier Host) → 401 sin efectos en la base.

## Requisitos y notas
- Supabase local arriba (`pnpm db:start`). Las pruebas escriben (siembran usuarios `iso-*@isolation.invalid` y ONG `ong-a/b/c`).
- `pnpm e2e:f3 --keep-build` conserva `.next-e2e` y lo reutiliza (iterar más rápido); sin el flag se borra al final.
- `E2E_MODES="filter"` corre una sola pasada; `E2E_PORT=otro` cambia el puerto.
- No arrancar `next start` con `-H 127.0.0.1`: el 404 uniforme reescribe a `/_not-found` por el Host del pedido y se cuelga
  si el servidor solo escucha en loopback.
- Al compilar, Next puede agregar `.next-e2e/types/**` a `tsconfig.json`: el script lo restaura si estaba limpio.

## Pendiente de staging (necesita DNS real; local se usa `*.localhost`)
- TGG por su dominio propio y por `the-green-god.miong.com.ar`: resolución, cookies host-only y cabeceras con el certificado/CDN reales.
- `Vary: Host` y `private, no-store` a través de la CDN de Vercel (acá se prueba contra `next start` sin CDN).
- Verificación real de dominio propio (TXT/CNAME) contra Vercel.
