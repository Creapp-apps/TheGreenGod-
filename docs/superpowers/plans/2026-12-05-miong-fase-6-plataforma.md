# MiONG Fase 6 — Plataforma — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el superadmin de MiONG pueda dar de alta una ONG de punta a punta desde el panel, suspenderla, reactivarla, cancelarla, exportarla y purgarla, asignarle un plan con límites, ver su consumo, y que toda acción de plataforma quede auditada y las alertas queden persistidas.

**Architecture:** Las transiciones de estado y la purga viven en funciones SQL `security definer` solo para `service_role` (una sola puerta, con la auditoría en la misma transacción); la aplicación las llama desde módulos de `src/lib/platform/` (lista blanca del cliente de plataforma) y el panel en `/plataforma` aplica un mapa de capacidades por rol de plataforma (`owner`, `support`, `readonly`) en cada acción. El alta es una secuencia idempotente de pasos reintentables que deja la ONG en `provisioning` hasta el último paso. Soporte es un diagnóstico de solo lectura habilitado por la ONG y con vencimiento corto.

**Tech Stack:** Next.js (versión con cambios de ruptura: leer `node_modules/next/dist/docs/` antes de tocar rutas), Supabase/Postgres local, Vitest, Resend (ya integrado), `fflate` u otra librería ZIP ya presente en `package.json` (si no hay ninguna, `fflate`).

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§7.4, §11.1–11.4, §13 Fase 6, §5.1). Entradas: `docs/superpowers/CHECKPOINT-miong.md` (diferidos de la F6) y `docs/superpowers/spikes/FASE-5-INFORME.md`.

## Decisiones de producto de este plan (rulings; el usuario las puede cambiar al revisar)

- **Roles de plataforma:** `owner` = todo; `support` = lectura, diagnóstico de soporte y reenviar invitación; `readonly` = solo lectura. Se aplican con `requirePlatformRole` en **cada** acción (hoy no se usa en ninguna).
- **Retención:** 90 días entre cancelar y purgar (`purge_after = cancelled_at + 90 días`), configurable por ONG al cancelar (30–365). Reactivar una cancelada dentro del plazo está permitido.
- **Planes:** un plan sembrado "Piloto" sin topes. Los planes se editan desde el panel. Solo se aplican los topes que la F5 ya mide (`messages_month`, `nlu_month`, `hard_block`); los cupos de usuarios staff, socios y almacenamiento de la spec §11.2 quedan para la F7. **Sin cobro** (P1 abierta).
- **Soporte:** diagnóstico de solo lectura (estado, plan, límites, uso, estado de integraciones sin secretos, conteos por tabla, alertas, usuarios con email y rol) **sin registros de negocio** (socios, pacientes, mensajes). La ONG lo habilita en Ajustes → Soporte; cada acceso exige motivo y vence en ≤ 60 minutos; el Presidente ve quién entró, cuándo y por qué. Lectura de registros de negocio queda para la F7.
- **Alta sin correo configurado:** si `RESEND_API_KEY` falta, el panel muestra el enlace de invitación del Presidente una sola vez para que el superadmin lo pase a mano (nunca se loguea).
- **Exportación:** ZIP con un CSV por tabla de la ONG y sus archivos de Storage, guardado en un bucket privado de plataforma y entregado con URL firmada de 24 h; se registra en la auditoría.

## Global Constraints

- `tenant_id` nunca de body/query/header/cookie en acciones de ONG; en acciones de plataforma el id de la ONG objetivo sale de un parámetro UUID validado **y** se re-lee del servidor antes de actuar (nunca se confía en nombres ni slugs del cliente).
- Toda acción de plataforma: `requirePlatformRole(...)` primero, luego validar, luego actuar, luego auditar. Solo `owner` cambia estados, planes y límites.
- `platform_audit_log`: solo-agregar (sin `update` ni `delete` para ningún rol, ni siquiera `service_role` por política/trigger), **sin clave foránea restrictiva a `tenants`** (sobrevive a la purga), con actor, ONG, acción, motivo, IP y fecha; sin PII ni datos de salud.
- El cliente de plataforma solo en archivos de `PLATFORM_DB_ALLOWLIST` (cada archivo nuevo se suma con su motivo; el escáner de AST lo verifica). Tablas nuevas de plataforma van en `NotTenantDb`/`NON_TENANT_RELATIONS`, sin permisos para `tenant_service`, con RLS forzada y `revoke all … from anon, authenticated, tenant_service, public`.
- Migraciones desde `0048`, cada una con su bloque `rollback-00NN`, y la lista de tablas de `scripts/verify-tenant-migration.sql` actualizada. La matriz de `tenant_service` solo se regenera con el script.
- `app-idor.db.test.ts` exige un caso por **cada** acción o ruta nueva (incluida la ruta del cron de purga y las acciones de Ajustes → Soporte); `cache-audit.ts` exige clasificar todo caché de módulo nuevo.
- Textos en es-AR; documentos persistidos en prosa normal; commits terminan con las líneas de atribución vigentes. Sin push ni PR en esta fase. Sin cobro.
- Política de costo: opus con review completa en T1, T2, T3, T4 y T7 (migraciones, acciones que cruzan ONG, alta, purga, resolución de ONG no activa); sonnet con una review por grupo en el resto; T9 y T10 sin review propia; review final de rama con opus y una sola ola de fixes. Un solo implementador a la vez en el árbol (lección de la F5).

