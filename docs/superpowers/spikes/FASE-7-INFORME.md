# Fase 7 — Informe de salida (2026-12-05)

Rama `feat/miong-fase-0` (la misma de las Fases 0 a 6: un solo PR final). Base de la fase: `fe4576f` (plan de la F7, sobre la F6 cerrada). Implementación de `16fa299` (Task 1) a `323f927` (Task 10), más los commits de salida de la Task 12. Rango: `git log fe4576f..HEAD`. Todo el código corrió contra Supabase local. **No se hizo push ni hay PR.** Las migraciones 0049 y 0050 **NO están aplicadas** en el hospedado (0046 a 0048 sí, desde el 2026-12-05).

Este informe está pensado para bastarse solo: los ledgers de trabajo (`.superpowers/sdd/…`) están ignorados por git y se pierden con un `git clean`.

## En una línea

MiONG ya **aplica los cupos** de staff, socios y almacenamiento por plan, **verifica contra Graph la propiedad de los ids públicos de Meta** antes de guardarlos (el gate de seguridad del piloto), marca una integración en error solo ante fallos de credencial, tiene alertas atómicas con chequeo de PII, exportación por partes con CSV a salvo de inyección de fórmulas, saldos de caja por SQL, marca más robusta, un script de prueba de carga con N ONG, runbooks de incidente, restore y rotación, checklist de pentest y borradores legales. Falta lo humano: aplicar 0049 y 0050, pentest, firma legal y el piloto.

## Qué se hizo, por tarea y commit

| Tarea | Commit(s) | Qué quedó |
|---|---|---|
| T1 | `16fa299`, `285db68` | Migraciones 0049 (`staff_max`, `members_max`, `storage_mb` en `plans` y `tenant_limits`; `quota_usage`; `raise_platform_alert` atómica, solo `service_role`) y 0050 (`finance_account_balances()`, security invoker). El fix `285db68`: el cupo de almacenamiento no cuenta `platform-exports` |
| T2 | `894a8da` | Cupos aplicados: `assertQuota` y `getQuotaSummary` (staff = perfiles activos con rol distinto de paciente; socios = `members.status = 'activo'`; almacenamiento = suma de `storage.objects` por prefijo) en altas, invitaciones, reactivaciones y subidas |
| T3 | `a592b47`, `f102223` | Cupos editables en el panel de plataforma y aviso a la ONG; mensaje al reactivar un socio sin cupo, tests de rutas y tope int4 |
| T4 | `16d1dec`, `2908d2f` | Propiedad de ids de Meta por Graph (`phone_number_id`, `page_id`, `ig_user_id`, `waba`) con el token de la ONG; guardado de integraciones atómico y sin carrera; verificación por tipo y mezcla de identificadores sin pérdida |
| T5 | `8626048` | `isCredentialFailure`: la integración pasa a error solo ante 401/403 o códigos de Graph 190, 10 y 200; scripts de migración y rotación más estrictos; `no-env.test.ts` más duro |
| T6 | `bc80d8b` | `raiseAlert` atómico por RPC, PII en los `reason`, auditoría de soporte una fila por acceso y minuto |
| T7 | `f210ac6`, `1bbc8dd` | Huérfanos de Auth tras un alta cortada, rotación de ONG en `limpiar-borradores` y `inactividad`, TTL de ONG inactivas en `hostCache`; ola de fixes de la review de G2 (parseo del script de superadmin, error de credenciales en `instagram-sync`, PII, rotación, huérfanos) |
| T8 | `3fbb928` | Exportación por partes de hasta 100 MB (tope total 5 GB, en streaming), saldos por SQL en `getCaja` y minors de dominios de la F3 |
| T9 | `96468ba`, `f537110` | Logos decodificados con `sharp`, `fixPalette`, contraste, tope de cuerpo en webhooks. `f537110` revierte la admisión de primarios claros: la UI usa texto blanco, queda diferido |
| T10 | `323f927` | Runbooks `incidente-aislamiento`, `restore-por-ong`, `rotacion-claves`, `pentest-checklist` y borradores `docs/legal/DPA-encargado-BORRADOR.md` y `registro-bases-BORRADOR.md` |
| T11 | `088d2f5` | `scripts/loadtest-ong.ts` (N ONG, mezcla público/admin/webhook, verificación de aislamiento, limpieza al final), `src/lib/loadtest/plan.ts` y runbook `prueba-de-carga.md` |
| T12 | `1cfcfd2`, `6964ba5`, `c6e0a6b` y el commit de docs | Neutralización de fórmulas en el CSV de exportación; `scripts/loadtest-ong.ts` a la lista blanca de `service_role`; tests de base al día; gates, informe, checklist de producción, checkpoint, spec §27 y estado del hospedado |

## Revisiones

