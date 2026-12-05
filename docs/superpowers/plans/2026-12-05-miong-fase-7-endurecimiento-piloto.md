# MiONG Fase 7 — Endurecimiento y preparación del piloto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar MiONG listo para abrir una segunda ONG real: cupos de staff, socios y almacenamiento aplicados, propiedad de los ids de Meta verificada al guardar, los diferidos de las Fases 3 a 6 cerrados o descartados con motivo, y los entregables de endurecimiento (runbooks, checklist de pentest, prueba de carga, borradores legales, checklist de salida con go/no-go) escritos para que un humano haga el piloto.

**Architecture:** Los cupos extienden `plans` y `tenant_limits` (migración 0049, sin tocar migraciones aplicadas) y se evalúan en un único módulo `src/lib/usage/quotas.ts` que llaman los tres puntos de escritura (alta de usuario de staff, alta de socio, `TenantStorage.upload`); el panel de plataforma los edita. La verificación de Meta es un paso previo a `saveIntegration`, que además pasa a escribir con concurrencia optimista. El resto son correcciones focalizadas por archivo y documentos. **No hay cobro (P1 fuera de esta rama).**

**Tech Stack:** Next.js (versión con cambios de ruptura: leer `node_modules/next/dist/docs/` antes de tocar rutas o actions), Supabase/Postgres local, Vitest (`pnpm test`, `pnpm test:db`), `sharp` (nueva dependencia, solo Task 9), `tsx` para scripts.

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§11.2, §13 Fase 7, §15 P1–P10, §22, §24–26). Entradas: `docs/superpowers/CHECKPOINT-miong.md` ("Primeros pasos de la Fase 7" y diferidos), `FASE-6-INFORME.md`, `FASE-5-INFORME.md`, `FASE-4-INFORME.md`.

## Decisiones vigentes de este plan (binding; vienen del usuario)

- **Sin cobro:** F7 aplica los límites y los planes, no cobra (P1 queda fuera de la rama).
- **Soporte = solo diagnóstico:** no se agrega lectura de registros de negocio (decisión del punto 3 del gate del piloto: cerrada en "no").
- **Revisión adversarial independiente, pentest manual y piloto real NO los hacen agentes.** F7 entrega runbooks, checklist de pentest, script de carga, borradores legales marcados para el asesor y un checklist de salida con go/no-go; el piloto es un paso humano.
- **Migraciones desde `0049`.** El hospedado ya tiene 0046–0048 aplicadas (2026-12-05); nunca se edita una migración aplicada.
- **Convenciones de cupo (ruling de este plan):** *staff* = `profiles` con `active = true` y `role <> 'paciente'` de la ONG; *socios activos* = `members.status = 'activo'`; *almacenamiento* = suma de `storage.objects.metadata->>'size'` bajo `<tenant_id>/` en los 5 buckets de ONG. Un solo `hard_block` por ONG gobierna todos los cupos (el existente de `tenant_limits`); el blando avisa al 80 %.

## Global Constraints

- `tenant_id` nunca de body/query/header/cookie; en acciones de plataforma el id sale de un UUID validado y se re-lee del servidor. Toda acción de plataforma: `requirePlatformRole(...)`, validar, actuar, auditar. Solo `owner` cambia planes y límites.
- Cada archivo nuevo que use el cliente de plataforma se suma a `PLATFORM_DB_ALLOWLIST` (`src/lib/platform/allowlist.ts`) con su motivo; tablas o funciones nuevas de plataforma: RLS forzada, `revoke … from anon, authenticated, tenant_service, public`, `grant … to service_role`, `search_path` fijo en toda `security definer`.
- Migraciones con bloque `rollback-00NN` en `docs/runbooks/tenancy-rollback.md`, `scripts/rollback-tenancy-rehearsal.sh` y `scripts/verify-tenant-migration.sql` actualizados (chequeo nuevo 10e). La matriz de `tenant_service` solo se regenera con `scripts/gen-tenant-service-trim.ts`.
- `app-idor.db.test.ts` exige un caso por cada action o ruta nueva (`supabase/tests/isolation/idor-cases.ts`); `cache-audit.ts` exige clasificar todo caché de módulo nuevo.
- Alertas, auditoría y logs sin PII ni secretos. Textos de interfaz en es-AR; documentos persistidos en prosa normal; commits con las líneas de atribución vigentes. Sin push ni PR en esta fase.
- Documentos legales: encabezado fijo "BORRADOR PARA EL ASESOR LEGAL, no es asesoramiento legal".
- **Política de costo (el usuario manda):** opus solo en T1, T4 (migraciones, aislamiento, auth) y en la review final de rama con una sola ola de fixes; el resto sonnet, **como máximo una review por grupo** (G1 = T2+T3, G2 = T5+T6+T7); T8 a T12 sin review propia. Tests focalizados por tarea (el archivo que se tocó); `pnpm test`, `pnpm test:db`, `tsc`, `lint` y `e2e:f3` completos solo en T12. Un implementador a la vez en el árbol.

## Review Focus