## Review Focus

1. Un `support` o `readonly` autenticado con MFA intenta suspender, cambiar plan o cancelar: 404 sin efecto y sin entrada de auditoría de "éxito" (T2, T5).
2. Alta con falla a mitad (por ejemplo, el correo o el slug): la ONG queda en `provisioning`, el reintento no duplica filas ni usuarios, y una ONG en `provisioning` nunca recibe tráfico (T3).
3. Purga de una ONG con un solo Presidente (trigger `ultimo_presidente`), con usuarios en Auth, archivos en Storage y dominio en Vercel: no deja huérfanos, no toca a otra ONG y deja una entrada de auditoría que sobrevive (T1, T4).
4. Suspender y reactivar: caché de host, de estado y de enlaces se invalidan al instante y las sesiones previas de la ONG dejan de servir (T2, T7).
5. Acceso de soporte: sin habilitación de la ONG, con grant vencido o con grant de otra ONG, no entra; el Presidente ve cada acceso (T6).
6. Cancelar una ONG no la purga antes de `purge_after`; reactivar dentro del plazo cancela la purga programada (T1, T4).

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `supabase/migrations/0048_platform_core.sql` | `plans`, `tenants.plan_id/purge_after/status_reason`, `platform_audit_log`, `platform_alerts`, `support_access_settings`, `support_access_grants`, `set_tenant_status`, `purge_tenant_rows` |
| `src/lib/platform/capabilities.ts` | Mapa rol de plataforma → capacidades |
| `src/lib/platform/audit.ts`, `alerts.ts` | `recordAudit`, `raiseAlert` (persistentes, con dedupe) |
| `src/lib/platform/admin.ts` | Listar/leer ONG, cambiar estado (con invalidación de cachés y revocación de sesiones), planes y límites |
| `src/lib/platform/provision.ts` | Alta idempotente de ONG |
| `src/lib/platform/purge.ts`, `export.ts`, `storage-admin.ts` | Exportación, purga y operaciones de Storage de plataforma |
| `src/lib/platform/support.ts` | Habilitación, grants y diagnóstico de soporte |
| `src/app/plataforma/**` | Panel: lista, alta, detalle, planes, alertas, auditoría, soporte |
| `src/app/admin/ajustes/soporte/**` | Interruptor y registro de accesos de soporte (permiso `soporte`, Presidente) |
| `src/app/api/cron/purga/route.ts` | Purga programada de ONG canceladas vencidas |
| `src/app/(public)/servicio-no-disponible` y ajuste en `src/proxy.ts`, `src/lib/tenant/lookup.ts` | Página de ONG suspendida con su marca |

---

### Task 1: Migración 0048 — núcleo de plataforma (opus, review completa)

**Files:**
- Create: `supabase/migrations/0048_platform_core.sql`, `supabase/tests/isolation/platform-core.db.test.ts`
- Modify: `src/lib/tenant/db.ts` (`NotTenantDb` y `NON_TENANT_RELATIONS`), tipos generados, `docs/runbooks/tenancy-rollback.md` (`rollback-0048`), `scripts/rollback-tenancy-rehearsal.sh`, `scripts/verify-tenant-migration.sql`

**Interfaces:**
- Produces (SQL):
  - `plans(id uuid pk, name text unique, messages_month bigint, nlu_month bigint, hard_block boolean not null default false, active boolean not null default true, created_at, updated_at)`; fila sembrada `Piloto` sin topes; `tenants.plan_id uuid references plans(id)` (TGG queda con `Piloto`), `tenants.purge_after timestamptz`, `tenants.status_reason text`.
  - `platform_audit_log(id bigint identity pk, at timestamptz default now(), actor_id uuid, actor_role text, tenant_id uuid null (sin FK), action text not null, reason text, ip text, meta jsonb not null default '{}')`; trigger que rechaza `UPDATE` y `DELETE` (también para `service_role`); `meta` sin PII.
  - `platform_alerts(id bigint identity pk, at, tenant_id uuid null (sin FK), kind text, severity text check in ('info','warning','critical'), dedupe_key text, count int default 1, last_at, resolved_at, meta jsonb)` con índice único parcial `(dedupe_key) where resolved_at is null`.
  - `support_access_settings(tenant_id uuid pk references tenants on delete cascade, enabled boolean not null default false, updated_at, updated_by uuid)`; `support_access_grants(id uuid pk, tenant_id uuid references tenants on delete cascade, admin_id uuid, reason text not null, granted_at, expires_at (≤ granted_at + 60 min por check), revoked_at)`.
  - `set_tenant_status(p_tenant uuid, p_to text, p_reason text, p_retention_days int default 90) returns void` (`security definer`, `search_path` fijo, solo `service_role`): transiciones permitidas `provisioning→active`, `active→suspended`, `suspended→active`, `active|suspended→cancelled` (fija `cancelled_at` y `purge_after = now() + p_retention_days`), `cancelled→active|suspended` si `purge_after` no venció (limpia `purge_after`); cualquier otra transición lanza `invalid_transition`; nunca opera sobre `_platform`; fija `suspended_at`/`cancelled_at`; `updated_at`.
  - `purge_tenant_rows(p_tenant uuid) returns jsonb` (`security definer`, solo `service_role`): exige `status = 'cancelled'` y `purge_after <= now()`; marca `set local app.tenant_purge = 'on'` (el trigger `ultimo_presidente` lo respeta); borra las filas de **todas** las tablas con `tenant_id` en orden de dependencias y devuelve conteos por tabla; **no** borra la fila de `tenants` (queda `cancelled` con `purged_at`, para conservar el slug reservado); agrega la columna `tenants.purged_at`.
