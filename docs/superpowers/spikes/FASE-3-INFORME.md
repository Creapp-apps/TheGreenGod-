# Fase 3 — Informe de salida (2026-12-04)

Rama `feat/miong-fase-0` (la misma de las Fases 0 a 2: un solo PR final). Base de la fase: `7c09225` (Fase 2 cerrada); plan en `aeda7b5`; implementación de `639055e` (Task 1) a `e2f3ccf` (Task 25), 32 commits, más el commit de esta salida (Task 26). Todo el código corrió contra Supabase local. **No se hizo push.** El proyecto hospedado de TGG sí se tocó, con OK explícito del usuario, solo para las migraciones (ver "Proyecto hospedado").

## En una línea

Cada pedido se resuelve a **una ONG por su Host** (subdominio `slug.miong.com.ar`, dominio propio verificado o host de plataforma) con un header firmado por el proxy, y **el acceso del servidor a la base y al storage pasa por `getTenantDb` / `getTenantStorage`** (más el cliente de plataforma, en una lista blanca verificada por AST), salvo los módulos con cliente de sesión + RLS (dispensario, finanzas salvo insumos, expedientes, bandeja, convert; diferido a F4, requiere migración 0043). `tenant_service` quedó recortado a lo que el código usa y se retiró el fallback de ONG única. Con esto, para **local**, se levanta el bloqueo "ninguna segunda ONG hasta la Fase 3" (bloqueos 7 de la Fase 1 y 6 de la Fase 2); en el **hospedado sigue vigente hasta que se despliegue el código** y se cumplan los pasos de abajo.

## Migraciones nuevas

| Migración | Qué hace |
|---|---|
| 0038 | `is_reserved_slug()` (misma lista que `RESERVED_SLUGS`, con test de paridad), `tenants_slug_ck` (formato, sin `--`, fuera de la lista reservada), `tenant_slug_redirects` (bloqueo de 12 meses para slugs viejos), estado de dominios (`status`, `verify_token_hash`, `dns_records`, `last_checked_at`), CHECK "primario ⇒ verificado" y de `hostname`, `set_primary_domain()` |
| 0039 | Políticas de `storage.objects` para `tenant_service`, solo dentro de la carpeta de la ONG del token y nada si la ONG está suspendida (spike `F3-S1-storage.md`) |
| 0040 | Recorta `tenant_service` de `FOR ALL` a la matriz mínima generada del código (`scripts/gen-tenant-service-trim.ts`): 27 tablas, 68 políticas |
| 0041 | Retira el fallback de ONG única (`sole_active_tenant`, `tenant_default_fallback`, los 30 triggers `*_tenant_default`) y la política `public_read_published_strains` |
| 0042 | `mfa_throttle_hit` y `mfa_throttle_locked_until` (solo `service_role`): límite de códigos TOTP fallidos del superadmin |

## Módulos nuevos

| Módulo | Qué hace |
|---|---|
| `src/lib/tenant/host.ts`, `slugs.ts`, `lookup.ts`, `host-cache.ts` | Normalización y clasificación de Host, slugs reservados, resolución global con caché por proceso (30 s, invalidable por ONG, límite propio para negativos) |
| `src/lib/tenant/signed-header.ts`, `current.ts`, `resolve.ts` | Header firmado ligado al host, `getTenant()`/`getOngTenant()` que fallan cerrado |
| `src/proxy.ts` | Resolución por Host, borra cualquier `x-tenant-*` del cliente, 404 uniforme, 308 de slugs viejos con `no-store`, cabeceras de caché, matcher estrecho |
| `src/lib/tenant/db.ts` | `getTenantDb`: plan A (JWT `tenant_service`) y plan B (filtro inyectado con builder sin escape, lista blanca de tablas, gramática estricta de `select`, ONG activa en los dos planes) |
| `src/lib/tenant/storage.ts` | `getTenantStorage`: prefijo de ONG obligatorio, URL firmadas de 1 a 300 s, sin listado |
| `src/lib/platform/` | Cliente de plataforma único y lista blanca por AST (`allowlist.ts`); `supabase/admin.ts` borrado |
| `src/lib/domains/` + Ajustes → Dominios | `DomainProvider` (Vercel y fake), verificación por TXT propio, alta, verificación, baja, primario |
| `src/lib/tenant/cache-audit.ts`, `vary-host.ts` | Auditoría de cachés por AST y `Vary: Host` real vía `src/instrumentation.ts` |
| Plataforma | Invitación y recuperación del superadmin por su host sin borrar el TOTP; límite de TOTP (0042) |
| Arnés | `supabase/tests/isolation/app-harness.ts` (IDOR de la app con inventario generado), `tests/e2e/*` y `scripts/e2e-f3.sh` |

