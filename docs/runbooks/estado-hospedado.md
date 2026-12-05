# Estado del proyecto Supabase hospedado (The Green God)

Proyecto `sscpwtclnugkgymfalwb` (etiqueta "production", sin datos importantes: el usuario autorizó trabajar directamente sobre él el 2026-12-04, "estamos en fase de desarrollo"). Este documento registra qué se aplicó, cómo se verificó y qué falta. Se escribió el 2026-12-04, al cierre de la Fase 3; la sección "Fase 4" se agregó al cierre de la Fase 4.

## Qué se aplicó

Las **42 migraciones (0001–0042)** están aplicadas. Antes de empezar se hizo un respaldo de esquema y datos fuera del repo (`hosted-backup`, en el directorio de trabajo temporal de la sesión).

El camino no fue lineal porque el proyecto tenía **drift de historial**: la tabla de migraciones decía 0013, pero el esquema real era el de ~0025, aplicado a mano en algún momento (por ejemplo, `strains` ya existía). Se resolvió así:

1. `supabase db push` aplicó 0014–0016.
2. La 0017 falló porque `strains` ya existía. Se verificó en el dump que los objetos de 0017–0025 estaban presentes y se marcaron como aplicadas con `supabase migration repair --status applied` las migraciones **0017–0019 y 0021–0025**.
3. `supabase db push --include-all` aplicó la 0020 (bucket `landing-media`) y 0026–0030.
4. La **0031 se frenó a propósito**: había 1 objeto de `strain-images` sin prefijo de ONG. Se lo movió con el script de `docs/runbooks/storage-prefijo-ong.md` (snapshot, move y verify por hash, todo OK).
5. `supabase db push` aplicó 0031–0042. La 0035 (`UPDATE` sobre `auth.users` y `auth.identities`) corrió sin errores en el hospedado: **queda resuelto el bloqueo "rol de migración puede hacer UPDATE en auth"**.

## Cómo se verificó (solo lectura)

| Control | Resultado |
|---|---|
| `public.tenants` | `_platform` y `the-green-god` (activa) |
| `tenant_users` | 2 filas, con alias |
| `auth.users` | 2 |
| `platform_admins` | 0 |
| Rol `tenant_service` | existe |
| `leads` sin `tenant_id` | 0 |

No se corrió `scripts/verify-tenant-migration.sql` completo en el hospedado como parte de este registro: conviene correrlo (es de solo lectura, termina con `rollback`) antes del despliegue del código.

## Lo que falta

**Riesgo vivo:** el hospedado ya tiene 0001–0042 aplicadas pero Vercel corre el código viejo. La 0041 retiró el fallback de `tenant_id`, así que los inserts del código viejo **fallan** hasta desplegar la rama. Opciones: desplegar la rama pronto o pausar el proyecto en Vercel.

Gates de deploy: correr `scripts/verify-tenant-migration.sql` contra el hospedado (`psql "$DATABASE_URL"`); configurar Auth a mano y crear el superadmin real con TOTP en la misma sesión; variables solo en Production; en Preview/staging probar 404 de host desconocido (`curl -sS -m 10 -o /dev/null -w '%{http_code} %{time_total}\n' -H "Host: inventado.miong.com.ar" <deployment>`, 404 rápido), `/admin` con `private, no-store` y `Vary` a través de la CDN (los Preview tienen `NODE_ENV=production` y `*.vercel.app` da 404/503: esperado).

El código desplegado en Vercel **sigue siendo el viejo**: la app en producción puede fallar contra el esquema nuevo (0041 retira el fallback y la 0035 cambió el email de Auth por alias) hasta que se despliegue la rama. **No usar el Instant Rollback** (ver `despliegue-fase-1.md`, sección "Fase 3").