- RLS forzada y `revoke all … from anon, authenticated, tenant_service, public; grant all … to service_role` en todas las tablas nuevas (patrón de 0046/0047).

- [ ] **Step 1: Tests de base (fallan)** en `platform-core.db.test.ts`: `anon/authenticated/tenant_service no acceden a ninguna tabla nueva ni ejecutan las funciones`; `set_tenant_status: cada transición permitida funciona y fija sus fechas`; `transición inválida (cancelled→provisioning, _platform) lanza invalid_transition`; `cancelar fija purge_after = +p_retention_days`; `reactivar una cancelada vencida lanza`; `platform_audit_log rechaza UPDATE y DELETE incluso como service_role`; `el log sobrevive al borrado de una ONG de prueba`; `purge_tenant_rows lanza si la ONG no está cancelada o no venció`; `purge_tenant_rows con ONG A cancelada y vencida borra solo filas de A (conteos por tabla; B y TGG intactas; incluye un Presidente único)`; `support_access_grants rechaza expires_at > granted_at + 60 min`; `unicidad del dedupe_key abierto`; `el test de completitud de tablas conoce las tablas nuevas`.
- [ ] **Step 2: Correr** `pnpm db:reset && pnpm exec vitest run -c vitest.db.config.ts supabase/tests/isolation/platform-core.db.test.ts` → FAIL.
- [ ] **Step 3: Escribir la migración** y modificar el trigger `ultimo_presidente` para respetar `app.tenant_purge`; actualizar `NotTenantDb`, `NON_TENANT_RELATIONS`, tipos (`pnpm db:types`), el bloque de reversa y los scripts de verificación y ensayo.
- [ ] **Step 4: Correr** el test, el guardián de completitud, `tsc` y `pnpm test:db` de los archivos tocados → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): migración 0048 con planes, auditoría, alertas, soporte, transición de estado y purga`.

---

### Task 2: Servicios de plataforma — roles, auditoría, alertas y administración de ONG (opus, review completa)

**Files:**
- Create: `src/lib/platform/capabilities.ts`, `audit.ts`, `alerts.ts`, `admin.ts` y sus tests, `supabase/tests/isolation/platform-admin.db.test.ts`
- Modify: `src/lib/platform/allowlist.ts` (entradas con motivo), `src/lib/tenant/host-cache.ts`/`db.ts`/`platform/tenants.ts` solo para exponer una función de invalidación por ONG si no existe, `src/lib/tenant/cache-audit.ts`

**Interfaces:**
- Produces:
  - `type Capability = "tenants:read" | "tenants:write" | "plans:write" | "support:read" | "support:invite" | "audit:read" | "alerts:read" | "alerts:resolve"`; `can(role: PlatformRole, cap: Capability): boolean` (`owner` todas; `support`: `tenants:read`, `support:read`, `support:invite`, `audit:read`, `alerts:read`; `readonly`: `tenants:read`, `audit:read`, `alerts:read`); `requirePlatformCapability(cap): Promise<{ id: string; role: PlatformRole }>` (envuelve `requirePlatformAdmin`; sin la capacidad → `notFound()`).
  - `recordAudit(entry: { actor: { id: string; role: PlatformRole }; tenantId?: string; action: string; reason?: string; ip?: string; meta?: Record<string, string | number | boolean> }): Promise<void>` (rechaza `meta` con claves o valores que parezcan emails, teléfonos o tokens: lista corta de patrones); `raiseAlert(a: { kind: string; severity: "info"|"warning"|"critical"; tenantId?: string; dedupeKey: string; meta?: Record<string, string|number|boolean> }): Promise<void>` (suma al contador si hay una abierta con el mismo `dedupeKey`); `listAlerts(filter)`, `resolveAlert(id, actor)`.
  - `admin.ts`: `listTenants(): Promise<TenantSummary[]>` (id, slug, nombre, estado, plan, uso del mes por métrica con su tope, `purgeAfter`); `getTenantDetail(id)`; `changeTenantStatus(actor, tenantId, to: "active"|"suspended"|"cancelled", reason: string, retentionDays?: number): Promise<void>` (llama a `set_tenant_status`, **audita**, invalida hostCache/activeCache/siteBase/integraciones de esa ONG, y al suspender o cancelar revoca las sesiones de todos los usuarios de la ONG vía Auth admin); `assignPlan(actor, tenantId, planId)` (copia `messages_month`, `nlu_month`, `hard_block` a `tenant_limits`); `upsertPlan(actor, input)`; `setTenantLimitsOverride(actor, tenantId, limits)`.

- [ ] **Step 1: Tests (fallan).** `capabilities.test.ts`: tabla completa rol × capacidad; `requirePlatformCapability` sin la capacidad → `notFound` (mocks de `requirePlatformAdmin`). `audit.test.ts`: `rechaza meta con un email`; `no loguea el motivo en consola`. `alerts.test.ts`: `dos alertas con el mismo dedupeKey suman count`; `resolver abre una nueva en la siguiente`. `admin.test.ts` (cliente de plataforma mockeado): `changeTenantStatus llama a set_tenant_status, luego audita, luego invalida cachés, y revoca sesiones al suspender`; `si set_tenant_status lanza no se audita éxito ni se invalidan cachés`; `no se puede operar _platform`; `assignPlan copia los topes`. Base (`platform-admin.db.test.ts`): suspender a A deja a A sin acceso por RLS y a B intacta; reactivar restaura; cancelar fija `purge_after`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** (todos `import "server-only"`; las entradas de allowlist con su motivo; los cachés nuevos clasificados en `cache-audit.ts`).
- [ ] **Step 4: Correr** unitarios, la base, `allowlist.test.ts`, `cache-audit.test.ts`, `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): capacidades por rol, auditoría, alertas y administración de ONG`.

---

### Task 3: Alta de ONG idempotente (opus, review completa)

**Files:**
- Create: `src/lib/platform/provision.ts`, `provision.test.ts`, `src/lib/platform/neutral-defaults.ts` (+test), `supabase/tests/isolation/provision.db.test.ts`
- Modify: `src/lib/platform/allowlist.ts`, `src/lib/identity/reset.ts`/`users.ts` solo si hace falta una base de enlace explícita (el hallazgo: `requestLinkBase` devuelve `null` desde el host de plataforma)

**Interfaces:**
- Produces: `provisionTenant(actor, input: { slug: string; name: string; legalName?: string; cuit?: string; presidentEmail: string; presidentName: string; planId?: string }): Promise<{ tenantId: string; status: "active" | "provisioning"; inviteLink: string | null; steps: Array<{ step: string; ok: boolean }> }>`. Pasos, cada uno idempotente (se pueden repetir sin duplicar): (1) validar slug (`isValidSlug`, no reservado, no en `tenant_slug_redirects` bloqueado), (2) fila `tenants` en `provisioning`, (3) `tenant_branding` con `BASE_PALETTE` y `display_name = name`, (4) `business_settings` con los valores neutros de `neutral-defaults.ts`, (5) `tenant_counters`, (6) `tenant_limits` desde el plan (default `Piloto`), (7) dominio de plataforma `<slug>.<MIONG_ROOT_DOMAIN>` en `tenant_domains` (kind `platform`, verificado, primario), (8) primer Presidente: usuario de Auth con alias + `tenant_users` + `profiles.role = 'presidente'` **por el camino de plataforma** (la ONG aún no está `active`, así que `getTenantDb` no sirve) + invitación con enlace de 24 h armado con la base explícita `https://<slug>.<MIONG_ROOT_DOMAIN>`, (9) `set_tenant_status(active)`. Si un paso falla: la ONG queda `provisioning`, se registra la falla en la auditoría (sin PII) y `provisionTenant` con el mismo `slug` y `presidentEmail` **reanuda** desde el primer paso incompleto. Si `RESEND_API_KEY` falta, `inviteLink` trae el enlace (una sola vez; nunca se loguea).
- `neutral-defaults.ts`: `NEUTRAL_BUSINESS_SETTINGS(name)` devuelve las claves `organization`, `site_copy`, `landing_media` y `business_hours` sin ningún dato de TGG (textos genéricos con `{{ong.name}}`, sin imágenes de TGG, horario siempre abierto); un test falla si algún valor contiene el nombre, correo o teléfono de TGG o una ruta a `public/landing` de TGG.