## Criterios de salida (spec §13, Fase 3)

| Criterio | Estado | Evidencia |
|---|---|---|
| Proxy global por Host, `getTenant()` firmado | ✔ | Tasks 3–5; `routing.e2e.ts`: 404 uniforme (desconocido, suspendida, dominio sin verificar), spoofing (`X-Forwarded-Host`, `Forwarded`, `x-tenant-*`, Host duplicado, mayúsculas, puerto, punto final, request-line absoluta) |
| Dominios propios y subdominios (alta, verificación, Vercel) | ✔ local · pendiente DNS real | `service.test.ts`, `vercel.test.ts`, `domains.db.test.ts`; verificación real contra Vercel no probada (ver "Qué no se probó") |
| `getTenantDb` (planes A y B) en lugar de `createAdminClient` | ✔ | `PENDING_MIGRATION = []`, `admin.ts` borrado, `allowlist.test.ts`; `e2e:f3` corre en `jwt` y en `filter` |
| Lint de lista blanca | ✔ | `ast-scan.ts` + `allowlist.test.ts`, `usage-scan.test.ts` (la matriz de 0040 coincide con el código) |
| Recorte de `tenant_service_all` (0040) y retiro del fallback (0041) | ✔ | `verify-tenant-migration.sql` sección 10; `rls-matrix.db.test.ts` |
| Auditoría de cachés (§6.5) | ✔ | `cache-audit.test.ts`; `scripts/verify-cache-headers.sh` 27/27 contra `next start`; `cache-ab.e2e.ts` |
| §12.5 IDOR con inventario generado | ✔ | `app-idor.db.test.ts`: 144 entrypoints, `IDOR_PENDING = {}`. Salvedad: dispensario, finanzas (salvo insumos), expedientes, bandeja y conversión de leads siguen con cliente de sesión y RLS (ver "Diferidos explícitos") |
| §12.6 (Host, headers falsos, cookies) | ✔ | `routing.e2e.ts`, `session.e2e.ts`: sesión de A en B, de B en A, de A en plataforma y de `_platform` en una ONG → 307 al login y cookie borrada, sin datos; ninguna cookie con `Domain=` |
| §12.7 (storage, cachés, webhooks y crons en lo que toca a F3) | ✔ | `storage.db.test.ts`, `cache-ab.e2e.ts`, `security.e2e.ts` (cron y webhook sin secret o firma → 401 sin efectos). El webhook por ONG es de F5 |
| Puerta de la Fase 3 (ONG del JWT = ONG del pedido en todo el servidor) | ✔ | Task 6; `session.e2e.ts` |
| Host de plataforma y superadmin | ✔ | Task 23, `routing.e2e.ts` (`/admin` en plataforma y `/plataforma` en ONG → 404) |
| **TGG por su dominio y por `the-green-god.miong.com.ar` en staging** | **PENDIENTE (DNS)** | Local con `the-green-god.localhost`; falta el DNS comodín y el dominio de TGG (`dominios.md`) |
| Migración reversible | ✔ | Bloques `rollback-0038`…`rollback-0042` en `tenancy-rollback.md`; ensayo 0042→0026 (abajo) |

## Cifras de la corrida final (2026-12-04, después de `pnpm db:reset`)

| Comando | Resultado |
|---|---|
| `pnpm test:db` | **24 archivos, 1049 tests**, todos verdes (Fase 2: 19 y 374) |
| `pnpm test` | **170 archivos, 2072 tests**, todos verdes (Fase 2: 130 y 1495) |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores (15 warnings preexistentes) |
| `pnpm e2e:f3` (el brief decía `pnpm test:e2e`, que no existe) | **34/34 en `TENANT_DB_MODE=jwt` y 34/34 en `filter`**, contra `next start` real, ~10 s cada pasada |
| `supabase/tests/isolation/gaps.baseline.json` | `[]` |
| `scripts/verify-cache-headers.sh` | 27/27 OK |
| `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` | verify PASS al migrar y al reaplicar; reversa 0042→0026 deja esquema idéntico a 0025 |