- [ ] **Verificar HS256 con `tenant_service`** contra el PostgREST hospedado antes de poner `TENANT_DB_MODE=jwt` (`despliegue-fase-1.md`, "Plan A o plan B"). Hasta entonces, `filter`.
- [ ] **Config de Auth a mano** (`auth-config-hospedado.md`): registro abierto desactivado, rate limits de inicio de sesión por IP, rate limit de verificación MFA, TOTP (enroll y verify) activado, Confirm email desactivado. Verificar con los `curl` de ese runbook.
- [ ] **Crear el superadmin real** con `scripts/create-platform-admin.ts … --yes-hosted` y, en la misma sesión, abrir el enlace por el host de plataforma (`PLATFORM_HOST`), elegir contraseña, entrar por `/plataforma/login` y registrar el TOTP. Hoy hay 0 superadmins.
- [ ] **Variables en Vercel (Production):** `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET`, `TENANT_DB_MODE=filter`, `SUPABASE_JWT_SECRET` (solo si `jwt`), y `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` **solo en Production**. Sin `TENANT_HEADER_SECRET` la app responde 503. Además siguen pendientes `SITE_URL`, `RESEND_API_KEY` y `MAIL_FROM` de la Fase 2.
- [ ] **Desplegar el código de la rama** (la rama aún no se pusheó ni tiene PR).
- [ ] **DNS comodín** `*.miong.com.ar` y dominio de TGG (`dominios.md`).
- [ ] Respaldo programado (Supabase Free no tiene backups automáticos: `backup-restore.md`).

## Cuidados

- `.env.local` apunta a este proyecto: un `pnpm dev` sin overrides escribe en él. Los tests y los scripts de ensayo se niegan a correr contra una URL no local.
- No crear ninguna ONG nueva en este proyecto hasta la Fase 7.

## Fase 4 (migraciones 0043, 0044 y 0045)

**Estado hospedado F4: aplicadas 0043, 0044 y 0045 el 2026-12-04**, con respaldo previo de esquema y datos (fuera del repo) y `supabase db push --remote`. Verificado en solo lectura: `migration list` remota alineada hasta 0045, `tenant_branding` con 7 políticas, fila de TGG presente y `_platform` sin fila de marca (correcto). TGG todavía no tiene logo: hay que subir un PNG o JPEG en Ajustes → Marca después de desplegar el código.

| Migración | Qué hace | Estado en hospedado |
|---|---|---|
| 0043 | Permisos de `tenant_service` para dispensario, finanzas, expedientes, bandeja y convert | aplicada 2026-12-04 |
| 0044 | Tabla `tenant_branding` (con la fila de TGG sembrada) | aplicada 2026-12-04 |
| 0045 | Permisos de `tenant_service` sobre `tenant_branding` | aplicada 2026-12-04 |

**Orden respecto del código:** las tres van juntas, en ese orden, y en la misma ventana que el código de la Fase 4 (`despliegue-fase-1.md`, "Fase 4"). Aplicadas antes del deploy, no rompen el código de la Fase 3 (solo suman). **Pero el código que corre hoy en Vercel sigue siendo el viejo (anterior a la Fase 3)** y ya choca con 0035 y 0041: las migraciones de la Fase 4 no agravan eso, y tampoco lo arreglan.

**Después del deploy:** TGG tiene que **subir su logo PNG o JPEG** (hay copias en `docs/brand/tgg/`) desde **Ajustes → Marca**, entrando como Presidente. Hasta entonces se ve con el isotipo neutro y los PDF salen sin logo.

**Reversa:** primero el código, después `rollback-0045`, `rollback-0044` y `rollback-0043` (`tenancy-rollback.md`).

Los gates de deploy de la Fase 3 (verificar HS256 con `tenant_service`, config de Auth, superadmin real, variables de Producción, Preview/staging con DNS) siguen pendientes y están más arriba.

## Fase 5 (integraciones por ONG, medición y límites: 0046 y 0047)

**Estado hospedado F5: 0046 y 0047 aplicadas el 2026-12-05** (junto con la 0048, con respaldo previo de esquema y datos fuera del repo, `pgcrypto` verificado en `extensions` y `supabase db push --linked`). Antes del `db push`: respaldo y verificar que `pgcrypto` esté en el esquema `extensions` (la 0046 usa `extensions.gen_random_bytes`). Pasos y cutover de TGG en `integraciones-meta.md`.

| Migración | Qué hace | Estado en hospedado |
|---|---|---|
| 0046 | Tabla `tenant_integrations` (credenciales de Meta cifradas por ONG, clave de webhook) | aplicada 2026-12-05 |
| 0047 | `tenant_usage_daily`, `tenant_limits` y `usage_bump` (medición y límites por ONG) | aplicada 2026-12-05 |

Las dos solo suman. Variables nuevas en Vercel antes del deploy: `INTEGRATIONS_KEK_1` e `INTEGRATIONS_KEK_CURRENT`. Las variables de Meta salen recién al final del cutover.