- [ ] **Step 1: Tests (fallan):** `slug reservado o inválido → error es-AR sin crear nada`; `slug ya usado → error`; `alta completa crea las filas esperadas y deja la ONG active` (base real); `falla en el paso 8 deja provisioning, sin Presidente duplicado al reintentar`; `reintento con el mismo slug y email reanuda`; `reintento con el mismo slug y OTRO email del Presidente → error (no secuestra una ONG en provisioning)`; `una ONG en provisioning no resuelve por host` (lookup devuelve null); `el invite link usa la base de la ONG y no la del host de plataforma`; `ningún valor neutro contiene datos de TGG`; `el log de auditoría no contiene el email`; `sin RESEND_API_KEY devuelve inviteLink y nada se loguea`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.**
- [ ] **Step 4: Correr** unitarios, base, `allowlist.test.ts`, `no-literals.test.ts`, `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): alta de ONG idempotente con valores neutros y primer Presidente`.

---

### Task 4: Exportación, purga y cron de purga (opus, review completa)

**Files:**
- Create: `src/lib/platform/storage-admin.ts`, `export.ts`, `purge.ts` y tests, `src/app/api/cron/purga/route.ts` (+test), `supabase/tests/isolation/purge.db.test.ts`
- Modify: `vercel.json` (cron `/api/cron/purga`, `0 5 * * *`), `src/lib/platform/allowlist.ts`, `src/lib/tenant/storage.ts` solo si hace falta reutilizar sus helpers de ruta

