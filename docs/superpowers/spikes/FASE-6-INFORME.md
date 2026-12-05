# Fase 6 — Informe de salida (2026-12-05)

Rama `feat/miong-fase-0` (la misma de las Fases 0 a 5: un solo PR final). Base de la fase: `4e64767` (plan de la F6, sobre la F5 cerrada). Implementación de `79a9ff6` (Task 1) a `4695f53` (Task 9), más el commit de salida (Task 10). Rango: `git log 4e64767..HEAD`. Todo el código corrió contra Supabase local. **No se hizo push ni hay PR.** La migración 0048 **NO está aplicada** en el hospedado, y tampoco 0046 y 0047 de la F5.

Este informe está pensado para bastarse solo: los ledgers de trabajo (`.superpowers/sdd/…`) están ignorados por git y se pierden con un `git clean`.

## En una línea

MiONG ya tiene **panel de plataforma** (superadmin con MFA, roles `owner`/`support`/`readonly`): alta de ONG idempotente con valores neutros y primer Presidente, planes y límites, suspensión y reactivación que cortan todo (página 503 con la marca de la ONG y bloqueo de sesiones), cancelación con retención de 90 días, **exportación previa** y **purga verificable** por cron, soporte de solo lectura habilitado por la ONG y con vencimiento, auditoría de solo agregar y alertas persistentes con deduplicación.

## Qué se hizo, por tarea y commit

| Tarea | Commit(s) | Qué quedó |
|---|---|---|
| T1 | `79a9ff6` | Migración 0048: `plans`, `platform_audit_log` (solo agregar: trigger por fila y por sentencia), `platform_alerts`, `support_settings`/`support_grants`, columnas nuevas de `tenants` (plan, razón de estado, `purge_after`, `purged_at`, `last_inactivity_run_at`), `set_tenant_status` (máquina de estados con `invalid_transition`), `purge_tenant_rows` (conteos de las 41 tablas) y bucket privado `platform-exports`. Guardias, matriz de aislamiento y verify 10d |
| T2 | `e80138e` | `src/lib/platform/`: capacidades por rol (`capability-table.ts`, `capabilities.ts`), detector de PII compartido, `audit.ts`, `alerts.ts`, `admin.ts` (`changeTenantStatus`, `assignPlan`, límites, planes) e `invalidate.ts` (`invalidateTenantCaches`) |
| T3 | `ff7560b` | `provisionTenant` idempotente y reanudable (marca `alta:<hash>` en `status_reason`), `neutral-defaults.ts` (marca, textos y portada sin datos de TGG, fila de `tenant_branding`), primer Presidente por el cliente de plataforma |
| T4 | `4c6194e`, `ffc73b0` | Exportación (ZIP con CSV por tabla y archivos de los 5 buckets, URL firmada de 24 h), purga (`purgeTenant`) y cron `/api/cron/purga` (`0 5 * * *`); Auth se borra dentro de `purge_tenant_rows` |
| T5 | `bcb449c` | Panel `/plataforma/(panel)`: lista con filtro, alta, detalle de ONG (consumo, integraciones, dominios, controles, auditoría), planes, alertas y auditoría paginada; 8 acciones; `resyncTenantBans` |
| T6 | `b9d7897` | Soporte de solo lectura: la ONG habilita (Ajustes → Soporte, solo Presidente), el superadmin pide un acceso de hasta 60 min con motivo, ve un diagnóstico sin datos de negocio; cada lectura se audita antes de devolver |
| T7 | `51914a0`, `44e6690` | ONG suspendida o cancelada: 503 `no-store` con `Vary: Host` y página `/acceso-denegado/servicio-no-disponible` con la marca de la ONG (nunca responde 500), aviso por mail sin motivo; test de RLS con sesión suspendida |
| T8 | `51478fa` | `raiseTenantAlert` (nunca lanza, dedupe `tipo:ONG:día[:scope]`), alertas en webhook (mismatch, firma inválida), uso (soft/hard), integración ilegible y sesión cruzada; `limpiar-borradores` devuelve `skipped`; `inactividad` rota por `last_inactivity_run_at` |
| T9 | `4695f53` | Arnés con superadmin real y TOTP en aal2 (`h.platformAdmin(role)`), `platform-roles.db.test.ts` (matriz rol × acción, 17 tests), E2E `lifecycle.e2e.ts` (alta, invitación, suspensión, reactivación, cancelación y cron) |
| T10 | commit de salida | Este informe, runbook `plataforma.md`, checkpoint con handoff a la Fase 7, sección 26 de la spec, memoria |