### `next build` real (no solo typecheck)

Comando (primer plano, con `NEXT_DIST_DIR=.next-f3-build` para no pisar el `.next` del `next dev` del usuario, y las variables mínimas en la línea de comandos: Supabase local, `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET`, `TENANT_DB_MODE=filter`, `VERCEL_API_TOKEN`/`PROJECT_ID`/`TEAM_ID` de prueba, `RATE_LIMIT_PEPPER`): `✓ Compiled successfully in 7.5s`, TypeScript ok, `16/16` páginas, exit 0.

Rutas: **5 estáticas (`○`)** y **51 dinámicas (`ƒ`)**, más el `Proxy (Middleware)`.

- Estáticas: `/_not-found`, `/acceso-denegado`, `/login`, `/plataforma/login`, `/ui-mobile` (formularios y mensajes genéricos, sin datos de ONG; hay que confirmarlo a mano, ver F4).
- Dinámicas: todo el sitio público (`/`, `/catalogo`, `/contacto`, `/guias`, `/guias/[slug]`, `/turnos`, `/asociarme`, `/asociarme/firmar/[token]`, `/privacidad`, `/terminos`, `/eliminar-datos`, `/recuperar`, `/invitacion/[token]`), todo `/admin/*` (incluido `ajustes/dominios`), `/plataforma`, `/plataforma/mfa`, `/plataforma/recuperar`, `/plataforma/invitacion/[token]`, `/api/admin/badges`, los tres crons y `/api/webhooks/meta`.

Bundle del navegador (`<distDir>/static`, 84 archivos, 2,7 MB), con valores centinela únicos para `TENANT_HEADER_SECRET` y `VERCEL_API_TOKEN` y los valores reales locales de `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_JWT_SECRET`:

- Nombres `SUPABASE_SERVICE_ROLE_KEY`, `TENANT_HEADER_SECRET`, `SUPABASE_JWT_SECRET`, `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`: **0 archivos**.
- Los cuatro valores: **0 archivos**.
- `tenant_service`, `PLATFORM_DB_ALLOWLIST`, `signTenantServiceToken`, `PENDING_MIGRATION`, `x-tenant`: **0 archivos** (en el servidor, `tenant_service` aparece en 9 archivos, como corresponde).
- Salvedad: el control positivo con la anon key dio 0 en el cliente (el cliente de navegador de Supabase no se usa en esta app), así que no demuestra que el `grep` encuentre nada; el método es `grep -rlF` sobre el directorio y sí encontró `tenant_service` en `server`.

`git status` después del build: `tsconfig.json` sin modificar (Next le agrega `include` de `.next-f3-build/types/**` al compilar; se restauró con `git checkout`) y ningún directorio de salida suelto (`.next-f3-build` y `.next-verify` borrados; solo queda el `.next` del usuario).

### Ensayo de reversa

Con 0038–0042 en `rehearsal --yes-local`: `verify` da `RESULTADO: PASS (0 FAIL)` (con el control nuevo de 0042); la reversa deja el esquema idéntico a 0025; al reaplicar, idéntico a la primera migración; datos de TGG iguales salvo `updated_at` en `doctors` y `strains`; respaldos pre y post con conteos y md5 idénticos (30 y 35 tablas). Bloques `rollback-0038` a `rollback-0041` ya existían y `rollback-0042` es nuevo (borra las dos funciones y los contadores `mfa:%` de `login_throttle`).

## Proyecto hospedado (hecho en esta jornada, con OK del usuario)

Proyecto `sscpwtclnugkgymfalwb` (sin datos importantes; respaldo previo de esquema y datos fuera del repo). Se aplicaron las **42 migraciones**:

- **Drift de historial:** el historial decía 0013 pero el esquema era ~0025, aplicado a mano. Se aplicaron 0014–0016 con `db push`; la 0017 falló (`strains` existía), se verificaron los objetos de 0017–0025 en el dump y se usó `supabase migration repair --status applied` para **0017–0019 y 0021–0025**; `db push --include-all` aplicó 0020 y 0026–0030.
- **0031 frenó a propósito** por 1 objeto de `strain-images` sin prefijo: se lo movió con el script de `storage-prefijo-ong.md` (snapshot, move, verify por hash, OK). Después 0031–0042.
- La 0035 (`UPDATE` sobre `auth.users`) corrió sin errores en el hospedado: se resuelve el bloqueo del "rol de migración".
- Verificado (solo lectura): `tenants` = `_platform` + `the-green-god` (activa); `tenant_users` 2 con alias; `auth.users` 2; `platform_admins` 0; rol `tenant_service` existe; `leads` sin ONG = 0.