1. Una ONG en su tope duro de staff, socios o almacenamiento: la escritura se rechaza con un mensaje es-AR y **no deja filas ni archivos huérfanos**; al 80 % solo avisa; una ONG sin fila en `tenant_limits` o con cupo `null` nunca se bloquea (T1, T2).
2. Dos ONG compitiendo por el mismo `phone_number_id`/`page_id`/`ig_user_id`, o un id ajeno con token propio: gana quien lo posee en Graph, la otra recibe un error claro y la integración de nadie queda en `error` por eso (T4).
3. Graph caído, lento o respondiendo 5xx al verificar: guardar falla cerrado con "reintentá", no guarda un id sin verificar y no marca error (T4, T5).
4. Dos Presidentes guardando credenciales a la vez, o `raiseAlert` concurrente: no se pierde ningún secreto ni ningún conteo (T4, T6).
5. Un `reason` con email, teléfono o token en la auditoría o una alerta: se rechaza antes de escribir (T6).

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/0049_quotas_and_alerts.sql` | cupos en `plans`/`tenant_limits`, `quota_usage`, `raise_platform_alert` |
| `supabase/migrations/0050_finance_balances.sql` | `finance_account_balances` (suma SQL por ONG) |
| `src/lib/usage/quotas.ts` | `checkQuota`, `QuotaError`, `getQuotaSummary` |
| `src/lib/integrations/verify-meta.ts` | verificación de propiedad de ids contra Graph |
| `src/lib/meta/graph-errors.ts` | `isCredentialFailure` (401/403, Graph 190/10/200) |
| `scripts/loadtest-ong.ts` | prueba de carga con N ONG |
| `docs/runbooks/{incidente-aislamiento,restore-por-ong,rotacion-claves,pentest-checklist,prueba-de-carga,salida-a-produccion}.md` | entregables de endurecimiento |
| `docs/legal/{DPA-encargado-BORRADOR,registro-bases-BORRADOR}.md` | borradores para el asesor |

---

### Task 1: Migraciones 0049 y 0050 (opus, review completa)

**Files:**
- Create: `supabase/migrations/0049_quotas_and_alerts.sql`, `supabase/migrations/0050_finance_balances.sql`, `supabase/tests/isolation/quotas-alerts.db.test.ts`
- Modify: `src/lib/tenant/db.ts` (`NON_TENANT_RELATIONS`/tipos si aplica), `src/types/database.types.ts` (regenerar), `docs/runbooks/tenancy-rollback.md` (`rollback-0049`, `rollback-0050`), `scripts/rollback-tenancy-rehearsal.sh`, `scripts/verify-tenant-migration.sql` (10e), `docs/runbooks/estado-hospedado.md`

**Interfaces:**
- Produces (SQL, 0049): `plans.staff_max int`, `plans.members_max int`, `plans.storage_mb int` y las mismas tres en `tenant_limits` (todas `null` = sin tope, `check >= 0`). `quota_usage(p_tenant uuid) returns table (staff bigint, members bigint, storage_bytes bigint)` (`security definer`, solo `service_role`; staff y socios según el ruling de arriba; almacenamiento desde `storage.objects` con prefijo `p_tenant::text || '/'`). `raise_platform_alert(p_kind text, p_severity text, p_tenant uuid, p_dedupe text, p_meta jsonb) returns void` (`security definer`, solo `service_role`): `insert … on conflict (dedupe_key) where resolved_at is null do update set count = platform_alerts.count + 1, last_at = now()`, una sola sentencia.
- Produces (SQL, 0050): `finance_account_balances() returns table (account_id uuid, balance numeric)` `security invoker` (la RLS de ONG filtra sola), `opening_balance + sum(±amount)`; grant a `authenticated` y `tenant_service`.

- [ ] **Step 1: Write failing DB tests** en `quotas-alerts.db.test.ts`: `quota_usage cuenta solo la ONG pedida` (A y B con conteos distintos y archivos en Storage de ambas), `quota_usage ignora profiles inactivos y rol paciente`, `raise_platform_alert 20 llamadas concurrentes dejan una fila con count 20`, `raise_platform_alert con otra ONG o dedupe distinto abre fila aparte`, `ni anon ni authenticated ni tenant_service ejecutan quota_usage ni raise_platform_alert`, `finance_account_balances de A no incluye cuentas de B`, `plans y tenant_limits rechazan cupos negativos`.
- [ ] **Step 2: Run** `pnpm test:db supabase/tests/isolation/quotas-alerts.db.test.ts`. Expected: FAIL (funciones inexistentes).
- [ ] **Step 3: Write both migrations** (solo suman; el código viejo sigue andando con ellas aplicadas), con bloques de reversa, verify 10e, rehearsal y `estado-hospedado.md` (0049–0050 pendientes de aplicar).
- [ ] **Step 4: Run** `pnpm db:reset && pnpm test:db supabase/tests/isolation/quotas-alerts.db.test.ts supabase/tests/isolation/matrix.db.test.ts supabase/tests/isolation/guards.db.test.ts` (los nombres reales de los archivos de matriz y guardas se ven con `ls supabase/tests/isolation`). Expected: PASS. Correr `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`: PASS.
- [ ] **Step 5: Commit** `feat(f7): migraciones 0049 y 0050 (cupos, alerta atómica, balances)`.

---

### Task 2: Aplicación de cupos de staff, socios y almacenamiento (sonnet, G1)

**Files:**
- Create: `src/lib/usage/quotas.ts`, `src/lib/usage/quotas.test.ts`
- Modify: `src/lib/identity/users.ts` (`createTenantUser`), `src/app/admin/ajustes/roles/actions.ts` (`createUser`, mensajes), `src/app/admin/socios/actions.ts` (alta de socio) y `src/app/admin/socios/convert-actions.ts` (convertir lead a socio), `src/lib/tenant/storage.ts` (`upload`), `src/lib/platform/allowlist.ts`, `src/lib/usage/usage.ts` (comparte nivel soft/hard), `supabase/tests/isolation/idor-cases.ts` si algún caso cambia de forma
- Test: `src/lib/usage/quotas.test.ts`, tests de cada action tocada, `supabase/tests/isolation/quotas.db.test.ts`

**Interfaces:**
- Consumes: `quota_usage`, columnas de cupo de `tenant_limits` (T1); `raiseTenantAlert` (kinds nuevos `quota_staff_soft|hard`, `quota_members_soft|hard`, `quota_storage_soft|hard`, scope = clave).
- Produces: `type QuotaKind = "staff" | "members" | "storage"`; `class QuotaError extends Error { kind: QuotaKind; code: "cupo_staff" | "cupo_socios" | "cupo_almacenamiento" }`; `checkQuota(tenantId: string, kind: QuotaKind, delta?: number): Promise<{ level: "ok" | "soft" | "hard"; used: number; limit: number | null }>` (falla abierto con `console.error` si la lectura falla, como `usage.ts`; `delta` en filas para staff/socios y en bytes para almacenamiento); `assertQuota(tenantId, kind, delta?)` lanza `QuotaError` solo con `level === "hard"` y `hard_block`; `getQuotaSummary(tenantId): Promise<Array<{ kind: QuotaKind; used: number; limit: number | null }>>`.

- [ ] **Step 1: Write failing tests** `quotas.test.ts`: `sin fila de límites no bloquea`, `cupo null no bloquea`, `al 80% devuelve soft y levanta alerta una vez`, `en el tope con hard_block lanza QuotaError(cupo_staff)`, `en el tope sin hard_block solo avisa`, `almacenamiento suma el delta del archivo nuevo`, `falla abierto si quota_usage falla`. Más un test por action: `createTenantUser rechaza con cupo_staff y no crea usuario de Auth`, `alta de socio rechazada con cupo_socios no inserta members`, `convertir lead rechazado no toca el lead`, `upload rechazado no sube el archivo` (el chequeo va **antes** de crear usuario de Auth / subir).
- [ ] **Step 2: Run** `pnpm vitest run src/lib/usage/quotas.test.ts src/lib/identity/users.test.ts src/lib/tenant/storage.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `checkQuota`/`assertQuota`/`getQuotaSummary` en `quotas.ts` (caché de `storage_bytes` de 60 s por ONG, invalidado en `remove`; el de staff y socios no se cachea). Llamar `assertQuota` en los cuatro puntos de escritura listados; las actions devuelven el error es-AR (`"Llegaste al cupo de usuarios de tu plan. Pedí una ampliación a MiONG."` y equivalentes). El flujo público de asociación no crea `members` (solo el admin convierte), así que no se mide ahí.
- [ ] **Step 4: Write DB test** `quotas.db.test.ts` contra la base real: con `hard_block` y cupo = uso actual, `createTenantUser`, alta de socio y `upload` fallan para A y siguen andando para B.
- [ ] **Step 5: Run** los tests de los pasos 1 y 4. Expected: PASS. Luego `pnpm exec tsc --noEmit`.
- [ ] **Step 6: Commit** `feat(f7): cupos de staff, socios y almacenamiento aplicados`.