## Revisiones

- **T1** (opus): APPROVE, 0 Critical y 0 Important; 4 minors (M1 a M4) se aplicaron en T4 (el GUC solo no alcanza para saltar los guardianes, inmutabilidad solo para `postgres`, recuento tras el loop, audit log con `select, insert`).
- **G2 = T2 + T3** (opus): 0 Critical, 4 Important (fallo de auditoría saltaba el bloqueo en Auth; bloqueo sin paginación ni alerta; portada neutra caía a las fotos de TGG; tests que pasaban sin la protección) → un ciclo de fixes (`70bce01`), re-review ADDRESSED.
- **T4** (opus): APPROVE WITH FIXES, 3 Important (purga podía borrar a un administrador de plataforma; exportación en memoria sin tope; fallo de la purga solo logueado y rutas de Storage con espacios o acentos) → corregidos en `ffc73b0` sin re-review.
- **T5, T6 y T8:** sin review individual (decisión de economía de tokens del usuario); las cubren el arnés de la T9 y la review final.
- **T7** (sonnet): APROBADA, 2 Important (la página suspendida nunca debe dar 500; test de RLS con sesión suspendida) → corregidos en `44e6690` sin re-review.
- Falta la **review final de rama con opus** (una sola ola de fixes, solo Critical e Important).

## Migración nueva (0048)

| Migración | Qué hace | Reversa | Estado en hospedado |
|---|---|---|---|
| 0048 `platform_core` | Ver T1. Se **editó en el lugar** durante la fase (endurecimiento de T4, `last_inactivity_run_at` de T8), porque nunca estuvo aplicada a una base compartida; costo de equivocarse: `pnpm db:reset` local | `rollback-0048` en `tenancy-rollback.md` (devuelve `guard_last_presidente` y `finance_movements_immutable` a su definición anterior, borra funciones, tablas, columnas y el bucket) | **PENDIENTE** (junto con 0046 y 0047) |

Cuidados: la reversa **borra `platform_audit_log` completo** (queda documentado). `purge_tenant_rows` es `security definer` dueña de `postgres`; los guardianes de inmutabilidad (finance, stock, compras) y `guard_last_presidente` solo la dejan pasar si el GUC `app.tenant_purge` está activo, el rol es `postgres` y la ONG está `cancelled` con `purge_after` vencido.

## Cifras de los gates (reales, al cierre de la T9)

| Gate | Resultado |
|---|---|
| `pnpm test` | 2609 tests, 223 archivos, verde |
| `pnpm test:db` | 1271 tests; la corrida completa fue 38 de 39 archivos verdes y el que falló era `cron-claim` (a su mock le faltaba `markInactivityRun` de la T8); corregido y re-corrido solo: 2/2 verde |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores, 48 warnings (en su mayoría `_args` de mocks) |
| `pnpm e2e:f3` | `jwt` 56/56 y `filter` 56/56 |

Evolución de `pnpm test` dentro de la fase: 2408 (T1), 2499 (G2), 2520 (T4), 2609 (T9). **No se re-corrieron en la T10** (tarea solo de documentación): `next build` real con `grep` del bundle del navegador (`INTEGRATIONS_KEK`, `tenant_integrations`, `secrets_encrypted`, `platform_audit_log`, `purge_tenant_rows`, `set_tenant_status`), `verify-cache-headers.sh` y el ensayo de reversa 0048→0026 (`rollback-tenancy-rehearsal.sh rehearsal --yes-local`). Quedan para la review final o el pre-deploy.

### Hallazgos de los gates y de la T9 (corregidos)

1. **Bug real, hallado por el E2E:** `hostCache` era una copia por bundle de Next, así que suspender desde una Server Action no invalidaba la caché del proxy y el host suspendido respondía 500 (`TenantInactiveError`) hasta 30 s. Ahora `hostCache` cuelga de `globalThis` (con test).
2. Los E2E viejos de F3 (`routing`, `session`) esperaban 404 para la ONG suspendida C; desde la T7 es 503. Actualizados.
3. El mock de `cron-claim.db.test` no tenía `markInactivityRun`.
4. Las primeras corridas completas de la T1 destaparon `tenant-db` y `storage` (la FK `tenants.plan_id` y el bucket de plataforma en las matrices); corregidos.