**Interfaces:**
- Produces:
  - `storage-admin.ts`: `listPrefix(bucket: TenantBucket, tenantId: string): Promise<string[]>`, `downloadObject(bucket, path)`, `removePrefix(bucket, tenantId): Promise<number>`; todo restringido al prefijo `<tenantId>/` con `assertTenantPath`; funciona con ONG no activa (camino de plataforma). Bucket privado `platform-exports` (se crea en la migración 0048 o en este task si falta; sin acceso para roles de ONG).
  - `export.ts`: `exportTenant(actor, tenantId): Promise<{ url: string; expiresAt: string; tables: number; files: number }>` (genera el ZIP con un CSV por tabla de `TENANT_TABLES` más `tenants` y `tenant_users` sin hashes ni secretos, y los archivos de los 5 buckets; excluye `tenant_integrations.secrets_encrypted`; sube a `platform-exports/<tenantId>/<fecha>.zip`; URL firmada de 24 h; audita). Un test garantiza que ningún CSV contiene `secrets_encrypted` ni `token_hash`.
  - `purge.ts`: `purgeTenant(tenantId): Promise<{ tables: Record<string, number>; files: number; authUsers: number; domains: number }>` en este orden: verificar `cancelled` y `purge_after` vencido (la función SQL lo vuelve a exigir) → quitar dominios del proveedor (`removeDomain` de Vercel, tolerando "no existe") → borrar `secrets` (`tenant_integrations`) → `removePrefix` en los 5 buckets y en `platform-exports` → borrar usuarios de Auth de la ONG (vía `tenant_users`) → `purge_tenant_rows` → marcar `purged_at` → auditar con conteos. Idempotente: se puede repetir tras una falla a mitad.
  - Cron `GET /api/cron/purga`: `isCronAuthorized`, lista ONG `cancelled` con `purge_after <= now()` y `purged_at is null`, usa `runFanout` (aislado por ONG, tope de 3 ONG por corrida, `hardDeadlineMs` 55 000), responde solo conteos.

- [ ] **Step 1: Tests (fallan):** unit: `removePrefix rechaza rutas con ../ y prefijos de otra ONG`; `exportTenant no incluye secretos`; `purgeTenant se niega si la ONG no está cancelada o no venció` (y no toca nada); `purgeTenant repetido tras falla a mitad completa sin error`; `el cron: 401 sin secret`, `solo procesa canceladas vencidas`, `una ONG que falla no frena a la otra`, `respuesta solo con conteos`. Base (`purge.db.test.ts`): ONG A con un Presidente único, usuarios de Auth, archivos en los 5 buckets y una integración → purga completa: no quedan filas con su `tenant_id`, ni objetos bajo `A/`, ni `auth.users` de A; **B y TGG intactas con los mismos conteos y hashes**; la entrada de auditoría sobrevive; la ONG A conserva su fila `cancelled`/`purged_at` y su slug sigue reservado; una ONG cancelada pero NO vencida no se purga (Review Focus 6).
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** Leer `node_modules/next/dist/docs/` antes de la ruta de cron.
- [ ] **Step 4: Correr** unitarios, base, `tsc`, `lint`, `allowlist.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): exportación y purga verificable de ONG canceladas con cron diario`.

---

### Task 5: Panel de plataforma (grupo A, sonnet con review de grupo)

**Files:**
- Create: `src/app/plataforma/(panel)/layout.tsx` (barra con navegación y rol), `.../page.tsx` (lista de ONG reemplaza el panel vacío), `.../ong/nueva/{page,actions}.tsx`, `.../ong/[id]/{page,actions}.tsx`, `.../planes/{page,actions}.tsx`, `.../auditoria/page.tsx`, `.../alertas/{page,actions}.tsx` y componentes en `src/components/plataforma/*` con sus tests
- Modify: `src/app/plataforma/page.tsx` (se mueve al grupo `(panel)` si hace falta), `supabase/tests/isolation/idor-cases.ts`

**Interfaces:**
- Consumes: `requirePlatformCapability`, `listTenants`, `getTenantDetail`, `changeTenantStatus`, `assignPlan`, `upsertPlan`, `provisionTenant`, `exportTenant`, `listAlerts`, `resolveAlert`.
- Produces: pantallas con capacidades aplicadas **en el servidor** (los botones que el rol no puede usar no se renderizan, pero lo que cuenta es el chequeo de cada acción): lista (estado, plan, uso con barra por métrica contra su tope, filtros por estado), alta (formulario con validación y resultado por paso, enlace de invitación si no hay correo), detalle (estado y motivo, plan y límites con override, consumo del mes, integraciones **solo conectado/desconectado**, dominios en solo lectura, acciones Suspender/Reactivar/Cancelar con motivo obligatorio y confirmación con el slug tipeado, Exportar, auditoría de esa ONG), planes (alta y edición), alertas (abiertas, resolver) y auditoría global (paginada). Acciones: `provisionTenantAction`, `changeStatusAction`, `assignPlanAction`, `savePlanAction`, `exportTenantAction`, `resolveAlertAction`.