El ensayo de reversa 0047→0026 se corrió en local el 2026-12-05 (esquema idéntico a 0025). Lo que **no** se hizo todavía: cargar `INTEGRATIONS_KEK_*` en Vercel y migrar la integración de TGG (`integraciones-meta.md`).

## Fase 6 (plataforma: 0048)

**Estado hospedado F6: 0048 aplicada el 2026-12-05** (0046, 0047 y 0048 en una sola ventana; `migration list` remota alineada hasta 0048 y objetos nuevos verificados en un dump). **Falta** correr `scripts/verify-tenant-migration.sql` con `RESULTADO: PASS` (incluye el chequeo 10d) contra el hospedado.

| Migración | Qué hace | Estado en hospedado |
|---|---|---|
| 0048 | `plans`, `platform_audit_log`, `platform_alerts`, soporte, columnas de estado y retención de `tenants`, `set_tenant_status`, `purge_tenant_rows`, bucket privado `platform-exports` | aplicada 2026-12-05 |

Antes de depender del cron de purga: **confirmar que `postgres` puede borrar `auth.users` desde `purge_tenant_rows`** (probado solo en local), con una ONG de prueba cancelada y vencida. Variables nuevas en Production: `VERCEL_API_TOKEN` y `VERCEL_PROJECT_ID` (dominios propios al purgar), `CRON_SECRET`. Reversa: `rollback-0048` (borra el audit log; ver `tenancy-rollback.md`). Operación: `plataforma.md`.

## Fase 7 (cupos, alertas atómicas y saldos: 0049 y 0050)

**Estado hospedado F7: 0049 y 0050 aplicadas el 2026-12-05** (con respaldo previo de esquema y datos fuera del repo; `migration list` remota alineada hasta 0050 y funciones nuevas verificadas en un dump). Falta correr `scripts/verify-tenant-migration.sql` contra el hospedado. Solo suman (el código viejo sigue andando con ellas aplicadas). Antes del `db push`: respaldo de esquema y datos. Después: correr `scripts/verify-tenant-migration.sql` con `RESULTADO: PASS` (incluye 10e).

| Migración | Qué agrega | Estado |
|---|---|---|
| 0049 | `staff_max`, `members_max`, `storage_mb` en `plans` y `tenant_limits`; `quota_usage` y `raise_platform_alert` (solo service_role) | aplicada 2026-12-05 |
| 0050 | `finance_account_balances()` (security invoker; saldos por caja en SQL) | aplicada 2026-12-05 |

Reversa: `rollback-0050` y `rollback-0049` (`tenancy-rollback.md`). Ensayo de reversa 0050→0026 corrido en local el 2026-12-05 (PASS).

**Orden de despliegue de la F7 (el detalle y las casillas están en `checklist-produccion.md`):**

1. Respaldo de esquema y datos fuera del repo.
2. Confirmar que 0046, 0047 y 0048 siguen aplicadas (`supabase migration list`) y aplicar **0049 y luego 0050** con `supabase db push --linked`.
3. `scripts/verify-tenant-migration.sql` con `RESULTADO: PASS` (10b a 10e) y, en la misma ventana, verificar que `select count(*) from tenants where id not in (TGG, plataforma)` da 0.
4. Confirmar el borrado de `auth.users` desde `purge_tenant_rows` con una ONG de prueba cancelada y vencida.
5. Recién después, variables de Production, cutover de TGG (fila de `tenant_integrations` antes del deploy, retiro de la cuña después) y deploy del código.

Como las dos migraciones solo suman, el código viejo sigue funcionando con ellas aplicadas; no hay urgencia de aplicarlas antes del deploy, pero el código nuevo las exige.

## Verificación de integridad en el hospedado (2026-12-05)

`scripts/verify-tenant-migration.sql` se corrió contra el hospedado en 0050, con la transacción de solo lectura: **`RESULTADO: PASS (0 FAIL)`**. Cubre unicidades por ONG, 47 de 47 claves foráneas compuestas, RLS forzada, storage sin objetos sin prefijo, aislamiento de `tenant_service` y los controles de 0046 a 0050. Conteos de referencia: 11 contactos, 5 leads, 1 socio, 52 mensajes, 2 perfiles y 2 `tenant_users`. Pendientes de esta lista: la prueba de borrado de `auth.users` por la purga y el resto de los gates de deploy.