Detalle y pendientes: `docs/runbooks/estado-hospedado.md`. **El código en Vercel sigue siendo el viejo.**

## Rulings de la fase (decisiones del controlador, sin consulta)

- `TENANT_DB_MODE` por defecto = **plan B** (filtro inyectado) en producción hasta verificar HS256 con el rol `tenant_service` en el hospedado; plan A se usa y prueba en local. La spec (Q-B) exige filtro server-side en cualquier plan. Costo si falla: reactivar plan A tras verificarlo.
- `PLATFORM_HOST = app.miong.com.ar` (variable `PLATFORM_HOST`); la raíz y `www.miong.com.ar` dan 404 hasta el sitio institucional; staging con `*.localhost`. Costo: renombrar la variable.
- **Un único rol `tenant_service`** para sitio público y panel; permisos más estrechos para el sitio público quedan para F7. Costo: superficie algo mayor del sitio público hasta entonces.
- Webhook y crons de Meta atados a TGG (`LEGACY_INTEGRATION_TENANT_ID`) hasta la Fase 5.
- Preflight sin tabla de pares exhaustiva (el plan lo escribió un agente con inventario real de 37 archivos); los pares T4↔T5, T7↔T18, T8↔T11–T17, T19↔T11–T17 se vigilaron en las reviews.
- Firma del header **v1 sin timestamp** (lo regenera el proxy en cada request, nunca llega del cliente, va ligado al host). Costo si falla: pasar a v2 con timestamp firmado.
- Plan B verifica `tenants.status = 'active'` (caché ≤ 10 s, falla cerrado) para comportarse como el plan A (spec §6.3). Costo: una consulta extra cacheada por tenant.
- **Dominios:** `lookup` resuelve solo `status = 'verified'` (reemplaza el ruling inicial de la Task 3, que dejaba resolver `misconfigured`): fail-closed. Costo: una ONG con DNS roto deja de resolver por ese host (el subdominio sigue).
- Política de costo de revisión (OK del usuario): reviews completas con opus solo en tareas de aislamiento; tareas mecánicas 11–17 con implementador sonnet y una review sonnet por grupo, apoyadas en suite verde, arnés IDOR y lista blanca; review final de rama con opus.
- **No migrar a `getTenantDb` ahora** dispensario, finanzas, expedientes, bandeja y conversión de leads (RLS ya aísla por ONG y no usan `service_role`; migrar exige 0043 y re-aprobar la matriz). Costo: sin la defensa extra del filtro del plan B, solo RLS.

Revisiones: todas las tareas con review quedaron aprobadas (con 1 ronda de fixes en las Tasks 1, 2, 6, 8 —dos rondas— y 21–22). Hallazgos Important corregidos: CHECK primario ⇒ verificado (T2); badges sin comparar ONG (T6); escape del Proxy del builder, `select` embebido a tablas de plataforma e ignorar `tenants.status` (T8); squatting de dominios `pending` (T21–22). Task 23: 1 Important no bloqueante (límite MFA saltable pegando directo a GoTrue) pasó a runbook. Las Tasks 24 y 25 (tests e infraestructura) no tuvieron review propia: las cubre la **revisión final de la rama, que hace el controlador**.

## Riesgos aceptados

- **Plan B es el modo en producción**: la separación entre ONG depende de que el filtro inyectado y la lista blanca de `getTenantDb` no tengan huecos (el escape del Proxy y el parser de `select` se endurecieron en dos rondas). Plan A solo se activa tras verificar HS256 en el hospedado.
- **Un solo rol `tenant_service`** para público y panel.
- **Firma v1 sin timestamp** del header de tenant.
- `lookup` solo resuelve dominios `verified`: DNS roto corta ese host.
- **`Vary: Host`** se agrega parchando `http.ServerResponse.writeHead` desde `instrumentation.ts` (probado con `next start`, no a través de la CDN de Vercel); la protección real es `private, no-store` + render dinámico.
- Caché de hosts por instancia de hasta 30 s tras una mutación; las redirecciones de slug no se invalidan por `invalidateTenant` (solo TTL).
- `tenant_service_rw` de storage no mira el rol de la app: los chequeos `is_admin`/`can_finance` están en el código antes de `getTenantStorage`.
- El límite MFA propio (0042) se salta pegando directo a GoTrue: solo vale el rate limit de Auth (runbook).
- Un superadmin sin factor TOTP verificado puede tomarse por enlace de correo (runbook: deshabilitar o re-invitar tras N días).
- Con 0041 aplicada no se vuelve a código pre-F3 sin `rollback-0041` (no usar Instant Rollback).

