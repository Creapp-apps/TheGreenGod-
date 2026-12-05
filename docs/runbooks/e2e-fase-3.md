# E2E de la Fase 3 (ruteo por Host, sesión entre ONG, caché A/B)

Comando: `pnpm e2e:f3` (en primer plano; levanta y mata el servidor solo, también si algo falla).

## Qué hace
1. `scripts/e2e-f3.sh` toma las credenciales del Supabase LOCAL (`supabase status`) y se niega a correr si `API_URL` no es local.
   Todo el entorno va por línea de comandos: no lee ni edita `.env.local` (que apunta al proyecto hospedado) ni `.env.development.local`.
2. Compila con `next build` en `.next-e2e` (no toca el `.next` del `next dev`) y levanta `next start` en el puerto `E2E_PORT` (3219).
   Variables de prueba: `MIONG_ROOT_DOMAIN=localhost`, `PLATFORM_HOST=plataforma.localhost`, `TENANT_HEADER_SECRET` aleatorio,
   `CRON_SECRET`, la clave `INTEGRATIONS_KEK_1` y los secretos/verify tokens de Meta de prueba, todos aleatorios por corrida (Meta ya no va por variables de entorno: `global-setup.ts` siembra la integración de A y la de TGG, cifradas, con `saveIntegration`). El script se niega a correr si `NEXT_PUBLIC_SUPABASE_URL` no es local.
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
- `security.e2e.ts`: cron y webhook de Meta sin secret/firma (o con uno falso, con cualquier Host) → 401 sin efectos en la base. Fase 5: los tres crons con `CRON_SECRET` válido → 200 y JSON solo con conteos; webhook por clave (`/api/webhooks/meta/<clave>`) firmado con el secreto guardado de A → 200, firma ajena → 401, clave inexistente → 404, verificación GET con el verify token de A; cuña legada firmada con el secreto de TGG → 200.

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

## Fase 4: marca por ONG
- `global-setup.ts` siembra marca: A (nombre "Alfa Verde", frase, paleta base), B (nombre "Beta Violeta", primary `#7a3db8`, night `#1b1030`, favicon propio),
  D (`ong-d.localhost`, sin fila de `tenant_branding`: marca neutra con su nombre "ONG D") y E (`ong-e.localhost`, nombre hostil con `{{ong.name}}`, `<script>` y bidi). D y E se borran en teardown.
- `cache-ab.e2e.ts` (6): A/B/A/B con `<title>`, `--color-pub-night` y favicon propios en `/`, `/login`, `/turnos`; ráfaga A/B/D/E; pantallas de cuenta.
- `brand.e2e.ts`: og/metadata, nombre en header/footer/login/recuperar/invitación, ONG sin fila, host de plataforma = MiONG, nombre hostil escapado, cabeceras de caché.
- `routing.e2e.ts` (7): `/logo-thegreengod.png` con Host de A/B → 404.
- Nota: `{{ong.name}}` dentro del NOMBRE de marca se muestra literal (dato inerte, escapado); no se expande.
- Revisión visual manual (capturas, 1280 y 375 px): ver hallazgos en `.superpowers/sdd/2026-12-04-miong-fase-4-marca-tema-documentos/task-11-report.md`. `/ui-mobile` solo existe en dev (404 en `next start`).

## Fase 5: integraciones por ONG
- No hay E2E de navegador nuevo: Ajustes → Integraciones, el webhook por clave, el bot y los crons por ONG se cubren con pruebas unitarias y con `pnpm test:db` (`app-idor.db.test.ts`, `integrations*.db.test.ts`).
- Los scripts de cutover y rotación (`scripts/migrate-tgg-integration.ts`, `scripts/rotate-integrations-kek.ts`) se prueban por sus funciones puras (`src/lib/integrations/cutover.test.ts`). Para ensayarlos contra Supabase local: `pnpm exec tsx --conditions=react-server scripts/<script>.ts` (simulacro) y `--yes` para escribir en local.
- Pendiente de staging: registrar la URL del webhook en una app de Meta de prueba y mandar un mensaje real (necesita DNS real y credenciales de Meta).

## Fase 6: plataforma, ciclo de vida de una ONG
- `lifecycle.e2e.ts` corre el panel de plataforma de verdad contra `next start`: un `owner` (usuario `_platform` con fila en `platform_admins` y TOTP enrolado y verificado contra GoTrue, cookie en `aal2`; ver `platformAdminCookie` en `helpers.ts`) da de alta una ONG, el Presidente invitado fija su contraseña con el enlace y entra a su host, suspender corta el servicio al instante (503 con la página genérica, también `/admin` y `/api`), reactivar lo devuelve, cancelar no se purga antes de `purge_after` y, vencido el plazo (por SQL), el cron `/api/cron/purga` purga solo esa ONG con B y TGG idénticas.
- Los formularios se mandan como los manda el navegador sin JavaScript (envío progresivo de los Server Actions reales, campos `$ACTION_*` tomados del HTML de la página: `htmlForms`/`submitForm`); ninguna función de la app se llama desde el test, salvo `saveIntegration` en el `global-setup`.
- La ONG de prueba (`ciclo-xxxxxx`) y su auditoría se borran en el `afterAll` del archivo; los superadmins `iso-platform-*@isolation.invalid` los borra `cleanupTenants`.
- La ONG C (suspendida) responde 503 genérico (no 404) desde la Task 7: `routing.e2e.ts` y `session.e2e.ts` lo esperan así.
- Si falla, el script imprime la cola del log del servidor (`E2E_LOG_TAIL=30`).
- Hallazgo del E2E: el caché Host → ONG del proxy y el de las Server Actions eran dos copias del módulo (bundles distintos de Next), así que suspender no invalidaba al proxy y durante hasta 30 s el host de la ONG suspendida respondía 500. `hostCache` ahora cuelga de `globalThis`.
- Equivalente en la base (sin servidor): `supabase/tests/isolation/platform-roles.db.test.ts` (matriz rol × acción con superadmin real en `aal2`, sin `aal2`, desde un host de ONG, rol por input, y alta → cancelar → cron de purga).