- **T1** (opus): APPROVE WITH FIXES, 0 Critical, 1 Important (el cupo de almacenamiento contaba `platform-exports`) → `285db68`, sin re-review.
- **G1 = T2 + T3** (sonnet): 0 Critical, 3 Important → corregidos en `f102223` sin re-review; un falso positivo de `usage-scan.test.ts` se arregló en el test.
- **T4** (opus): 0 Critical, 2 Important → corregidos en `2908d2f` sin re-review.
- **G2 = T5 + T6 + T7** (sonnet): 1 Critical y 6 Important → un commit de fixes (`1bbc8dd`), sin re-review.
- **T8, T9, T10 y T11:** sin review individual por plan (decisión de economía de tokens del usuario).
- Falta la **review final de rama con opus** (una sola ola de fixes, solo Critical e Important), con foco en T1, T2 y T4 y en que ningún cupo ni verificación se pueda saltar.

## Migraciones nuevas (0049 y 0050)

| Migración | Qué hace | Reversa | Estado en hospedado |
|---|---|---|---|
| 0049 `quotas_and_alerts` | Columnas de cupos en `plans` y `tenant_limits`; `quota_usage`; `raise_platform_alert` | `rollback-0049` en `tenancy-rollback.md` | **PENDIENTE** |
| 0050 `finance_balances` | `finance_account_balances()` (security invoker, `execute` para `authenticated` y `tenant_service`, no para `anon`) | `rollback-0050` | **PENDIENTE** |

Las dos solo suman: el código viejo sigue andando con ellas aplicadas. Antes del `db push`: respaldo y, después, `scripts/verify-tenant-migration.sql` con `RESULTADO: PASS` (chequeo 10e). El orden de despliegue completo está en `docs/runbooks/checklist-produccion.md` y en `estado-hospedado.md`.

## Cifras de los gates (reales, 2026-12-05, sobre HEAD tras el último fix)