## Diferidos explícitos (con destino)

- **Dispensario, finanzas (salvo insumos), expedientes, bandeja y convert siguen con cliente de sesión + RLS** (no `service_role`). Migrarlos a `getTenantDb` exige GRANT nuevos de `tenant_service` = **migración 0043** y re-aprobar la matriz. Sus casos IDOR prueban RLS; la prueba de mordida del plan B no los cubre. Destino: puerta F4/F5.
- **Copy/move entre buckets en `getTenantStorage`:** hoy no se exponen; es **obligatorio restringirlos** antes de exponerlos (un copy a un bucket público puede publicar un archivo privado).
- **Envío por Meta con credenciales globales legacy** (`sendReply`, `confirmacion.realDeps`) para cualquier `tenantId` de sesión: guard o comentario legacy-only hasta F5.
- **Layout público con metadata hardcodeada** ("The Green God"): F4 (`generateMetadata` por ONG).
- **Throttle MFA saltable** y **superadmin sin factor**: documentado en `auth-config-hospedado.md`; el comentario de `src/app/plataforma/mfa/actions.ts` se reescribió para no sugerir que 0042 es la barrera.
- `/login` y `/ui-mobile` (estáticas): **abrirlas a mano** con el host de una ONG y confirmar que no muestran nombre de ONG.

## Minors diferidos, por destino

**F4 (marca)**
- Layout público: `metadata` hardcodeada (arriba); `getSiteCopy` usa `cache()` por request.
- `/login` y `/ui-mobile` prerenderizadas: si F4 les pone marca, deben pasar a dinámicas.

**F5 (integraciones, bot, crons)**
- Webhook y crons de Meta atados a TGG; `recordOutbound`/`runner.ts` y `meta/tenant.ts` (lee env en call-time vs `config.ts` en módulo); guard de envío legacy-only.
- El cron con secret válido no se prueba en el E2E (borraría borradores); `limpiar-borradores` solo probado 401 en el arnés; el caso del webhook firmado del arnés depende de `META_APP_SECRET`.

**F6 (plataforma)**
- Baja de ONG libera el slug sin el bloqueo de 12 meses (purga §11.3).
- Cortar tráfico por DNS roto (hoy `lookup` solo mira `verified`); un primario que pasa a `misconfigured` sigue primario.
- Re-chequeo periódico de los TXT de dominios verificados (F6/F7); throttle de "Verificar ahora" por ONG; TLDs reservados (`.local`, `.internal`, `.test`, `.onion`).
- Purga de `login_throttle` por cron; 308 de slug cacheado por navegadores si un slug viejo se reasigna.