## Rulings de la fase (ledger)

- **Bucket `platform-exports` en la 0048:** se crea ahí (una sola migración); la T4 solo lo usa. Privado y sin políticas: nadie salvo `service_role` ve objetos.
- **`invalidateTenantCaches(tenantId)` único:** lo usan T2 (cambios de estado y alta) y T7 (proxy).
- **Compensaciones del alta = reanudar, no deshacer:** `provisionTenant` es reintentable en estado `provisioning`; deshacer dejaría usuarios de Auth huérfanos. La reanudación se identifica por la marca `alta:<sha256(slug+email)[:32]>` en `tenants.status_reason`.
- **Revocar sesiones = `ban_duration` (876000 h)** a todos los `tenant_users` al suspender o cancelar, porque GoTrue admin solo ofrece `signOut(jwt)`; al reactivar se quita el ban salvo a quienes tienen `disabled_at`. Los access tokens vivos los corta `tenant_is_active`. `resyncTenantBans` es idempotente y lo dispara la alerta `auth.ban_sync`.
- **Auth se borra dentro de `purge_tenant_rows` (desviación del brief):** borrar por GoTrue antes chocaba con `guard_last_presidente` (`profiles.id → auth.users on delete cascade`, sin flag de purga posible desde GoTrue) y después de la purga ya no queda `tenant_users` para listar. La función anota los usuarios de Auth y los borra en la misma transacción.
- **Purga atómica y reintentable:** tras el loop se recuenta cada tabla; si queda algo, `purge_incomplete` revierte todo y no fija `purged_at`. Si algún usuario a borrar está en `platform_admins`, `purge_admin_user` aborta antes de borrar nada. El orden fuera de SQL: verificar, dominios custom (proveedor), integraciones, Storage por prefijo en 6 buckets, `purge_tenant_rows`, auditoría con actor `system`.
- **Auditoría y alertas sin FK:** sobreviven a la purga; el `service_role` no puede actualizar ni borrar el audit log (revoke explícito, porque los privilegios por defecto de Supabase le daban todo).
- **Soporte es diagnóstico, no sesión:** nunca hay sesión de superadmin dentro de una ONG (§7.4). El diagnóstico (`DIAGNOSTICS_KEYS`, conteos de `SUPPORT_COUNT_TABLES`) no incluye registros de negocio; auditar antes de devolver, y fallar cerrado.
- **Página de servicio no disponible bajo `/acceso-denegado/`:** el layout `(public)` usa `getTenantDb` (rechaza ONG inactivas) y un primer segmento nuevo exigiría tocar slugs reservados de la 0038 (ya aplicada en hospedado).
- **Alertas de la T8:** `platform_alerts` queda fuera del fingerprint del arnés (telemetría legítima de requests hostiles).
- **Cupos de staff, socios y almacenamiento, lectura de registros de negocio por soporte y cobro (P1):** fuera de la F6, van a F7.

## Riesgos aceptados