| Gate | Resultado |
|---|---|
| `pnpm db:reset` | OK (0001 a 0050) |
| `pnpm test` | **2798 tests, 235 archivos, verde** (la primera corrida falló 2: `allowlist.test.ts` por `scripts/loadtest-ong.ts`; corregido en `6964ba5`) |
| `pnpm test:db` | **1291 tests, 42 archivos.** La corrida completa dio 3 fallos (1288 verdes), los tres tests desactualizados respecto del código de la F7 (ver abajo); corregidos y re-corridos solos junto con `performance.db`: 68/68 verde. `performance.db` "agenda del día" no flaqueó esta vez |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores, 51 warnings (mocks con `_args` y similares) |
| `pnpm e2e:f3` | `jwt` 56/56 y `filter` 56/56 |
| `next build` (`NEXT_DIST_DIR=.next-f7-build`, Supabase local, centinelas para `TENANT_HEADER_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `INTEGRATIONS_KEK_1`, `VERCEL_API_TOKEN`, `TENANT_DB_MODE=filter`) | Verde, 13/13 páginas: 3 estáticas y 65 dinámicas |
| `grep -rlF` del bundle del navegador (`.next-f7-build/static`) | **0 archivos** para `INTEGRATIONS_KEK`, `tenant_integrations`, `secrets_encrypted`, `platform_audit_log`, `purge_tenant_rows`, `set_tenant_status`, `quota_usage`, `raise_platform_alert`, `finance_account_balances`, `SUPABASE_SERVICE_ROLE_KEY`, `TENANT_HEADER_SECRET` y los tres centinelas. Directorio borrado y `tsconfig.json` restaurado |
| `scripts/verify-cache-headers.sh` | exit 0, 30/30 OK, 0 FAIL |
| `rollback-tenancy-rehearsal.sh rehearsal --yes-local` (0050 → 0026) | PASS: esquema tras la reversa idéntico a 0025, al reaplicar idéntico, conteos y md5 de los respaldos idénticos (30 y 44 tablas) |

### Hallazgos de los gates (corregidos)

1. `allowlist.test.ts` rechazaba `scripts/loadtest-ong.ts`, que usa la clave de servicio: se agregó a la lista blanca (`allowlist.ts`, con su razón) y a las claves permitidas del script de CLI.
2. `functions.db.test.ts` esperaba que `tenant_service` solo ejecutara `current_tenant_id` y `tenant_is_active`; desde la 0050 ejecuta también `finance_account_balances()` a propósito (es la ruta de `getCaja` con `getTenantDb`).
3. `platform-roles.db.test.ts` esperaba `value.url`; desde la T8 la exportación devuelve `urls` (una por parte).
4. `support.db.test.ts` esperaba una fila de auditoría por lectura; desde la T6 es una por acceso y minuto (el test ahora acepta 1 o 2 si cruza el cambio de minuto).
5. **Ensayo de reversa, un error de `pg_restore` en `pre` y en `post`:** `schema "public" already exists` al ejecutar `CREATE SCHEMA public;`. Es **benigno**: el restore se hace sobre una base nueva creada desde la plantilla, que ya trae `public`; no se omite ningún objeto y el propio script compara después conteos y md5 de todas las tablas (idénticos). Aparece igual antes y después de las migraciones nuevas.

## Rulings de la fase (ledger)

- **Cupos:** staff = perfiles activos con rol distinto de paciente; socios = `members.status = 'activo'`; almacenamiento = suma de `storage.objects` por prefijo de ONG, sin contar `platform-exports`; un solo `hard_block` por ONG. Por defecto razonable y reversible; costo si se equivocó: una migración nueva.
- **Meta (T4):** guardar ids públicos exige un `graphToken` (sin token no se guarda); la propiedad de la verificación es el gate de seguridad del piloto. El `waba` se verifica solo por `/{waba}/phone_numbers` con 200 (sin `debug_token` por token en la URL). Los ids guardados antes de la F7 **no están verificados**: es un gate de runbook (`integraciones-meta.md`). Re-verificar en la rotación de token queda diferido.
- **Exportación:** ZIPs de hasta 100 MB, tope total de 5 GB, sin armar todo en memoria (del plan).
- **Política de costo:** opus solo en T1, T4 y la review final; el resto sonnet con review por grupo.
- **Rotación de `limpiar-borradores`:** paso de 10 ONG por día sin cursor persistido; cobertura de `ceil(N/10)` días si caben al menos 10 ONG por corrida. Documentado.
- **`fixPalette`:** no admite primarios claros mientras la UI use texto blanco; diferido hasta que los componentes elijan el color de texto.
- **CSV de exportación (T12):** los textos que empiezan con `=`, `+`, `-`, `@`, tab o CR salen con un apóstrofo inicial; los números reales (tipo `number` o `numeric` plano como `-12.50`) no se tocan. Costo asumido: `+54 11…` sale como `'+54 11…` y al reimportar hay que quitar el apóstrofo. Está anotado en el ítem 7.4 de `pentest-checklist.md`.

## Riesgos aceptados

- **Cupos y Meta no probados en el hospedado:** todo corrió en local. La verificación contra Graph se probó con un Graph simulado.
- **Restore por ONG es manual y no está ensayado**, y no hay respaldo de buckets (`restore-por-ong.md`, `backup-restore.md`).
- **Los textos legales son borradores** sin firma de asesor; `auth.audit_log_entries` conserva emails tras la purga (declarado en el DPA borrador).
- **La invalidación de cachés entre instancias sigue siendo por TTL corto** (10 a 30 s); la RLS corta los datos al instante.
- **La rotación de crons por ONG** tiene huecos si caben menos de 10 ONG por corrida.
- **`auth_orphans` solo alerta** (lee a lo sumo 20 000 usuarios); el memo de `raiseTenantAlert` tiene TTL de 1 minuto.
- **El ensayo de reversa deja la base local en 0050 con datos de ensayo:** correr `pnpm db:reset` después (ya hecho al cerrar esta tarea).
- **Los diferidos de bajo riesgo** de la tabla "Fuera de alcance" del plan (logos huérfanos, `no-literals` sobre `.md`/`.json`, superadmin sin factor, carrera del throttle MFA, flood de hosts desconocidos, firma v2 con timestamp, test de carrera de dominios inestable, tipar helpers `Pick<TenantDb,"from">`, regla de auditoría para `revalidatePath`) siguen abiertos; el pentest humano puede reabrirlos.
- **Minors que exigen editar migraciones aplicadas** (`allowed_mime_types` de bucket, rol más estrecho del sitio público, expiry de dominios sin `updated_at`): prohibido editar 0001–0048; van a una 0051 o posterior.

## Qué NO se probó

- **Graph real:** ni la verificación de propiedad de ids, ni el envío, ni `instagram-sync` (la medición de `limite-ong-por-minuto.md` es una simulación).
- **El piloto con una ONG real.**
- **Pentest manual** (solo existe la checklist) y revisión adversarial independiente.
- **Prueba de carga en el hospedado o con CDN:** la corrida local (5 ONG, 5 rps x 10 s: p50 113 ms, p95 128 ms, p99 139 ms, 0 % de error, 0 cruces; con 20 rps contra `next dev` se saturó, p95 9250 ms, 0 cruces) no es una prueba de capacidad. Hay que correrla contra `next start` y con N real.
- **Pruebas visuales** del panel de plataforma, de Ajustes → Soporte, Marca e Integraciones y de la página de ONG suspendida en un navegador real.
- **Restore por ONG** (ni siquiera sobre datos de ensayo).
- Envío real de correo (Resend), Vercel real al quitar dominios, MFA con clic humano, y el borrado de `auth.users` desde `purge_tenant_rows` en el hospedado.
- T8 a T11 no tuvieron review individual; las cubrirá la review final.

## Criterios de salida (spec §13, Fase 7)

- Cupos aplicados y visibles: cumplido en local (T1 a T3), pendiente de 0049 en hospedado.
- Propiedad de ids de Meta verificada al guardar: cumplido en local (T4); los ids anteriores a la F7 requieren el gate de runbook.
- Endurecimiento de los diferidos de las Fases 1 a 6: cumplido salvo lo listado como riesgo.
- Piloto con una segunda ONG real: **no hecho; es un paso humano** con su checklist (`docs/runbooks/checklist-produccion.md`) y su criterio de aborto (suspender y exportar).
- Falta la review final de rama con opus y su ola de fixes.