- [ ] **Step 1: Tests (fallan):** por acción: `rol sin capacidad → notFound antes de tocar datos` (support y readonly en `changeStatusAction`, `assignPlanAction`, `savePlanAction`, `provisionTenantAction`); `tenantId inválido (no UUID) → error es-AR`; `suspender exige motivo ≥ 10 caracteres y el slug tipeado coincide`; `la acción re-lee la ONG del servidor y no confía en el nombre del cliente`; componentes: `un support no ve los botones de escritura`; `la lista muestra la barra de uso contra el tope y "sin tope" cuando es nulo`; `la integración nunca muestra valores`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** con `PlatformCard` y la marca MiONG fija (`MIONG_BRAND`); textos es-AR.
- [ ] **Step 4: IDOR/inventario:** un caso en `idor-cases.ts` por **cada** acción nueva (kind `platform`, razón ≥ 20 caracteres: desde un host de ONG o sin sesión de plataforma devuelve redirect/404 y B/C/`_platform` quedan intactos).
- [ ] **Step 5: Correr** unitarios, `app-idor.db.test.ts`, `tsc`, `lint` → PASS.
- [ ] **Step 6: Commit** `feat(plataforma): panel de superadmin con alta, estados, planes, alertas y auditoría`.

---

### Task 6: Soporte con acceso temporal (grupo A, sonnet con review de grupo)

**Files:**
- Create: `src/lib/platform/support.ts` (+test), `src/app/admin/ajustes/soporte/{page,actions,messages}.ts(x)` (+test), `src/components/admin/ajustes/soporte-form.tsx`, `src/app/plataforma/(panel)/ong/[id]/soporte/{page,actions}.tsx`, `supabase/tests/isolation/support.db.test.ts`
- Modify: `src/lib/auth/permissions.ts` (permiso `soporte`, solo Presidente), `src/components/admin/ajustes/ajustes-nav.tsx`, `idor-cases.ts`, `allowlist.ts`

**Interfaces:**
- Produces: `setSupportEnabled(tenantId, enabled, actorId): Promise<void>` (acción de ONG; `tenantId` de la sesión); `listSupportGrants(tenantId)` (el Presidente ve admin, motivo, momento, vencimiento); `requestSupportGrant(actor, tenantId, reason: string, minutes: number ≤ 60): Promise<{ grantId: string; expiresAt: string }>` (rol `owner` o `support`; si la ONG no habilitó soporte → error sin crear grant; audita); `getSupportDiagnostics(actor, tenantId, grantId): Promise<SupportDiagnostics>` (exige grant vigente, no revocado y **de esa ONG**; devuelve estado, plan, límites, uso, estado de integraciones sin secretos, conteos por tabla, alertas abiertas, usuarios con email y rol; **nunca** registros de negocio; audita cada lectura); `revokeSupportGrant(...)` (la ONG o plataforma).

- [ ] **Step 1: Tests (fallan):** `sin habilitación de la ONG no se crea grant` (Review Focus 5); `grant vencido → no entra`; `grant de la ONG A no sirve para B`; `readonly no puede pedir grant`; `minutes > 60 → error`; `el diagnóstico no contiene ninguna columna de socios, pacientes ni mensajes` (comprobación estructural sobre las claves devueltas); `cada lectura audita`; `el Presidente de A ve solo los grants de A`; `deshabilitar revoca los grants vigentes`; acciones de ONG con `requirePermission("soporte")` primero y `tenantId` de la sesión.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** (es-AR; el panel de la ONG deja claro qué ve soporte).
- [ ] **Step 4: IDOR:** un caso por acción nueva de ONG y de plataforma.
- [ ] **Step 5: Correr** unitarios, base, `app-idor.db.test.ts`, `tsc`, `lint` → PASS.
- [ ] **Step 6: Commit** `feat(plataforma): soporte de solo lectura con habilitación de la ONG y vencimiento`.

---

### Task 7: ONG suspendida con su marca y efectos inmediatos (opus, review completa)

**Files:**
- Create: `src/app/(public)/servicio-no-disponible/page.tsx` (+test), `supabase/tests/isolation/suspended-surface.db.test.ts`
- Modify: `src/lib/tenant/lookup.ts` (resolución con `status`), `src/proxy.ts`, `src/lib/tenant/lookup.test.ts`, `src/proxy.test.ts`, `src/lib/mail/templates.ts` (aviso de suspensión y de cancelación al Presidente, con la marca de la ONG), `src/lib/platform/admin.ts` (envía el aviso tras el cambio de estado, sin fallar si el correo falla)