- **La purga de Auth dentro de SQL está probada solo en local.** Que `postgres` pueda borrar `auth.users` desde una función `security definer` hay que **confirmarlo en el hospedado** (en una ONG de prueba cancelada y vencida, antes de depender del cron). Si no puede, la purga falla cerrada con `purge_incomplete` o error, sin borrar nada.
- **`auth.audit_log_entries` (GoTrue) conserva emails** de usuarios purgados; la purga no lo toca.
- **La exportación se arma en memoria** con tope de ~200 MB (`export_too_large`) y corre dentro de `maxDuration` (300 en la página de la ONG): una ONG grande no se exporta por el panel.
- **La invalidación es por proceso:** las otras instancias de Vercel tardan 10 a 30 s en enterarse (TTL). La RLS (`tenant_is_active`) corta los datos al instante; lo que tarda es el 503 de la UI.
- **`raiseAlert` no es atómico** (lectura más update optimista, hasta 4 reintentos y luego `alert_failed`); arreglarlo requiere RPC y migración. El memo por proceso de `raiseTenantAlert` hace que una alerta resuelta el mismo día no reabra hasta reiniciar o hasta el día siguiente.
- **Los campos de motivo (`reason`) no se revisan contra PII**, y el detector de PII del `meta` es una lista corta de patrones.
- **Huérfanos de Auth si el proceso muere durante el alta:** el reintento reanuda por la marca, pero un usuario creado y nunca reclamado queda hasta el reintento.
- **`limpiar-borradores` no rota ONG:** reporta `skipped`, pero con más ONG que presupuesto las últimas por id se saltean siempre.
- **La portada de una ONG nueva usa una imagen neutra** (`public/landing/neutral.webp`, degradé de 776 B), no fotos propias; la ONG sube las suyas desde el admin.
- **La marca `alta:<hash>` en `status_reason`** queda visible hasta un cambio de estado posterior (se oculta en `getTenantDetail`); el hash es de baja entropía (slug + email).
- **Los casos IDOR de tipo `platform` solo validan la razón** (`idor-cases.ts`): la cobertura real es `platform-roles.db.test.ts` y los tests unitarios de cada acción.
- **La página de soporte de plataforma audita una lectura por render** del diagnóstico (refrescar es otra lectura).
- **`set_config('app.tenant_purge')`** es manipulable por quien ya tiene SQL directo como dueño de la función; los guardianes lo combinan con rol y estado de la ONG, pero no se puede discriminar mejor.
- **Las ONG de prueba del E2E** (`ciclo-*`, `pr-*`) se limpian en `afterAll`; una corrida abortada puede dejarlas.

## Diferidos, por destino

- **Antes de producción (del usuario o del controlador):** aplicar 0046, 0047 y 0048 al hospedado en ese orden (respaldo antes, `scripts/verify-tenant-migration.sql` con `RESULTADO: PASS`); confirmar la purga de Auth en el hospedado; cargar `VERCEL_API_TOKEN` y `VERCEL_PROJECT_ID` (y `VERCEL_TEAM_ID` si aplica) en Production, o la purga de una ONG con dominios propios falla cerrada y reintenta; crear el superadmin real (`scripts/create-platform-admin.ts`); `RESEND_API_KEY` y `MAIL_FROM` para los avisos y las invitaciones.
- **F7 (endurecimiento, antes del piloto):**
  - Gates del piloto: verificar la propiedad de los ids públicos de Meta contra Graph al guardar (hallazgo I1 de la F5), cupos de staff, socios y almacenamiento (§11.2), lectura de soporte de registros de negocio (si se decide ofrecerla), cobro P1.
  - `raiseAlert` atómico (RPC), chequeo de PII en `reason`, huérfanos de Auth en el alta, `setUserActive`, `hostCache.invalidateTenant` que limpie las entradas negativas, rotación de ONG en `limpiar-borradores`, exportación en streaming o por partes, `getCaja` con suma SQL, minors de dominios de la F3, y los diferidos de la F5 que ya apuntaban a F7 (ver `FASE-5-INFORME.md`).
  - Pruebas visuales del panel y de la página de servicio no disponible en un navegador real.
- **Externo:** modelo de app de Meta por ONG (§15), SVG de MiONG (P8), proveedor de cobro (P1), revisión legal (P6).

## Qué NO se probó

- Envío real de correo (Resend): solo el mailer en memoria.
- Vercel real al quitar dominios en la purga: solo un proveedor simulado.
- Storage hospedado: solo el local.
- MFA en un navegador real: el arnés enrola y verifica un TOTP real contra GoTrue local, pero no hubo clic humano.
- Purga sobre datos reales: solo sobre ONG de prueba sembradas (B y TGG intactos por conteos y hashes).
- Borrado de `auth.users` desde la función en el hospedado (ver riesgos).
- Pruebas visuales del panel, de Ajustes → Soporte y de la página de ONG suspendida.
- T5, T6 y T8 no tuvieron review individual.

## Criterios de salida (spec §13, Fase 6)

- Alta de ONG de punta a punta, en minutos y sin tocar la base: cumplido (T3, T5; E2E `lifecycle.e2e.ts`).
- Suspender corta todo: cumplido (T2, T7; 503 inmediato en el proceso que suspende, RLS al instante, sesiones bloqueadas, E2E).
- Purga verificable: cumplido (T1, T4; conteos de las 41 tablas, B y TGG con los mismos conteos y hashes, auditoría y constancia que sobreviven, repetir devuelve `not_purgeable`).
- Falta: la review final de rama con opus y su ola de fixes.