**F7 (endurecimiento)**
- Lista blanca / scanner: `findRawClientExports` no marca funciones que devuelven `PostgrestQueryBuilder`/`FilterBuilder`; no cubre `new SupabaseClient(...)` por import de valor, `@supabase/postgrest-js` directo, `module.require` ni nombres de clave por variable; `usage-scan` no ve `db["from"](...)`; `foldString` no une templates con `${literal}`; fixtures `typeof import()` e `import type * as sb`; `spikes/` fuera del scan; exención del chequeo por contenido por número de tarea (24).
- `getTenantDb`: agregados solo miran tras el último `.` (`x:tenants!inner.count()`); texto de `or(...)` no analizado (revisar si se sube PostgREST); `signTenantServiceToken` exportado a todo módulo.
- `guard.ts` valida solo `USING` (no `WITH CHECK`) en `tenant_service_update` (backstop: `rls-matrix` y `tenant_isolation`).
- Test de paridad de slugs lee el archivo de 0038 y no la base; `rls-matrix` usa `has_table_privilege` con lista (true si CUALQUIERA): chequear cada permiso.
- Storage: sin `allowed_mime_types`/`file_size_limit` en buckets (svg/html a bucket público); `publicUrl` sin chequeo de ONG activa; `cacheControl` perdido en uploads (landing 31536000, fotos 3600); mensaje `TenantInactiveError` dice "getTenantDb".
- Arnés IDOR: `IDOR_CURRENT_TASK` manual; `ROUTE_FILE` no incluye `route.tsx`; guard de `reason` solo de largo mínimo; corre solo como Presidente; `idor-cases.ts:1267` borra todas las filas `_platform` con ip `0.0.0.0` (acotar a `login_email = seedEmail("B","presidente")`); casos de plataforma/MFA sin superadmin real (sin TOTP).
- Throttle MFA: carrera de requests paralelos; tests de carrera `Promise.all` (`service.test.ts`, `domains.db.test.ts`) posiblemente flaky (asertar "a lo sumo un `ya_existe` y un único dueño final").
- Dominios: reclamo secuencial repetido de un `pending` (griefing inherente); expiry-on-list sin condicionar `updated_at`; `page.tsx` traga el error de proveedor ausente al expirar; reclamo intercalado B/C deja token viejo en B.
- Host-cache: sin single-flight; `normalizeHost` doble en `lookup.ts`; `instrumentation.register()` sin `try/catch` global; la auditoría de cachés no cubre `revalidatePath`/`revalidateTag`.
- Auth/identidad: `createTenantUser` llama a `getTenantDb` DESPUÉS de `auth.admin.createUser` (si lanza, usuario huérfano: rollback); `isActiveMember` lanza en vez de `{ok:false}`; helpers con `from:(t:any)=>any` y `confirmacion.tenantId` opcional (tipar `Pick<TenantDb,"from">`); `listSupplies` suma `stock_movements` en JS (pesado con historial); mapa de errores de médicos para `no_encontrado`; `profiles` sin `unique(tenant_id,id)`.
- Permisos más estrechos para el sitio público (ruling del rol único).

**Final de rama (revisión del controlador)**
- Review final con opus de toda la F3 (cubre las Tasks 24 y 25, sin review propia).
- `performance.db.test` "agenda del día" inestable 2 veces (plan sin índice por tenant: revisar si es solo planner o falta índice). En la corrida final pasó.
- Tests viejos adaptados a la matriz de 0040; `rls-matrix` ajustado en T9.
- Commit `4c3d9d5` solo falla lint (historia, corregido en el commit siguiente).
- Abrir `/login` y `/ui-mobile` a mano (ver arriba).
- Resuelto en el camino: 308 sin cache-control (ahora `no-store`, Task 21); redirecciones y negativos de la caché de hosts (límite propio en T5).

## Qué NO se probó (y por qué)

- **TGG por su dominio y por `the-green-god.miong.com.ar`**: falta el DNS (comodín y dominio propio). Local se probó con `*.localhost`.
- **`Vary: Host` y `private, no-store` a través de la CDN de Vercel**: las pruebas son contra `next start` sin CDN; `Vary` se agrega por `writeHead` desde `instrumentation.ts`, no probado en Vercel.
- **Verificación real de un dominio propio contra la API de Vercel** (TXT/CNAME reales): en dev y tests el proveedor es un fake; el `vercel.test.ts` usa respuestas simuladas.
- **Plan A (JWT HS256 `tenant_service`) contra el PostgREST hospedado**: solo local (donde sí anda); en el hospedado queda como pendiente previo a `TENANT_DB_MODE=jwt`.
- **`scripts/verify-tenant-migration.sql` y la suite de aislamiento contra el hospedado**: no se corrieron ahí (solo la verificación de solo lectura de arriba).
- **Cron con secret válido**: no se prueba (borraría borradores); solo 401 sin secret y la lógica en tests unitarios.
- **Superadmin real con TOTP en navegador**: el arnés no tiene TOTP; la lógica está en tests unitarios y `identity.db.test.ts`.
- **`next start` con bind restringido** (`-H 127.0.0.1`): se descubrió que cuelga los 404 (documentado, no soportado).
- **Carga y concurrencia con N ONG**, pentest y revisión adversarial independiente: son de la Fase 7.
- **Navegador**: no se abrió ninguna página a mano (`/login`, `/ui-mobile`, Ajustes → Dominios) en esta tarea.

## Bloqueos de release (no desplegar sin esto)