---

### Task 3: Cupos en el panel de plataforma y aviso a la ONG (sonnet, G1)

**Files:**
- Modify: `src/lib/platform/admin.ts` (`PlanInput`, `PlanRecord`, `LimitsInput`, `assignPlan`, `setTenantLimitsOverride`, `listPlans`), `src/app/plataforma/(panel)/planes/**`, `src/app/plataforma/(panel)/ong/[id]/**` (consumo con barras de cupo y formulario de override), `src/lib/platform/tenants.ts` o el módulo que arma el consumo, `src/app/admin/ajustes/page.tsx` (aviso de cupo al 80 %/100 % para el Presidente, solo lectura)
- Test: `src/lib/platform/admin.test.ts`, `src/lib/platform/capabilities.test.ts`, `supabase/tests/isolation/platform-roles.db.test.ts`

**Interfaces:**
- Consumes: `getQuotaSummary` (T2). Produces: `PlanInput`/`LimitsInput` con `staffMax`, `membersMax`, `storageMb` (`number | null`, enteros ≥ 0, validados por `validCap`); `assignPlan` copia los tres a `tenant_limits`; auditoría `tenant.limits.override` y `plan.update` con los valores (números, sin PII).

- [ ] **Step 1: Write failing tests**: `upsertPlan guarda cupos y rechaza negativos`, `assignPlan copia staff_max members_max storage_mb`, `setTenantLimitsOverride audita los tres valores`, `support y readonly no cambian cupos (404 sin auditoría)` en `platform-roles.db.test.ts`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/platform/admin.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** la extensión de `admin.ts`, los formularios (mismos componentes y acciones que ya existen para mensajes y NLU, con tres campos más) y el aviso en Ajustes (texto es-AR, solo visible con permiso de Presidente).
- [ ] **Step 4: Run** el test del paso 2 y `pnpm test:db supabase/tests/isolation/platform-roles.db.test.ts`. Expected: PASS.
- [ ] **Step 5: Review G1 (sonnet)** de T2+T3: foco en que ningún punto de alta se escape del chequeo y en el orden chequear-antes-de-escribir. Aplicar solo Critical e Important, sin re-review.
- [ ] **Step 6: Commit** `feat(f7): cupos editables en el panel de plataforma`.

---

### Task 4: Propiedad de ids de Meta, guardado atómico y sin carrera (opus, review completa)

**Files:**
- Create: `src/lib/integrations/verify-meta.ts`, `src/lib/integrations/verify-meta.test.ts`, `supabase/tests/isolation/integrations-save.db.test.ts`
- Modify: `src/app/admin/ajustes/integraciones/actions.ts` (`saveMetaIntegration`), `src/app/admin/ajustes/integraciones/messages.ts`, `src/lib/integrations/service.ts` (`saveIntegration`, caché), `src/lib/platform/allowlist.ts` si hace falta, `docs/runbooks/integraciones-meta.md`
- Test: los anteriores más `service.test.ts` y `actions.test.ts`

**Interfaces:**
- Produces: `verifyMetaOwnership(input: { graphToken: string; identifiers: Partial<Record<"phone_number_id" | "page_id" | "ig_user_id" | "waba_id", string>> }): Promise<{ ok: true } | { ok: false; reason: "not_owner" | "invalid_token" | "unavailable"; field?: string }>`: por cada id presente, `GET {GRAPH_BASE}/{id}?fields=id` con el token de la ONG, timeout 5 s, un reintento solo ante red/5xx; id devuelto distinto del pedido, 400/403/404 de Graph = `not_owner`; 401 o códigos 190/10 = `invalid_token`; red/5xx/timeout = `unavailable`. Sin loguear tokens ni respuestas completas.
- `saveIntegration` pasa de leer-mezclar-escribir a **concurrencia optimista**: lee `updated_at`, escribe con `.eq("updated_at", previo)`; si no afectó filas, relee, vuelve a mezclar y reintenta hasta 3 veces y luego lanza `integrations_conflict`. Los `publicIdentifiers` y los secretos se guardan en esa **única** escritura (ya es un solo upsert; el cambio es la condición de versión). La invalidación del caché ocurre después de la escritura, también en error (ya existe la generación por ONG: este task agrega el test que la fija y cierra el hueco de una lectura en vuelo).