**Interfaces:**
- Produces: `resolveHost` devuelve además `{ kind: "inactive"; slug: string; name: string }` cuando el host corresponde a una ONG `suspended` o `cancelled` (nunca `provisioning` ni desconocida, que siguen en 404 uniforme); el proxy reescribe **toda** ruta pública de esa ONG a `/servicio-no-disponible` con estado HTTP 503 y `Cache-Control: private, no-store`, sin tocar `/api/webhooks` ni `/api/cron`; la página muestra el nombre y la marca de la ONG con un mensaje genérico (sin motivo ni fechas) y ningún dato de negocio; un host inventado sigue dando 404 rápido.

- [ ] **Step 1: Tests (fallan):** `host de ONG suspendida → 503 con la página y sin datos`; `ONG cancelada → igual`; `ONG en provisioning → 404 uniforme`; `slug inexistente → 404 idéntico en forma y tiempo`; `la marca mostrada es la de esa ONG y no la de otra (A/B/A/B)`; `/admin y /api siguen sin servir datos de una ONG suspendida`; `reactivar la ONG restablece el servicio sin esperar el TTL del caché de host` (usa la invalidación de T2); `el aviso por correo no incluye el motivo interno`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** Este cambio toca la resolución de ONG: no relajar ninguna de las garantías de la F3 (verificar `verify-cache-headers.sh` en T10).
- [ ] **Step 4: Correr** unitarios, base, `proxy.test.ts`, `tsc`, `lint` → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): página de servicio no disponible con la marca de la ONG suspendida y avisos`.

---

### Task 8: Alertas persistentes y deudas de la F5 (grupo B, sonnet con review de grupo)

**Files:**
- Modify: `src/lib/meta/webhook.ts` (alerta `webhook_identifier_mismatch` y firma inválida repetida), `src/lib/usage/usage.ts` (alerta `usage_soft_limit` y `usage_hard_limit` con dedupe diario; sin `console.warn` por cada bump), `src/lib/integrations/service.ts` (alerta `integration_unreadable`), `src/lib/tenant/*` donde se rechace un JWT de otra ONG (alerta `cross_tenant_session`), `src/app/api/cron/limpiar-borradores/route.ts` (reporta `skipped`), `src/app/api/cron/inactividad/route.ts` (rotación de ONG por `last_run_at` cuando hay más de 30 y sin reintento por minuto de `limit_reached`/`integration_missing`), los tests de cada uno

**Interfaces:**
- Consumes: `raiseAlert`. Contrato: **ninguna** alerta puede romper el camino principal (si `raiseAlert` falla se registra el error y se sigue), el `dedupeKey` incluye el tipo, la ONG y el día (por ejemplo `usage_soft_limit:<tenant>:<yyyy-mm-dd>:<metric>`), y `meta` no lleva PII.

- [ ] **Step 1: Tests (fallan):** `payload con identificador ajeno crea una alerta critical con dedupe`; `diez mensajes sobre el 80 % crean una sola alerta del día`; `si raiseAlert lanza, el webhook responde igual 200`; `limpiar-borradores incluye skipped`; `inactividad rota las ONG: dos corridas con 40 ONG y presupuesto para 30 procesan todas`; `limit_reached no se reintenta cada minuto`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.**
- [ ] **Step 4: Correr** los tests de los archivos tocados y `tsc`, `lint` → PASS.
- [ ] **Step 5: Commit** `feat(plataforma): alertas persistentes con dedupe y deudas de la F5 en crons y uso`.

---

### Task 9: Superadmin y MFA reales en el arnés, casos de rol y E2E (sin review propia)

**Files:**
- Modify: `supabase/tests/isolation/app-harness.ts` (modo `platform-admin-aal2`), `supabase/tests/isolation/fixtures.ts` (siembra de `platform_admins` con los 3 roles), `supabase/tests/isolation/idor-cases.ts`, `scripts/e2e-f3.sh` y `tests/e2e/*` (alta, suspender y reactivar de punta a punta), `docs/runbooks/e2e-fase-3.md`
- Create: `supabase/tests/isolation/platform-roles.db.test.ts`

**Interfaces:**
- Produces: un helper que crea un usuario `_platform` con fila en `platform_admins`, enrola un factor TOTP con `supabase/tests/isolation/totp.ts` y devuelve un jar de cookies en `aal2`; un caso por rol y por acción (`owner` puede, `support` y `readonly` reciben 404 sin efectos en la base).

- [ ] **Step 1: Tests (fallan):** `platform-roles.db.test.ts`: matriz rol × acción con el arnés real (alta, estado, plan, plan-assign, exportar, resolver alerta, pedir grant, leer auditoría); `sin aal2 → redirect a /plataforma/mfa`; `desde un host de ONG → 404`; `el rol no puede cambiarse por input`. E2E: alta de una ONG de prueba desde el panel con un `owner`, ingreso a su host con el Presidente invitado, suspender y comprobar 503 inmediato, reactivar y comprobar servicio, cancelar y comprobar que el cron de purga no la toca antes de `purge_after`.
- [ ] **Step 2: Correr** → FAIL donde falta. **Step 3: Implementar** el arnés y ajustar los casos.
- [ ] **Step 4: Correr** `pnpm test:db` completo, `pnpm test`, `pnpm e2e:f3` (jwt y filter) → PASS.
- [ ] **Step 5: Commit** `test(f6): superadmin con MFA real en el arnés, roles de plataforma y E2E del ciclo de vida`.

---

### Task 10: Salida de la fase (sin review propia; después, review final con opus)

**Files:**
- Create: `docs/superpowers/spikes/FASE-6-INFORME.md`, `docs/runbooks/plataforma.md` (alta, suspensión, cancelación, exportación, purga, soporte, qué hacer si el cron de purga falla)
- Modify: `docs/superpowers/CHECKPOINT-miong.md` (handoff a la Fase 7), spec (sección "Decisiones y estado tras la Fase 6"), `docs/runbooks/{tenancy-rollback,despliegue-fase-1,estado-hospedado}.md` (0048 pendiente), memoria `miong-multitenant.md`

- [ ] **Step 1: Gates reales, en este orden, cada uno en primer plano:** `pnpm db:reset`; `pnpm test:db`; `pnpm test`; `pnpm exec tsc --noEmit`; `pnpm lint`; `pnpm e2e:f3` (jwt y filter); `next build` con `NEXT_DIST_DIR=.next-f6-build` y variables mínimas más `grep` del bundle del navegador (`INTEGRATIONS_KEK`, `tenant_integrations`, `secrets_encrypted`, `platform_audit_log`, `purge_tenant_rows`, `set_tenant_status`: 0 archivos); `bash scripts/verify-cache-headers.sh`; `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` (reversa 0048→0026); `pnpm db:reset` final. Anotar cifras reales.
- [ ] **Step 2: Limpieza:** restaurar `tsconfig.json` si Next lo tocó, borrar `.next-f6-build`, sin procesos colgados.
- [ ] **Step 3: Documentar** (prosa normal): informe de la F6 (tareas y commits, 0048 con reversa y estado en el hospedado = pendiente, cifras, rulings, riesgos, diferidos por destino, qué no se probó: envío real de correo, Vercel real al quitar dominios, Storage hospedado, MFA en navegador real, purga sobre datos reales), checkpoint con handoff a la F7 (incluye los gates previos al piloto: verificar propiedad de ids públicos de Meta por Graph, cupos de staff/socios/almacenamiento, lectura de soporte de registros de negocio, cobro P1), spec, runbooks y memoria.
- [ ] **Step 4: Commit** `docs(miong): informe de salida de la Fase 6, checkpoint con handoff a la Fase 7 y runbooks`.
- [ ] **Step 5: Review final de rama con opus** (una sola ola de fixes) y su re-review acotado.

---

## Auto-revisión contra la spec

- §11.1 panel (listado, alta, estado, suspender/reactivar, cancelar, exportar, uso): T5, T2, T4. Aprovisionamiento transaccional e idempotente con compensaciones: T3 (reintentable en `provisioning`; "compensaciones" = reanudar, no deshacer, para no dejar usuarios de Auth huérfanos). Soporte con motivo y vencimiento visible para el Presidente: T6. Auditoría solo-agregar: T1, T2.
- §11.2 planes y límites aplicados (suave y duro): plan y asignación en T1/T2/T5; la aplicación de topes de mensajes y NLU ya está en F5; cupos de staff, socios y almacenamiento quedan explícitamente para la F7 (ruling).
- §11.3 suspensión con página genérica con la marca, cancelación con retención de 90 días, borrado verificable con constancia, exportación previa: T7, T4, T1. Derechos de las personas (`/eliminar-datos`) siguen por ONG sin cambios.
- §11.4 alertas de plataforma persistentes (webhook ajeno, acceso cruzado, firma repetida, límite alcanzado): T8; logs estructurados sin PII ya existen.
- §7.4 superadmin con MFA y sin sesión de superadmin dentro de una ONG: se mantiene; soporte es un diagnóstico, no una sesión dentro de la ONG.
- §13 F6, salida: "alta de punta a punta en minutos y sin intervención manual en la base; suspender corta todo; purga verificable": T3/T9 (alta y E2E), T7/T9 (suspender), T4 (purga con conteos y hashes de B/TGG intactos).
- Diferidos de la F4 y F5 que entran: creación de `tenant_branding` y contenido neutro (T3), `usage_bump`/`p_n` (ya hecho en F5; el `console.warn` por bump se reemplaza por alerta en T8), `skipped` en limpiar-borradores, rotación y reintentos de inactividad (T8), "Superadmin y MFA reales en el arnés" (T9), invalidación de cachés al cambiar estado y revocación de sesiones (T2).
- Fuera de alcance a propósito: cobro (P1), lectura de registros de negocio por soporte, cupos de staff/socios/almacenamiento, `getCaja` con suma SQL y los minors de dominios de la F3 (F7), verificación de ids públicos de Meta por Graph (gate del piloto).
- Consistencia de tipos: `Capability`, `PlatformRole`, `recordAudit`, `raiseAlert`, `changeTenantStatus`, `provisionTenant`, `purgeTenant`, `requestSupportGrant` se definen una vez (T2, T3, T4, T6) y los consumen T5, T7, T8 y T9 con el mismo nombre.