1. **0038–0042 en la misma ventana que el código nuevo** (`despliegue-fase-1.md`, "Fase 3"). La base del hospedado **ya está en 0042** con el código viejo en Vercel: hasta desplegar la rama, la app en producción puede fallar.
2. **No usar el Instant Rollback de Vercel con la 0041 aplicada** (ya lo está en el hospedado): el código viejo inserta sin `tenant_id` y sin fallback falla. Vuelta atrás: `rollback-0042` y `rollback-0041` junto con el código anterior.
3. **Variables en Vercel (Production)**: `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET` (sin ella, todo 503 a propósito), `TENANT_DB_MODE=filter`, `SUPABASE_JWT_SECRET` solo si `jwt`, y `VERCEL_API_TOKEN`/`VERCEL_PROJECT_ID`/`VERCEL_TEAM_ID` solo en Production. Sin `DEV_TENANT_SLUG`. Siguen `SITE_URL`, `RESEND_API_KEY`, `MAIL_FROM` de la Fase 2.
4. **Verificar HS256 con `tenant_service` en el hospedado** antes de `TENANT_DB_MODE=jwt`; hasta entonces `filter` (decisión registrada).
5. **Config de Auth a mano** (`auth-config-hospedado.md`): registro abierto desactivado, rate limits de sign-in y **de verificación MFA**, TOTP, Confirm email desactivado.
6. **Crear el superadmin real** (0 hoy) y registrar su TOTP en la misma sesión.
7. **DNS comodín `*.miong.com.ar`** (nameservers de Vercel) y, cuando el usuario pueda, el dominio de TGG: sin eso, el criterio "TGG por su dominio y por subdominio en staging" sigue **pendiente de DNS**.
8. **No `next start -H 127.0.0.1`** (los 404 se cuelgan).
9. **Ninguna segunda ONG real en un entorno compartido hasta la Fase 7** (piloto); en el hospedado, mientras no se despliegue y se cumplan 1 a 6, el bloqueo "ninguna segunda fila en `tenants`" sigue (`select count(*) from tenants where id not in (…0001, …00ff)` = 0). Para **local**, el bloqueo queda **levantado**: el aislamiento está probado con ONG A y B.
10. Siguen vigentes los de las Fases 1 y 2 que no se cumplieron: ensayo sobre una copia real, backups de Supabase (Free no tiene), `.env.local` apunta al hospedado.

## Riesgo vivo: base nueva con código viejo

El hospedado ya tiene 0001–0042 aplicadas, pero **Vercel corre el código viejo**. La 0041 retiró el fallback, así que los inserts del código viejo fallan hasta desplegar la rama. Opciones: desplegar la rama pronto, o pausar el proyecto en Vercel mientras tanto. Detalle en `estado-hospedado.md`.

## Gates de deploy

- [ ] Correr `scripts/verify-tenant-migration.sql` contra el hospedado (`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 < …`): `RESULTADO: PASS`.
- [ ] Config de Auth a mano y superadmin real con TOTP enrolado en la misma sesión.
- [ ] Variables de entorno de dominios solo en Production.
- [ ] En Preview/staging: 404 de host desconocido (`curl -sS -m 10 … -H "Host: inventado.miong.com.ar"`: 404 rápido, sin timeout), `/admin` con `private, no-store` y `Vary` a través de la CDN. Ojo: los Preview tienen `NODE_ENV=production` y `*.vercel.app` da 404/503: es lo esperado (no es host de ONG).

## Pasos manuales (checklist)

- [ ] Revisión final de la rama (controlador, opus).
- [ ] Verificar HS256 con `tenant_service` en el hospedado; decidir `jwt` o `filter`.
- [ ] Auth hospedado: signup, rate limits (incluido MFA), hook `mfa_verification_attempt` si el plan lo permite, TOTP, Confirm email.
- [ ] Variables de Vercel (lista de arriba) y token de Vercel con alcance al proyecto.
- [ ] Correr `scripts/verify-tenant-migration.sql` contra el hospedado (solo lectura).
- [ ] Desplegar la rama en la ventana de mantenimiento; prueba rápida (`curl -sI` al host de TGG, `/admin` → login, host inventado → 404, entrar como presidente).
- [ ] Crear el superadmin real y su TOTP.
- [ ] Abrir `/login` y `/ui-mobile` a mano con el host de una ONG: sin nombre de ONG.
- [ ] DNS comodín y dominio de TGG (`dominios.md`); repetir `verify-cache-headers.sh` contra el host real.
- [ ] Decidir con el usuario: PR con las Fases 0–3 o seguir con la Fase 4 en la misma rama (el usuario pidió un solo PR; push y PR solo con su OK).