- [ ] **Step 1: Write failing tests** `verify-meta.test.ts` con `fetch` simulado: `id propio devuelve ok`, `id ajeno (Graph devuelve otro id o 403) devuelve not_owner con el campo`, `token vencido 190 devuelve invalid_token`, `5xx y timeout devuelven unavailable tras un reintento`, `no se verifica un id que no cambió respecto de lo guardado` (ahorra llamadas), `ningún log contiene el token`. En `actions.test.ts`: `saveMetaIntegration no guarda si not_owner y no marca error la integración existente`, `unavailable devuelve "reintentá" sin guardar`. En `service.test.ts`: `dos saveIntegration concurrentes de secretos distintos conservan ambos` y `lectura en vuelo anterior a un save no repuebla el caché`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/integrations src/app/admin/ajustes/integraciones`. Expected: FAIL.
- [ ] **Step 3: Implement** `verifyMetaOwnership` y su uso en `saveMetaIntegration` **antes** de `saveIntegration` (con el `graphToken` nuevo o, si no llegó, el guardado descifrado; sin token no se puede verificar: se exige). Mensajes es-AR en `messages.ts` (`ID_NO_PERTENECE`, `TOKEN_INVALIDO`, `META_NO_DISPONIBLE`).
- [ ] **Step 4: Implement** la condición de versión en `saveIntegration` y el reintento; el caso de credenciales ilegibles se mantiene.
- [ ] **Step 5: Write DB test** `integrations-save.db.test.ts`: `dos ONG no pueden guardar el mismo phone_number_id (índice único)` y `guardado concurrente real no pierde secretos`.
- [ ] **Step 6: Run** los tests de los pasos 1 y 5. Expected: PASS.
- [ ] **Step 7: Runbook:** en `integraciones-meta.md`, gate previo al piloto: correr `migrate-tgg-integration` antes de que otra ONG abra Ajustes y la consulta `select count(*) from tenants where id not in (…0001, …00ff)` = 0 en el hospedado.
- [ ] **Step 8: Commit** `feat(f7): verificar propiedad de ids de Meta y guardado de integraciones sin carrera`.

---

### Task 5: Fallos de credencial de Meta, scripts y guard de env (sonnet, G2)

**Files:**
- Create: `src/lib/meta/graph-errors.ts`, `src/lib/meta/graph-errors.test.ts`
- Modify: `src/lib/meta/send.ts` (`SendResult` suma `status?: number; graphCode?: number`), `src/lib/meta/send-for-tenant.ts`, `src/lib/meta/no-env.test.ts`, `scripts/migrate-tgg-integration.ts`, `scripts/rotate-integrations-kek.ts`, `scripts/create-platform-admin.ts`
- Test: `send-for-tenant.test.ts`, `no-env.test.ts`, tests de funciones puras de los scripts (`src/lib/integrations/cutover.test.ts`)

**Interfaces:**
- Produces: `isCredentialFailure(r: { status?: number; graphCode?: number }): boolean` (`true` con status 401/403 o `graphCode` 190, 10 o 200; `false` para destinatario inválido, ventana de 24 h cerrada, 5xx y red).

- [ ] **Step 1: Write failing tests**: `isCredentialFailure 401 403 190 10 200 es true`, `código 131047 (ventana 24h) y 131026 (destinatario inválido) es false`, `send-for-tenant solo llama markIntegrationError ante falla de credencial`, `no-env detecta const env = process.env; env.META_X, el spread de process.env y process["env"]["META_X"]`, `no-env no da falso positivo en comentarios`. Scripts: `confirmHost devuelve el host y rechaza si no coincide con el tipeado`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/meta src/lib/integrations/cutover.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `graph-errors.ts`, propagar `status` y `graphCode` desde `send.ts` (parsear `error.code` del cuerpo de Graph sin guardar el cuerpo) y usarlo en `send-for-tenant.ts`; endurecer la regex de `no-env.test.ts` y quitar la exclusión de `WHATSAPP_CHAT_NUMBER`.
- [ ] **Step 4: Scripts:** en `migrate-tgg-integration.ts` y `rotate-integrations-kek.ts`, antes de `--yes-hosted` imprimir el **host destino** (de `NEXT_PUBLIC_SUPABASE_URL`) y exigir `--target-host <host>` igual al impreso; separar en `rotate` el error de base del conflicto de versión; errores con código y paso (sin secretos). `create-platform-admin.ts` recibe la misma confirmación.
- [ ] **Step 5: Run** los tests del paso 1. Expected: PASS.
- [ ] **Step 6: Commit** `fix(f7): marcar error solo ante fallos de credencial y endurecer scripts y guard de env`.

---

### Task 6: Alertas atómicas, PII en motivos y auditoría de soporte (sonnet, G2)

**Files:**
- Modify: `src/lib/platform/alerts.ts` (`raiseAlert` llama la RPC, memo), `src/lib/platform/pii.ts` (`findPiiInText`), `src/lib/platform/audit.ts`, `src/lib/platform/admin.ts` (todo `reason` pasa por el chequeo), `src/lib/platform/support.ts` (`getSupportDiagnostics`), `src/app/plataforma/(panel)/ong/[id]/soporte/page.tsx`, `src/lib/brand/branding.ts` (alerta por `loadBranding` que traga una 0045 faltante), `supabase/tests/isolation/idor-cases.ts`
- Test: `alerts.test.ts`, `pii.test.ts`, `audit.test.ts`, `support.test.ts`, `supabase/tests/isolation/platform-roles.db.test.ts`

**Interfaces:**
- Consumes: `raise_platform_alert` (T1). Produces: `findPiiInText(text: string): boolean` (email, teléfono, token, DNI de 7–8 dígitos), `recordAudit` y `raiseAlert` rechazan con `audit_reason_pii` / `alert_reason_pii` (sin devolver el valor); `getSupportDiagnostics` audita **una vez por grant y minuto** (`support.diagnostics.read` con `grant_id`; las lecturas siguientes dentro del minuto reusan la auditada) y sigue fallando cerrado si la auditoría falla.
- El memo de `raiseTenantAlert` deja de cubrir alertas resueltas: pasa a guardar la clave solo si la RPC confirmó y se invalida en `resolveAlert` (misma instancia).

- [ ] **Step 1: Write failing tests**: `raiseAlert usa la RPC y 20 llamadas dejan count 20`, `resolver una alerta limpia el memo y la siguiente reabre`, `recordAudit rechaza un reason con email`, `rechaza reason con teléfono, token y DNI; acepta "pedido de la ONG por ticket 123"`, `refrescar el diagnóstico dos veces en un minuto audita una sola vez`, `con auditoría caída no devuelve datos`, `loadBranding levanta alerta cuando falta la tabla de branding (0045)`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/platform`. Expected: FAIL.
- [ ] **Step 3: Implement** los cambios; el `reason` se chequea en `recordAudit` (un solo lugar) y en `raiseAlert` para `meta`.
- [ ] **Step 4: IDOR `platform`:** en `idor-cases.ts`, los casos de tipo `platform` que hoy solo validan la razón pasan a ejecutar la acción con un `support` y un `readonly` reales (`h.platformAdmin(role)`) y afirman 404 sin efecto; los que ya cubre `platform-roles.db.test.ts` quedan con la referencia explícita a su test en la justificación.
- [ ] **Step 5: Run** `pnpm vitest run src/lib/platform` y `pnpm test:db supabase/tests/isolation/platform-roles.db.test.ts supabase/tests/isolation/app-idor.db.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `fix(f7): alertas atómicas, PII en motivos y auditoría de soporte por minuto`.

---

### Task 7: Alta, usuarios huérfanos, caches y crons (sonnet, G2)

**Files:**
- Modify: `src/lib/platform/provision.ts`, `src/app/admin/ajustes/roles/actions.ts` (`setUserActive`), `src/lib/tenant/host-cache.ts` y `src/lib/platform/invalidate.ts`, `src/lib/tenant/lookup.ts`, `src/app/api/cron/limpiar-borradores/route.ts`, `src/app/api/cron/inactividad/route.ts`, `docs/runbooks/plataforma.md` y `cache-fase-3.md`
- Create: `src/lib/platform/orphans.ts` y `orphans.test.ts`
- Test: `provision.test.ts`, `roles/actions.test.ts`, `host-cache.test.ts`, `limpiar-borradores/route.test.ts`, `inactividad/route.test.ts`

**Interfaces:**
- Produces: `findAuthOrphans(): Promise<Array<{ authUserId: string; createdAt: string }>>` (usuarios de Auth sin fila en `tenant_users` ni `platform_admins`, más viejos de 1 h; usado por el panel de alertas y por un chequeo manual del runbook; no borra nada) y alerta `auth_orphans` con el conteo.
- `limpiar-borradores` rota como `inactividad`: ordena por `last_inactivity_run_at`-equivalente (columna nueva **no**: reusa un offset por día, `dayIndex % N`) y ya no deja a las últimas ONG siempre afuera. `inactividad` no reintenta cada minuto `limit_reached`/`integration_missing` (se marca la corrida igual).
- `hostCache`: **ya** vacía las entradas negativas en `invalidateTenant` (verificado en el relevamiento; el diferido estaba resuelto). Lo que queda: estrategia entre instancias.

- [ ] **Step 1: Write failing tests**: `provision cortado tras crear el usuario de Auth lo reutiliza en el reintento y no deja huérfano`, `findAuthOrphans lista el huérfano y no al admin de plataforma`, `setUserActive con fallo de Auth deja profiles como estaba o reporta el estado a medias de forma recuperable`, `limpiar-borradores con 60 ONG y presupuesto para 30 procesa las otras 30 al día siguiente`, `inactividad no reintenta limit_reached el mismo día`, `host-cache inactive vence a los 5 s` (nuevo TTL corto para entradas `inactive`).
- [ ] **Step 2: Run** los tests anteriores. Expected: FAIL.
- [ ] **Step 3: Implement.** Estrategia entre instancias (decisión de este plan): no se agrega infraestructura (sin Redis); las entradas `inactive` y `not_found` tienen TTL de 5 s y las `tenant` de 30 s; la RLS (`tenant_is_active`) corta los datos al instante, así que el máximo desfase es del 503 de la UI. Se documenta en `plataforma.md`. `setUserActive`: si `setTenantUserAccess` falla, revertir `profiles.active` al valor previo y devolver `error`.
- [ ] **Step 4: Run** los tests. Expected: PASS.
- [ ] **Step 5: Review G2 (sonnet)** de T5+T6+T7, solo Critical e Important, sin re-review.
- [ ] **Step 6: Commit** `fix(f7): huérfanos de Auth, rotación de crons y TTL de ONG inactivas`.

---

### Task 8: Exportación por partes, balances SQL y minors de dominios (sonnet)

**Files:**
- Modify: `src/lib/platform/export.ts`, `src/lib/platform/storage-admin.ts`, `src/app/admin/finanzas/actions.ts` (`getCaja`), `src/lib/platform/purge.ts` solo si el contrato de la exportación cambia, `src/app/admin/ajustes/dominios/**` y `src/lib/domains/**` (el módulo real se ubica con `grep -rn "tenant_domains" src/lib`)
- Test: `export.test.ts`, `src/app/admin/finanzas/actions.test.ts`, tests de dominios

**Interfaces:**
- Produces: `exportTenant(actor, tenantId)` devuelve `{ parts: Array<{ path: string; bytes: number; signedUrl: string }> }`: ZIPs de hasta 100 MB (`fflate` en modo streaming `Zip`, sin armar todo en memoria), un CSV por tabla nunca partido entre ZIPs, archivos de Storage repartidos; el tope de 200 MB desaparece y queda un tope total configurable de 5 GB (`export_too_large` por encima). `getCaja` obtiene los saldos de `finance_account_balances()` (T1) en lugar de cargar todos los movimientos anidados.
- Dominios (F3): re-chequeo de TXT en la verificación, throttle de "Verificar ahora" (1 por minuto por dominio), TLDs reservados rechazados (`.local`, `.test`, `.example`, `.invalid`, `.localhost`) y vencimiento de `pending` con limpieza.

- [ ] **Step 1: Write failing tests**: `exportación de 250 MB simulados genera 3 partes y ninguna supera 100 MB`, `ningún CSV queda partido`, `la memoria no crece con el tamaño (se escribe por trozos)` (afirmando que no se concatenan buffers completos), `getCaja devuelve los saldos de la RPC y no pide movimientos anidados`, `getCaja con 5000 movimientos sigue truncando la lista a 200 y los saldos son exactos`, `verificar dominio dos veces en un minuto rechaza la segunda`, `dominio .local rechazado`, `pending vencido se limpia`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/platform/export.test.ts src/app/admin/finanzas`. Expected: FAIL.
- [ ] **Step 3: Implement.** La URL firmada de 24 h y la auditoría se mantienen por parte. Si algún minor de dominios exige tocar una migración ya aplicada, **se descarta** y va a "Fuera de alcance" en el informe (no se edita 0038–0045).
- [ ] **Step 4: Run** los tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(f7): exportación por partes, saldos por SQL y minors de dominios`.

---

### Task 9: Marca, accesibilidad y límites de cuerpo (sonnet)

**Files:**
- Modify: `src/lib/brand/assets.ts`, `src/lib/brand/logo-bytes.ts`, `src/lib/brand/palette.ts` (`fixPalette`, `derivePalette`), `src/lib/brand/css.test.ts`, `src/lib/brand/sanitize.ts`, `src/app/globals.css` (`neutral-500`), `src/app/acceso-denegado/page.tsx`, `src/lib/**/declaracion-pdf.ts` (`declaracion-pdf.ts:100`), `next.config.ts`, `package.json` (`sharp`)
- Test: `assets.test.ts`, `palette.test.ts`, `sanitize.test.ts`, `css.test.ts`, `src/app/acceso-denegado/page.test.tsx`, test de contraste

**Interfaces:**
- Produces: `decodeLogo(bytes: Uint8Array): Promise<{ type: BrandAssetType; w: number; h: number }>` con `sharp` (rechaza archivos que no decodifican, p. ej. un PNG real con HTML añadido; reemplaza el sniff por cabecera como única barrera; se mantiene `dimensionsOk`). `stripControlAndBidi(s: string): string` aplicado a `display_name` y `tagline`.

- [ ] **Step 1: Write failing tests**: `decodeLogo rechaza un PNG con HTML añadido`, `acepta PNG, JPEG y WebP reales`, `display_name sin caracteres de control ni bidi`, `night de un primary gris o negro no es rojizo (s=0 se conserva)`, `fixPalette evalúa el contraste del texto sobre primary contra el color de texto real, no solo blanco` (una ONG con primary claro sigue válida con texto oscuro), `snapshot de los derivados de TGG en css.test.ts`, `neutral-500 sobre el fondo da ≥ 4.5:1`, `/acceso-denegado renderiza marca y estructura (no cuerpo pelado)`, `el PDF de la declaración rechaza una firma con IHDR mayor al tope` (usa `imageDimensions`/`dimensionsOk`).
- [ ] **Step 2: Run** `pnpm vitest run src/lib/brand src/app/acceso-denegado`. Expected: FAIL.
- [ ] **Step 3: Implement.** Body limit: `serverActions.bodySizeLimit` ya es global en 12 MB (`next.config.ts`); lo que falta es acotar los **route handlers** públicos que leen el cuerpo (`/api/webhooks/**`, formularios públicos): leer con tope (`1 MB`, `413` si lo supera) en un helper `readBodyCapped(request, maxBytes)` y usarlo en el webhook de Meta; el webhook ya firma el cuerpo crudo, así que el tope va antes de firmar. Test: `webhook con cuerpo de 2 MB responde 413 sin firmar`.
- [ ] **Step 4: Run** los tests y `pnpm exec tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(f7): logos decodificados, paleta, contraste y tope de cuerpo en webhooks`.

---

### Task 10: Runbooks, pentest y borradores legales (sonnet)

**Files:**
- Create: `docs/runbooks/incidente-aislamiento.md`, `docs/runbooks/restore-por-ong.md`, `docs/runbooks/rotacion-claves.md`, `docs/runbooks/pentest-checklist.md`, `docs/legal/DPA-encargado-BORRADOR.md`, `docs/legal/registro-bases-BORRADOR.md`
- Modify: `docs/runbooks/backup-restore.md` (enlace), `docs/runbooks/plataforma.md` (enlaces)

**Interfaces:** documentos, sin código. Cada runbook: disparador, quién lo corre, pasos con comandos reales del repo, cómo verificar, a quién avisar.

- [ ] **Step 1: `incidente-aislamiento.md`:** detección (alertas `cross_session`, webhook mismatch), contención (suspender la ONG afectada con el panel, `TENANT_DB_MODE`, rotar `TENANT_HEADER_SECRET`), consulta de alcance con `platform_audit_log`, notificación de incidentes (plazos y contenido: a confirmar con el asesor, §22.A.5), cierre y post mortem.
- [ ] **Step 2: `restore-por-ong.md`:** restaurar una sola ONG desde un respaldo completo (restaurar en una base temporal y copiar las filas de esa `tenant_id` con el orden de dependencias de `purge_tenant_rows`; verificar con conteos y hashes como el ensayo), incluido Storage por prefijo; lo que **no** se puede restaurar (usuarios de Auth) y cómo recrearlos.
- [ ] **Step 3: `rotacion-claves.md`:** `INTEGRATIONS_KEK_n` (con `rotate-integrations-kek.ts`), `TENANT_HEADER_SECRET`, `SUPABASE_JWT_SECRET`/claves de Supabase, `CRON_SECRET`, `VERCEL_API_TOKEN`, token de Resend; orden, ventana y verificación de cada una.
- [ ] **Step 4: `pentest-checklist.md`:** lista para el pentester humano, derivada de §12 y de `idor-cases.ts`: IDOR por action, host/cookies cruzados, JWT `tenant_service` de otra ONG, webhook con clave ajena, firma, storage por prefijo, enumeración de slugs, fuerza bruta de MFA/login, cabeceras de caché, superadmin sin MFA, soporte fuera de grant, SSRF por dominios; con columna "resultado" vacía y criterio de salida (cero críticos/altos abiertos).
- [ ] **Step 5: Borradores legales** (§22 A, C y D): `DPA-encargado-BORRADOR.md` (MiONG encargado, cada ONG responsable, subencargados Supabase, Vercel, Resend, Meta, proveedor de IA; seguridad, retención de 90 días, devolución/borrado, incidentes, `auth.audit_log_entries` conserva emails tras la purga: declararlo) y `registro-bases-BORRADOR.md` (inventario de bases y datos sensibles por tabla, finalidad, quién inscribe). Ambos con el encabezado fijo y una sección "Preguntas abiertas para el asesor" que nombra P6.
- [ ] **Step 6: Verificar** que cada comando citado existe (`grep` del script o del `package.json`) y que los enlaces relativos resuelven.
- [ ] **Step 7: Commit** `docs(f7): runbooks, checklist de pentest y borradores legales`.

---

### Task 11: Prueba de carga con N ONG (sonnet)

**Files:**
- Create: `scripts/loadtest-ong.ts`, `src/lib/loadtest/plan.ts`, `src/lib/loadtest/plan.test.ts`, `docs/runbooks/prueba-de-carga.md`
- Modify: `docs/runbooks/limite-ong-por-minuto.md` (enlace al resultado real)

**Interfaces:**
- Produces: `buildScenario(opts: { tenants: number; rps: number; seconds: number; mix: Record<"public" | "admin" | "webhook", number> }): Array<{ at: number; tenantIndex: number; kind: "public" | "admin" | "webhook" }>` (puro y determinista; lo testea `plan.test.ts`). `summarize(samples: Array<{ kind: string; ms: number; status: number }>): { p50: number; p95: number; p99: number; errorRate: number; byKind: Record<string, …> }`.
- El script crea N ONG de prueba `carga-<n>` con el alta real (`provisionTenant`), siembra datos mínimos, dispara el escenario contra `--base-url` (Host por ONG), mide latencia y errores, **verifica aislamiento** (cada respuesta de una ONG contiene solo su marca) y borra las ONG al final (cancelar y purgar vía las funciones reales). Se niega a correr contra hospedado sin `--yes-hosted --target-host`.

- [ ] **Step 1: Write failing tests** `plan.test.ts`: `buildScenario es determinista`, `respeta la mezcla y el total`, `reparte las ONG sin sesgo`, `summarize calcula percentiles`.
- [ ] **Step 2: Run** `pnpm vitest run src/lib/loadtest`. Expected: FAIL.
- [ ] **Step 3: Implement** `plan.ts` y `loadtest-ong.ts` (`pnpm exec tsx --conditions=react-server scripts/loadtest-ong.ts --tenants 20 --rps 20 --seconds 60 --base-url …`).
- [ ] **Step 4: Runbook** con la plantilla de resultados (tabla vacía: N, rps, p50/p95/p99, error %, conexiones del pool, notas de P9, límites de Supabase Free) y los umbrales de go/no-go sugeridos (p95 público < 800 ms, error < 1 %, **cero** cruces de marca).
- [ ] **Step 5: Run** `pnpm vitest run src/lib/loadtest` y una corrida local corta (`--tenants 3 --seconds 10`). Expected: PASS y cero cruces. Pegar el resultado local en el runbook marcado "local, no representativo".
- [ ] **Step 6: Commit** `feat(f7): script de carga con N ONG y plantilla de resultados`.

---

### Task 12: Salida de la fase (gates, informe, checklist de producción) (sonnet; luego review final de rama con opus)

**Files:**
- Create: `docs/runbooks/salida-a-produccion.md`, `docs/superpowers/spikes/FASE-7-INFORME.md`
- Modify: `docs/superpowers/CHECKPOINT-miong.md`, `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (sección 27 "Decisiones y estado tras la Fase 7"), `docs/runbooks/estado-hospedado.md`, `docs/runbooks/tenancy-rollback.md`, memoria `miong-multitenant.md` (en `~/.claude/projects/…/memory/`)

- [ ] **Step 1: Checklist `salida-a-produccion.md` con go/no-go** (cada ítem con responsable, evidencia esperada y casilla): respaldo; `supabase db push` de 0046–0050 en ese orden (0046–0048 ya aplicadas el 2026-12-05: confirmar y aplicar 0049–0050); `scripts/verify-tenant-migration.sql` en el hospedado con `RESULTADO: PASS` (10b a 10e); **confirmar el borrado de `auth.users` desde `purge_tenant_rows`** con una ONG de prueba cancelada y vencida; config de Auth a mano (`auth-config-hospedado.md`); superadmin real con TOTP; variables de Vercel Production (`MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET`, `TENANT_DB_MODE`, `VERCEL_API_TOKEN`/`PROJECT_ID`/`TEAM_ID`, `SITE_URL`, `RESEND_API_KEY`, `MAIL_FROM`, `INTEGRATIONS_KEK_1`/`CURRENT`, `CRON_SECRET`, `AI_GATEWAY_API_KEY`); DNS comodín y dominio de TGG en el orden de `CHECKPOINT` (a, b, c); **orden del cutover de TGG** (fila de `tenant_integrations` antes de desplegar, retiro de la cuña después) por `integraciones-meta.md`; verificación de que `select count(*) from tenants where id not in (TGG, plataforma)` = 0 antes de abrir Ajustes a otra ONG; pruebas visuales del panel, de Ajustes → Soporte, Marca e Integraciones y de la página de ONG suspendida en un navegador real; resultado de la prueba de carga y del pentest humano (cero críticos/altos abiertos); firma del asesor legal sobre los borradores; respaldos programados; modelo de app de Meta por ONG decidido (P4); un **go/no-go final** firmado por el responsable. El piloto con la ONG real queda como paso humano posterior con su propio criterio de aborto (cómo suspender y exportar).
- [ ] **Step 2: Gates completos:** `pnpm db:reset`, `pnpm test`, `pnpm test:db` (`performance.db` "agenda del día" es flaky conocido: re-correr solo ese archivo), `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm e2e:f3`. Expected: verdes; anotar cifras reales.
- [ ] **Step 3: `next build`** con `NEXT_DIST_DIR=.next-f7-build` y variables mínimas con centinelas; `grep -rlF` del bundle del navegador (`static/`) de `INTEGRATIONS_KEK`, `tenant_integrations`, `secrets_encrypted`, `platform_audit_log`, `purge_tenant_rows`, `set_tenant_status`, `quota_usage`, `raise_platform_alert`, `SUPABASE_SERVICE_ROLE_KEY`, `TENANT_HEADER_SECRET`: 0 archivos (`appSecret` es el nombre del campo del formulario, falso positivo ya aceptado). Borrar el directorio y restaurar `tsconfig.json`.
- [ ] **Step 4:** `bash scripts/verify-cache-headers.sh` (exit 0) y `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` (ahora 0050→0026): PASS.
- [ ] **Step 5: Informe, checkpoint, spec y memoria:** `FASE-7-INFORME.md` autosuficiente (tabla de tareas y commits, revisiones, migraciones y su estado en hospedado, cifras de gates, rulings, riesgos, **qué no se probó**: Graph real, pilot, pentest, carga en hospedado, visuales), checkpoint con handoff al go/no-go humano, sección 27 de la spec, nota de memoria con "F7 cerrada en local; falta review final opus, aplicar 0049–0050 y el piloto humano".
- [ ] **Step 6: Commit** `docs(f7): informe de salida, checklist de producción y checkpoint`.
- [ ] **Step 7: Review final de rama (opus)**, una sola, sobre todo `git diff <base-F7>..HEAD`: foco en T1, T2, T4 y en que ningún cupo ni verificación se pueda saltar; una única ola de fixes, solo Critical e Important.

---

## Fuera de alcance / aparcado (con motivo)

| Ítem | Motivo |
|---|---|
| Cobro y proveedor de pago (P1), pasarela, facturación | Decisión del usuario: fuera de esta rama. F7 aplica los límites, no cobra |
| Lectura de registros de negocio por soporte | Decisión del usuario: soporte queda solo diagnóstico |
| Revisión adversarial independiente, pentest manual, piloto real | No los hacen agentes: T10 entrega checklist y T12 el go/no-go; son pasos humanos |
| Revisión legal real, asesor (P6), registro AAIP | Los borradores de T10 son insumo; la firma es humana |
| Modelo de app de Meta por ONG (P4), SVG de MiONG (P8), `manifest` web | Decisiones o insumos del producto/usuario |
| Cutover real de TGG, retiro de la cuña `/api/webhooks/meta` y variables de Meta, medir `instagram-sync` con Graph real | Dependen de credenciales y ventana del usuario; están en `integraciones-meta.md` y en el checklist de T12 |
| Pruebas visuales en navegador real, envío real de Resend, Vercel real al quitar dominios, MFA con clic humano, purga de Auth en el hospedado | No automatizables acá; quedan como ítems del checklist de T12 |
| Invalidación entre instancias con infraestructura (Redis/pub-sub) | T7 la resuelve por TTL cortos más RLS; infraestructura nueva no se justifica con una ONG |
| `auth.audit_log_entries` conserva emails tras la purga | No se puede tocar GoTrue; se declara en el DPA borrador (T10) |
| Minors de F4/F3 que exigen editar migraciones aplicadas (`allowed_mime_types` de bucket, rol más estrecho del sitio público, expiry de dominios sin `updated_at`) | Prohibido editar 0001–0048; si valen la pena van a una migración 0051+ en una fase posterior |
| Borrar logos huérfanos, `no-literals` sobre `.md`/`.json`/`public`, superadmin sin factor, carrera del throttle MFA, flood de hosts desconocidos, firma v2 con timestamp, test de carrera de dominios inestable, tipar helpers `Pick<TenantDb,"from">`, regla de auditoría para `revalidatePath` | Riesgo bajo con una sola ONG de piloto; el pentest humano puede reabrirlos. Se listan en el informe |
| `p_n` sin validar y `console.warn` por bump en `usage_bump` | `usage_bump` ya valida `p_n ≥ 0` (0047); el ruido de log es cosmético |
| Botón "Generar token" de verificación, UI de reintentos | Mejora de UX, no endurecimiento |
| `performance.db` "agenda del día" flaky del planner | Investigar un índice por tenant es optimización; sigue como flaky conocido |
| `getCaja` con paginación completa | T8 cierra solo el saldo por SQL; la lista ya trunca a 200 |

## Self-review

- **Cobertura:** cupos (T1–T3), Meta I1 y carrera/lock (T4), 401/403/190/10/200, scripts y no-env (T5), F6 (T6–T8), F4/F3 (T8–T9), entregables (T10–T12); lo no cubierto está en la tabla.
- **Tipos consistentes:** `QuotaKind`, `assertQuota`, `getQuotaSummary` (T2) los usa T3; `raise_platform_alert` y `finance_account_balances` (T1) los usan T6 y T8; `isCredentialFailure` (T5) lo usa `send-for-tenant`.
- **Proporción:** el plan describe firmas, nombres de tests y valores; los cuerpos los escribe el implementador.
