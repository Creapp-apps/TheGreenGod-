# MiONG — Fase 1 (núcleo de tenancy en la base) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la base aísle a cada ONG por construcción: `tenant_id` en todas las tablas, claves y unicidades por ONG, política restrictiva `tenant_isolation` forzada, funciones/RPC/triggers por ONG, storage por prefijo y `anon` sin privilegios. The Green God pasa a ser la ONG n.º 1 sin cambios visibles.

**Architecture:** Migraciones SQL (0026…) sobre Supabase local, con bucles `DO` que recorren el catálogo para no repetir DDL tabla por tabla. Aislamiento = `tenant_id = current_tenant_id()` (claim `app_metadata.tenant_id` del JWT, o claim de primer nivel si `role = tenant_service`). Todo se prueba contra la base real **por la API real** (GoTrue + PostgREST), no con mocks. La guardia de la Fase 0 baja su línea base a lo justificado.

**Tech Stack:** Postgres 17 (Supabase local, CLI 3.5.0), pnpm, vitest (`pnpm test:db`), `pg`, `@supabase/supabase-js`, Next.js 16 (cambios mínimos de app).

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` — §5 (modelo), §6.1–6.4 (contrato de aislamiento), §12 (tests), §13 Fase 1, §14 (expandir/contraer), §20 (Q-B). Informe de la fase anterior: `docs/superpowers/spikes/FASE-0-INFORME.md` y `S1.md`, `S2.md`.

## Global Constraints

- Una migración por paso, **nunca** editar migraciones 0001–0025 ni las ya commiteadas de esta fase: correcciones en una migración nueva.
- Todo contra Supabase local (`pnpm db:start`, `pnpm db:reset`); nunca producción (spec §18.4). Cada migración nueva se prueba con `pnpm db:reset` desde cero.
- Test primero (TDD estricto en seguridad, spec §18.2): ver el test fallar antes de escribir la migración.
- El tenant **nunca** se toma de un input del usuario (spec §4); solo del JWT o del servidor.
- Ninguna función `security definer` acepta `tenant_id` por parámetro y todas fijan `set search_path = public, pg_temp` (spec §6.2).
- Si hay duda de aislamiento: denegar (spec §18.5).
- ID de The Green God (ONG n.º 1), constante en todo el código y SQL: `00000000-0000-4000-8000-000000000001`, slug `the-green-god`.
- Texto visible nuevo en español rioplatense (es-AR). Commits terminan con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Suite que debe seguir verde al cierre de cada tarea: `pnpm exec tsc --noEmit -p .`, `pnpm lint`, `pnpm test` (1145) y `pnpm test:db`.
- Estado de partida (relevado): 29 tablas en `public`; 47 FK entre tablas de `public` (más `profiles.id → auth.users`); 70 políticas (todas `to authenticated`; **no hay políticas en `storage.objects`**: el storage lo usa el servidor con `service_role`); 2 vistas ya con `security_invoker=true` (`finance_account_balances`, `supply_stock`); 1 secuencia `dispensation_ticket_seq`; 1 trigger de auth `on_auth_user_created` → `handle_new_user`; 5 buckets (`doctor-photos`, `strain-images`, `landing-media` públicos; `finance-receipts`, `org-documents` privados); exclusion constraint `appointments_no_overlap` (btree_gist).

## Review Focus

1. **Bloqueo total tras activar RLS**: usuarios existentes sin `app_metadata.tenant_id` ven todo vacío y las acciones públicas (que insertan con `service_role`) fallan por `tenant_id` NOT NULL → debe resolverse con backfill de usuarios y el trigger de respaldo (Tasks 3, 6, 8).
2. **Función de rol con `profiles.tenant_id` alterado**: un perfil con tenant distinto al del token no debe ganar acceso (Task 6).
3. **Numeración de tickets bajo concurrencia** por ONG: sin saltos ni colisiones (Task 4).
4. **FK compuestas y `ON DELETE`**: al reemplazar cada FK se conserva su acción (`CASCADE`, `SET NULL`) y las `SET NULL` no deben anular también `tenant_id` (Task 4).
5. **Archivos de storage** de TGG apuntados por columnas que aún no llevan el prefijo de ONG (Tasks 7 y 8).

---

## File Structure

- `supabase/migrations/0026_tenancy_core.sql` — tablas `tenants`, `tenant_domains`, `tenant_counters`, fila de TGG, funciones base (Task 2).
- `supabase/migrations/0027_tenant_id.sql` — `tenant_id` en las 29 tablas, backfill, triggers, índices (Task 3).
- `supabase/migrations/0028_tenant_keys.sql` — unicidades por ONG, FK compuestas, tickets por ONG (Task 4).
- `supabase/migrations/0029_tenant_rls.sql` — políticas restrictivas y privilegios (Task 5).
- `supabase/migrations/0030_tenant_functions.sql` — funciones de rol, RPC y triggers por ONG (Task 6).
- `supabase/migrations/0031_tenant_storage.sql` — storage por prefijo y rutas (Task 7).
- `supabase/migrations/0032_tenant_users.sql` — `app_metadata.tenant_id` de usuarios y `handle_new_user` (Task 8).
- `supabase/migrations/0033_tenant_fixes.sql` — correcciones que revele la suite de la Task 9 (solo si hace falta).
- `supabase/tests/isolation/` — `fixtures.ts` (siembra de 3 ONG), `rest.ts` (clientes reales), `seed-catalog.ts`, y los `*.db.test.ts` de cada tarea.
- `src/lib/tenant/constants.ts` — `DEFAULT_TENANT_ID`, `DEFAULT_TENANT_SLUG`.
- Cambios de app mínimos: `src/app/admin/ajustes/roles/actions.ts`, y las 5 rutas de subida a storage.
- `docs/runbooks/tenancy-rollback.md` — reversa por migración.

---

### Task 1: Infraestructura de pruebas de aislamiento (siembra y clientes reales)

**Files:**
- Create: `supabase/tests/isolation/rest.ts`, `supabase/tests/isolation/fixtures.ts`, `supabase/tests/isolation/seed-catalog.ts`, `supabase/tests/isolation/fixtures.db.test.ts`

**Interfaces:**
- Produces (en `rest.ts`):
  - `type RestResult = { status: number; rows: unknown[]; error?: string }`
  - `interface Rest { select(table: string, query?: string): Promise<RestResult>; insert(table: string, row: object): Promise<RestResult>; update(table: string, match: string, patch: object): Promise<RestResult>; remove(table: string, match: string): Promise<RestResult>; rpc(fn: string, args: object): Promise<RestResult> }`
  - `function restAs(token: string | null): Rest` (null = solo `apikey` anónima; usa `REST_URL` y `ANON_KEY` de `pnpm exec supabase status -o env`).
  - `function serviceRest(): Rest` (con `SERVICE_ROLE_KEY`).
  - `function signTenantServiceJwt(tenantId: string | null, ttlSec?: number): string` (HS256 con `JWT_SECRET`, `role = "tenant_service"`, claim de primer nivel `tenant_id`).
- Produces (en `fixtures.ts`):
  - `type TenantKey = "A" | "B" | "C"`; `type RoleKey = "presidente" | "administracion" | "tesoreria" | "medico" | "paciente"`.
  - `const TENANTS: Record<TenantKey, { id: string; slug: string; status: "active" | "suspended" }>` — IDs fijos (A `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`, B `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`, C `cccccccc-cccc-4ccc-8ccc-cccccccccccc`); C está `suspended`.
  - `type Seeded = { users: Record<`${TenantKey}:${RoleKey}`, { id: string; email: string; token: string }>; rowIds: Record<TenantKey, Record<string, string>> /* tabla → id de una fila sembrada */ }`
  - `function seedTenants(): Promise<Seeded>` (idempotente: borra y recrea lo sembrado por tenants A/B/C), `function cleanupTenants(): Promise<void>`.
  - `function asUser(s: Seeded, t: TenantKey, r: RoleKey): Rest`.
- Produces (en `seed-catalog.ts`): `const SEED_ORDER: { table: string; build(ctx: SeedCtx): Record<string, unknown> }[]` en orden de dependencias de FK, con una fila por tabla de `public` (las 29); `type SeedCtx = { tenantId: string; ids: Record<string, string>; users: Record<RoleKey, string> }`.

Esta tarea **no** modifica el esquema: en este punto las tablas aún no tienen `tenant_id`, así que `seedTenants()` queda preparada para insertar con `tenant_id` y esta tarea solo prueba la parte de usuarios y clientes.

- [ ] **Step 1: Test fallido** `fixtures.db.test.ts`:
  - `restAs(null).select("contacts")` responde 401/403 o `[]` (anónimo, hoy con grants);
  - `signTenantServiceJwt(A)` decodificado tiene `role = "tenant_service"` y `tenant_id = A` y `exp − iat ≤ 60`;
  - `seedTenants()` crea 15 usuarios (5 roles × 3 ONG) con `app_metadata.tenant_id` correcto y un `token` por usuario obtenido con `signInWithPassword`; los emails usan el dominio `.invalid`;
  - `SEED_ORDER` cubre **todas** las tablas de `public` salvo `tenants`, `tenant_domains` y `tenant_counters` (test que compara con `pg_tables`).
- [ ] **Step 2: Verlo fallar** — `pnpm test:db` → FAIL (módulos inexistentes).
- [ ] **Step 3: Implementar** `rest.ts`, `fixtures.ts` y `seed-catalog.ts` con las firmas de arriba. Los usuarios se crean con `auth.admin.createUser` (`email_confirm: true`, `app_metadata: { tenant_id }`); el rol de cada usuario se fija en `profiles.role` (la fila de `profiles` la crea el trigger `handle_new_user`). El catálogo siembra filas con datos mínimos válidos según los `not null` y `check` reales de cada tabla (leer las migraciones 0003–0025).
- [ ] **Step 4: Verlo pasar** — `pnpm test:db` → PASS (los casos de siembra de tablas con `tenant_id` quedan marcados `test.todo` hasta la Task 3).
- [ ] **Step 5: Commit** `test(aislamiento): infraestructura de siembra y clientes reales`.

---

### Task 2: Núcleo de tenancy — tablas y funciones base (migración 0026)

**Files:**
- Create: `supabase/migrations/0026_tenancy_core.sql`, `supabase/tests/isolation/tenancy-core.db.test.ts`
- Modify: `supabase/tests/isolation/guard.ts` (`PLATFORM_TABLES = ["tenants", "tenant_domains", "tenant_counters"]`), `supabase/tests/isolation/gaps.baseline.json` (solo si cambia lo esperado y con ledger)

**Interfaces:**
- Produces (SQL):
  - `public.tenants(id uuid pk default gen_random_uuid(), slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$'), name text not null, legal_name text, cuit text, status text not null default 'provisioning' check (status in ('provisioning','active','suspended','cancelled')), created_at, updated_at, suspended_at, cancelled_at)`
  - `public.tenant_domains(id uuid pk, tenant_id uuid not null references tenants, hostname text not null unique check (hostname = lower(hostname)), kind text not null check (kind in ('custom','platform')), verified_at timestamptz, is_primary boolean not null default false)` con índice único parcial `(tenant_id) where is_primary`.
  - `public.tenant_counters(tenant_id uuid references tenants, key text, value bigint not null default 0, primary key (tenant_id, key))`.
  - Las tres con RLS `enable`+`force`, `revoke all … from anon, authenticated` (solo `service_role` y el dueño las usan).
  - Fila de TGG: `insert … values ('00000000-0000-4000-8000-000000000001', 'the-green-god', 'The Green God', 'active')`.
  - `public.tenant_is_active(p_tenant uuid) returns boolean` — `stable security definer set search_path = public, pg_temp`; verdadero solo si `tenants.status = 'active'`.
  - `public.current_tenant_id() returns uuid` — `stable security invoker set search_path = public, pg_temp`. Lee `auth.jwt()`: si `role = 'tenant_service'` usa el claim **de primer nivel** `tenant_id`; en cualquier otro caso usa `app_metadata ->> 'tenant_id'`; devuelve `null` si falta, no es un uuid válido o `tenant_is_active` es falso.
  - `public.forbid_tenant_change() returns trigger` (error si `new.tenant_id is distinct from old.tenant_id`).
  - `public.tenant_default_fallback() returns trigger` — `BEFORE INSERT`: si `new.tenant_id is null`, toma `current_tenant_id()`; si sigue nulo y existe **exactamente una** ONG `active`, usa esa; si no, `raise exception 'tenant_id requerido'`. **Temporal** (se retira en la Fase 3): al existir una segunda ONG activa, el respaldo deja de aplicar y obliga a resolver el tenant explícitamente.
  - `public.next_tenant_counter(p_key text) returns bigint` — `security invoker`, incrementa `tenant_counters` de `current_tenant_id()` de forma atómica (`insert … on conflict do update … returning value`); error si no hay tenant.

- [ ] **Step 1: Test fallido** `tenancy-core.db.test.ts`: (a) existe la ONG de TGG con el UUID fijo y status `active`; (b) `slug` inválido (`"AB"`, `"-x-"`, `"a--b"` si se decide prohibir dobles guiones) viola el check; (c) `current_tenant_id()` con `request.jwt.claims` simulados vía `set_config` devuelve: el UUID con `app_metadata.tenant_id` de ONG activa; `null` con `user_metadata.tenant_id` (no se usa), `null` con claim de primer nivel si `role = authenticated`, el UUID con claim de primer nivel si `role = tenant_service`, `null` si la ONG está `suspended`, `null` si el valor no es uuid; (c) `anon` y `authenticated` no pueden leer `tenants` (`permission denied`); (d) dos llamadas concurrentes de `next_tenant_counter` (10 en paralelo por ONG) devuelven 1..10 sin repetir; (e) la guardia ya no reporta las tres tablas nuevas.
- [ ] **Step 2: Verlo fallar** — `pnpm test:db` → FAIL.
- [ ] **Step 3: Escribir `0026_tenancy_core.sql`** con las firmas de Interfaces (en una transacción, idempotente donde sea razonable).
- [ ] **Step 4: `pnpm db:reset` y verlo pasar** — `pnpm test:db` → PASS; la línea base de la guardia no cambia salvo lo esperado.
- [ ] **Step 5: Commit** `feat(tenancy): tablas tenants/dominios/contadores y current_tenant_id`.

---

### Task 3: `tenant_id` en las 29 tablas (migración 0027, expandir)

**Files:**
- Create: `supabase/migrations/0027_tenant_id.sql`, `supabase/tests/isolation/tenant-id.db.test.ts`
- Modify: `supabase/tests/isolation/fixtures.ts` (activar la siembra por tabla), `supabase/tests/isolation/gaps.baseline.json`

**Interfaces:**
- Consumes: `current_tenant_id()`, `forbid_tenant_change()`, `tenant_default_fallback()` (Task 2); `seedTenants()` (Task 1).
- Produces: en **cada** tabla de `public` salvo `tenants`, `tenant_domains`, `tenant_counters`: columna `tenant_id uuid not null default public.current_tenant_id() references public.tenants(id)`, índice `<tabla>_tenant_id_idx (tenant_id)`, trigger `<tabla>_tenant_default` (`BEFORE INSERT … tenant_default_fallback()`) y trigger `<tabla>_tenant_immutable` (`BEFORE UPDATE OF tenant_id … forbid_tenant_change()`). Tabla `tenant_id` de `profiles` incluida.

Procedimiento en la migración (un bloque `DO` que recorre el catálogo, **sin** lista a mano): agregar columna nullable → `update … set tenant_id = '00000000-0000-4000-8000-000000000001'` → `set default` → `set not null` → FK → índice → triggers. Las vistas `finance_account_balances` y `supply_stock` se revisan: deben seguir siendo `security_invoker` y no exponer filas ajenas (se prueban en Task 9).

- [ ] **Step 1: Test fallido** `tenant-id.db.test.ts`: (a) toda tabla del catálogo tiene `tenant_id uuid not null` con default y FK a `tenants`; (b) tras sembrar A/B, un `UPDATE … set tenant_id = <B>` sobre una fila de A (con `service_role`/superusuario) falla por `forbid_tenant_change`; (c) un `INSERT` sin `tenant_id` hecho con `service_role` queda con el tenant de TGG mientras exista una sola ONG activa y **falla** `tenant_id requerido` cuando hay dos ONG activas; (d) el backfill dejó `0` filas con `tenant_id` distinto de TGG en la base recién migrada; (e) cada tabla tiene su índice `(tenant_id)`; (f) la guardia ya no reporta `no_tenant_id` (la línea base pierde esas 29 entradas: actualizar `gaps.baseline.json` con `UPDATE_GAPS_BASELINE=1` **solo para achicar** y comprobar que la diferencia son exactamente esas 29).
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Escribir `0027_tenant_id.sql`** (bucle `DO` sobre `pg_tables` de `public` excluyendo las 3 tablas de plataforma). El backfill va en un solo `UPDATE` por tabla (en producción real se ejecutaría por lotes; dejar un comentario con el procedimiento de lotes — hoy no hay datos reales).
- [ ] **Step 4: `pnpm db:reset` y verlo pasar**; correr la suite de la app (`pnpm test`) para confirmar que nada depende de columnas nuevas.
- [ ] **Step 5: Commit** `feat(tenancy): tenant_id en todas las tablas con backfill a The Green God`.

---

### Task 4: Claves por ONG, FK compuestas y tickets por ONG (migración 0028)

**Files:**
- Create: `supabase/migrations/0028_tenant_keys.sql`, `supabase/tests/isolation/keys.db.test.ts`

**Interfaces:**
- Consumes: `tenant_id` en todas las tablas (Task 3), `next_tenant_counter` (Task 2).
- Produces:
  - Unicidades por ONG que reemplazan a las globales: `members (tenant_id, dni) where dni is not null`, `members (tenant_id, contact_id)`, `conversations (tenant_id, channel, external_id)`, `messages (tenant_id, external_id)`, `org_documents (tenant_id, file_path)`, `strains (tenant_id, slug)`, `suppliers (tenant_id, name)`, `supplies (tenant_id, name)`, `finance_accounts (tenant_id, name)` y `(tenant_id, kind)`, `finance_categories (tenant_id, kind, name)`, `member_payments (tenant_id, member_id, period)` y `(tenant_id, movement_id)`, `purchases (tenant_id, movement_id)`, `asociacion_borradores (tenant_id, conversation_id)`, `profiles (tenant_id, doctor_id)`, `reprocann_cases_one_active (tenant_id, contact_id) where status <> ALL(...)` (misma condición `where` que hoy), `dispensations (tenant_id, ticket_number)`.
  - `unique (tenant_id, id)` en cada tabla padre referenciada.
  - Cada una de las **47** FK entre tablas de `public` pasa a FK compuesta `(tenant_id, <col>) → <padre> (tenant_id, id)` **conservando** su `ON DELETE`/`ON UPDATE` y su nombre lógico; para las columnas `ON DELETE SET NULL` se usa `ON DELETE SET NULL (<col>)` (sin anular `tenant_id`). `profiles.id → auth.users` no se toca.
  - `business_settings`: clave primaria `(tenant_id, key)`.
  - Tickets: `dispensations.ticket_number` pasa a asignarse con `next_tenant_counter('ticket')` en un trigger `BEFORE INSERT` (ya no `nextval`), inicializando el contador de TGG con el máximo actual; se retira el `default nextval(...)` y se deja la secuencia sin uso (se elimina en una migración posterior).

- [ ] **Step 1: Test fallido** `keys.db.test.ts`: (a) el mismo DNI, `slug`, nombre de proveedor y `external_id` coexisten en A y B; el duplicado dentro de A falla; (b) **ninguna FK entre tablas de tenant es simple**: el test enumera `pg_constraint` y falla si alguna FK de `public` hacia otra tabla de tenant no incluye `tenant_id` (excepción: hacia `auth.users`); (c) insertar un `appointments` de A con `doctor_id` de B falla por FK; (d) borrar un `contacts` de A con `leads.contact_id` `SET NULL` deja `leads.tenant_id` intacto; (e) tickets: 20 inserciones concurrentes en A y 20 en B dan 1..20 en cada ONG sin saltos ni repetidos, y A y B no comparten numeración; el contador de TGG continúa desde el máximo previo; (f) el `reprocann_cases_one_active` permite un caso activo por contacto y por ONG.
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Escribir `0028_tenant_keys.sql`**. Las FK se recorren desde `pg_constraint` en un bucle `DO` (leer `confdeltype`/`confupdtype` y las columnas de `ON DELETE SET NULL`), no a mano. Verificar que `appointments_no_overlap` (exclusion con `btree_gist`) sigue vigente.
- [ ] **Step 4: `pnpm db:reset` y verlo pasar**; `pnpm test` y `pnpm test:db` verdes.
- [ ] **Step 5: Commit** `feat(tenancy): unicidades por ONG, FK compuestas y tickets por ONG`.

---

### Task 5: Política restrictiva `tenant_isolation` y privilegios (migración 0029)

**Files:**
- Create: `supabase/migrations/0029_tenant_rls.sql`, `supabase/tests/isolation/rls-matrix.db.test.ts`
- Modify: `supabase/tests/isolation/gaps.baseline.json`

**Interfaces:**
- Consumes: `seedTenants()`, `asUser()`, `restAs()`, `signTenantServiceJwt()` (Task 1); `tenant_id` (Task 3).
- Produces (SQL), para cada tabla de tenant:
  - `alter table … enable row level security; alter table … force row level security;`
  - `create policy tenant_isolation on <t> as restrictive for all to authenticated, tenant_service using (tenant_id = (select public.current_tenant_id())) with check (tenant_id = (select public.current_tenant_id()));`
  - Rol `tenant_service` (`nologin noinherit`, **sin** `bypassrls`, otorgado a `authenticator`) **sin ningún grant** sobre tablas: falla cerrada hasta que la Fase 3 defina sus políticas permisivas estrechas.
  - `revoke all on all tables/sequences/functions in schema public from anon, public;` y `alter default privileges in schema public revoke all on tables, sequences, functions from anon, public;` (los grants de `authenticated` y `service_role` se conservan como hoy).
  - Eliminar las políticas permisivas con `using (true)` sobre tablas de tenant (`profiles: staff lee directorio`, `staff_read_business_settings`) y reemplazarlas por permisivas con función de rol (`public.is_staff()` — la versión por ONG llega en la Task 6).
- Mover `btree_gist` y `pgcrypto` a un esquema `extensions` **solo si** `appointments_no_overlap` y las llamadas a `gen_random_uuid()`/`crypt` siguen funcionando (probado); si no, dejarlos y registrar un ruling (la guardia los contará como ruido conocido en `anon_privilege`).

- [ ] **Step 1: Test fallido** `rls-matrix.db.test.ts` (por la API real): para **cada** tabla de tenant y cada rol de `RoleKey`, con filas sembradas en A y B:
  - `asUser(A, rol).select(tabla)` nunca devuelve filas con `tenant_id` de B ni de C; `select(tabla, "tenant_id=eq.<B>")` devuelve `[]`; `select(tabla, "or=(tenant_id.eq.<B>,tenant_id.eq.<A>)")` devuelve solo filas de A;
  - `insert` con `tenant_id` de B → error de política (4xx), y la fila de B no cambia;
  - `update`/`delete` sobre el id sembrado en B → 0 filas afectadas y la fila de B intacta;
  - un `update` que mueva una fila propia a `tenant_id` de B falla;
  - usuarios de C (ONG `suspended`) reciben `[]`/error en **todas** las tablas;
  - `restAs(null)` (anónimo) y `tenant_service` firmado para A reciben denegado/`[]` en todas;
  - `asUser(A, "presidente")` sí ve su propia fila sembrada en cada tabla donde la matriz de `permissions.ts` lo permite (lista explícita de excepciones, con la matriz como fuente).
  - la guardia: ya no hay `no_isolation_policy`, `rls_not_forced` ni `anon_privilege` (salvo el ruido de extensiones, si se registró ruling).
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Escribir `0029_tenant_rls.sql`** con bucles `DO` sobre el catálogo.
- [ ] **Step 4: `pnpm db:reset` y verlo pasar** (`pnpm test:db`); achicar `gaps.baseline.json` y comprobar que la diferencia son solo las brechas esperadas.
- [ ] **Step 5: Commit** `feat(tenancy): política restrictiva tenant_isolation, RLS forzada y anon sin privilegios`.

---

### Task 6: Funciones de rol, RPC y triggers por ONG (migración 0030)

**Files:**
- Create: `supabase/migrations/0030_tenant_functions.sql`, `supabase/tests/isolation/functions.db.test.ts`
- Modify: `supabase/tests/isolation/gaps.baseline.json`

**Interfaces:**
- Consumes: `current_tenant_id()`, políticas de la Task 5, fixtures.
- Produces (reescribiendo con `create or replace`, sin cambiar firmas públicas salvo lo indicado): `current_app_role()`, `is_staff()`, `is_admin()`, `can_finance()`, `can_clinical()`, `can_front_office()`, `my_doctor_id()`, `is_my_patient(uuid)` — todas con `set search_path = public, pg_temp` y exigiendo además `profiles.tenant_id = (select current_tenant_id())`; RPC `advance_case`, `create_case`, `requeue_reminders` (definer: validar que **cada id recibido** pertenece a la ONG actual antes de tocarlo; error genérico si no); `lead_drawer`, `finance_transfer`, `finance_register_member_payment`, `finance_register_purchase` (invoker: la RLS ya filtra, pero los inserts deben dejar `tenant_id = current_tenant_id()` y validar que las cuentas/categorías/proveedores recibidos son de la ONG); triggers `guard_last_presidente` (el "último presidente" se evalúa **por ONG**), `guard_medico_appointment_update`, `guard_medico_case_update`, `finance_movements_immutable`. Ninguna función acepta `tenant_id` como parámetro.

- [ ] **Step 1: Test fallido** `functions.db.test.ts`: (a) un usuario de A que llama a cada RPC con **ids de B** recibe error/vacío y B queda intacto (una prueba por RPC); (b) **doble verificación**: se altera `profiles.tenant_id` de un usuario de A a B con privilegios de servicio y se comprueba que `current_app_role()` y `can_*()` devuelven `null`/`false` para ese usuario en ambos tenants (no gana acceso); (c) el "último presidente" de A no impide dar de baja a un presidente de B, y sí impide dejar a A sin presidente; (d) un `médico` de A no ve pacientes de otro médico ni de B (`is_my_patient`); (e) un usuario de A no puede ejecutar `finance_transfer` entre cuentas de B; (f) la guardia no reporta `definer_no_search_path` ni `definer_takes_tenant_param`.
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Escribir `0030_tenant_functions.sql`**. Antes de reescribir cada función, leer su última definición en las migraciones 0016, 0021, 0022, 0024 y 0025 (hoy hay varias versiones superpuestas) y partir de la **última**.
- [ ] **Step 4: `pnpm db:reset` y verlo pasar**; suite completa verde.
- [ ] **Step 5: Commit** `feat(tenancy): funciones de rol, RPC y triggers por ONG`.

---

### Task 7: Storage por prefijo de ONG (migración 0031)

**Files:**
- Create: `supabase/migrations/0031_tenant_storage.sql`, `supabase/tests/isolation/storage.db.test.ts`
- Create: `src/lib/tenant/constants.ts` (`export const DEFAULT_TENANT_ID = "00000000-0000-4000-8000-000000000001"`, `DEFAULT_TENANT_SLUG = "the-green-god"`, y `export function tenantPath(path: string, tenantId = DEFAULT_TENANT_ID): string` que antepone `<tenantId>/`)
- Modify: las rutas de subida a storage: `src/app/admin/medicos/actions.ts`, `src/app/admin/catalogo/actions.ts`, `src/app/admin/ajustes/imagenes/actions.ts`, `src/app/admin/ajustes/documentos/actions.ts`, `src/app/admin/finanzas/insumos/actions.ts` y sus tests, más `src/lib/landing/media.ts`

**Interfaces:**
- Consumes: `tenantPath` / `DEFAULT_TENANT_ID` (se crean acá; los usan Tasks 8 y 9).
- Produces (SQL): políticas en `storage.objects` por bucket con `(storage.foldername(name))[1] = (select current_tenant_id())::text` para `authenticated` (select/insert/update/delete según el bucket); los buckets públicos pierden el listado anónimo (la lectura por URL pública sigue); los privados quedan sin acceso `anon`. Migración de datos: para cada columna que guarda una ruta (`doctors` foto, `strains` imagen, `org_documents.file_path`, comprobantes en `purchases`, y el JSON de `landing-media` en `business_settings`) anteponer `<TGG>/` si aún no lo tiene, y renombrar `storage.objects.name` de la misma forma (idempotente: no duplicar el prefijo).

- [ ] **Step 1: Test fallido** `storage.db.test.ts` (por la API real de Storage): (a) A sube a `<A>/x.txt` en `org-documents`; B no puede listar, leer, sobrescribir ni borrar `<A>/x.txt`; (b) A no puede subir a `<B>/…` ni a una ruta con `../`; (c) un usuario de C (suspendida) no puede nada; (d) `anon` no lista buckets públicos y no lee privados; (e) la guardia no reporta `bucket_no_prefix_policy`. Test unitario (vitest normal): `tenantPath("a/b.png")` devuelve `"<TGG>/a/b.png"` y no duplica el prefijo; las acciones de subida usan `tenantPath` (se ajustan sus tests existentes).
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Implementar** migración y cambios de app. Registrar en el ledger que el movimiento **físico** de archivos de TGG en un proyecto con datos reales se hace con un script aparte (en local no hay archivos); la migración solo corrige nombres y columnas.
- [ ] **Step 4: Verlo pasar** — `pnpm db:reset && pnpm test:db && pnpm test`.
- [ ] **Step 5: Commit** `feat(tenancy): storage por prefijo de ONG y rutas con tenantPath`.

---

### Task 8: Usuarios con `tenant_id` y alta de usuarios (migración 0032 + app)

**Files:**
- Create: `supabase/migrations/0032_tenant_users.sql`, `supabase/tests/isolation/users.db.test.ts`
- Modify: `src/app/admin/ajustes/roles/actions.ts` (+ su test), `src/lib/auth/roles.ts` si hace falta exponer el tenant

**Interfaces:**
- Consumes: `DEFAULT_TENANT_ID` (Task 7).
- Produces: (SQL) `update auth.users set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('tenant_id', '<TGG>') where raw_app_meta_data->>'tenant_id' is null`; `handle_new_user()` reescrita: toma `tenant_id` de `new.raw_app_meta_data->>'tenant_id'` (nunca de `raw_user_meta_data`), **falla** si falta o la ONG no existe/no está activa, e inserta `profiles` con ese `tenant_id`. (App) `auth.admin.createUser` en `ajustes/roles/actions.ts` pasa `app_metadata: { tenant_id: DEFAULT_TENANT_ID }`; las operaciones `updateUserById`/`deleteUser`/ban verifican que el usuario pertenece a la ONG antes de actuar (consulta a `profiles` con el filtro de ONG).

- [ ] **Step 1: Test fallido** `users.db.test.ts`: (a) un usuario creado **sin** `app_metadata.tenant_id` falla en el trigger con mensaje claro; (b) uno con `user_metadata.tenant_id` malicioso pero `app_metadata` válido queda en la ONG del `app_metadata`; (c) un usuario preexistente (creado antes de la migración, simulado insertándolo y reaplicando el `update` de la migración) queda con el claim; (d) el JWT de un usuario migrado trae `app_metadata.tenant_id` tras `signInWithPassword`. Test vitest (app): `createUser` recibe `app_metadata.tenant_id` y una baja de un usuario de otra ONG es rechazada (mock de Supabase con el filtro verificado).
- [ ] **Step 2: Verlo fallar.**
- [ ] **Step 3: Implementar** migración y cambios de app.
- [ ] **Step 4: Verlo pasar** y correr **todo**: `pnpm exec tsc --noEmit -p . && pnpm lint && pnpm test && pnpm test:db`.
- [ ] **Step 5: Commit** `feat(tenancy): app_metadata.tenant_id en usuarios y handle_new_user por ONG`.

---

### Task 9: Suite de aislamiento completa (§12.3–12.4 de la spec) y vistas

**Files:**
- Create: `supabase/tests/isolation/views.db.test.ts`, `supabase/tests/isolation/performance.db.test.ts`, `supabase/tests/isolation/edge.db.test.ts`
- Modify: `supabase/tests/isolation/rls-matrix.db.test.ts` (completar cobertura)

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: la suite que la spec exige antes de cerrar la fase.

- [ ] **Step 1: Escribir los tests** (algunos pasarán de inmediato; los que fallen son hallazgos reales a corregir en una migración `0033_tenant_fixes.sql`):
  - **Vistas**: `finance_account_balances` y `supply_stock` consultadas por A no incluyen filas de B; siguen con `security_invoker=true`.
  - **Matriz** (completar la de la Task 5): para cada tabla, rol y comando, la **ONG propia** responde según la matriz de `src/lib/auth/permissions.ts` (tabla de expectativas derivada de esa matriz, no escrita a mano dos veces); cruces A→B, B→A, A→C y C→A siempre sin efecto.
  - **Casos de borde**: `select` con filtros `or=`, `tenant_id=in.(…)`, `order`/`limit` y embebidos (`select=*,contacts(*)`) no filtran filas de otra ONG; `rpc` con ids ajenos; `insert` masivo con filas de dos ONG falla entero; un token con `app_metadata.tenant_id` válido pero perfil inactivo no accede.
  - **Rendimiento**: con 3 ONG × 2 000 filas por tabla caliente (`contacts`, `appointments`, `messages`, `leads`), `EXPLAIN` de las consultas calientes (agenda del día, bandeja, lista de socios) usa índice con `tenant_id`; sin `Seq Scan` sobre tablas > 1 000 filas.
  - **Línea base**: `gaps.baseline.json` queda **vacío** o solo con el ruido de extensiones documentado en un ruling; la guardia pasa.
- [ ] **Step 2: Correr y corregir**: cada fallo se resuelve con una migración `0033_…` (no editar las anteriores), con su test ya en rojo.
- [ ] **Step 3: Verificación total**: `pnpm db:reset && pnpm exec tsc --noEmit -p . && pnpm lint && pnpm test && pnpm test:db`; guardar la salida en el informe.
- [ ] **Step 4: Commit** `test(aislamiento): suite completa de la fase 1 y correcciones`.

---

### Task 10: Reversa, verificación de migración y cierre de la fase

**Files:**
- Create: `docs/runbooks/tenancy-rollback.md`, `scripts/verify-tenant-migration.sql`, `docs/superpowers/spikes/FASE-1-INFORME.md`
- Modify: `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (aplicar los 4 cambios de `FASE-0-INFORME.md` y lo aprendido en la Fase 1)

**Interfaces:**
- Consumes: migraciones 0026–0033.
- Produces: instrucciones de reversa por migración, un script de verificación de integridad y el informe de salida.

- [ ] **Step 1: Ensayar la reversa**: sobre la base local migrada hasta 0032, ejecutar el procedimiento de reversa de cada migración en orden inverso y comprobar con `scripts/verify-tenant-migration.sql` (conteo por tabla, huérfanos, FK cruzadas = 0) que los datos de TGG quedan idénticos antes/después; luego reaplicar hacia adelante. Documentarlo en `tenancy-rollback.md` (qué se revierte, qué **no** es reversible y por qué, p. ej. el renombre de objetos de storage).
- [ ] **Step 2: Ensayar el respaldo/restauración** con `scripts/backup-local.sh` antes y después de las migraciones sobre datos de prueba y comparar conteos.
- [ ] **Step 3: Escribir el informe de salida** `FASE-1-INFORME.md` con cada criterio de la spec §13 Fase 1 (suite §12.1–12.4 verde; app actual funcionando; backups y reversa probados) con evidencia (comando y salida), los rulings tomados y los riesgos nuevos.
- [ ] **Step 4: Actualizar la spec** con los cambios acordados (§6.1 sin hook, §8.2/8.3 sin `app/[tenant]` ni `tHref()`, §10.1 formato del cifrado, §6.3 dos implementaciones de `getTenantDb`) y las decisiones de esta fase.
- [ ] **Step 5: Commit** `docs(miong): reversa, verificación e informe de salida de la fase 1`.

---

## Self-review

- **Cobertura de §13 Fase 1:** `tenants`/`tenant_domains`/`tenant_counters` → Task 2; `tenant_id` con expandir/contraer → Task 3; unicidades por ONG y FK compuestas → Task 4; `current_tenant_id()` y políticas restrictivas → Tasks 2 y 5; funciones de rol y RPC reescritos → Task 6; storage por prefijo → Task 7; `anon` revocado → Task 5; TGG = tenant 1 → Tasks 2, 3 y 8; suite §12.1–12.4 → Tasks 1, 5, 6 y 9; reversa y backups probados → Task 10.
- **Consistencia de tipos:** `Rest`, `restAs`, `serviceRest`, `signTenantServiceJwt`, `Seeded`, `asUser`, `seedTenants`, `SEED_ORDER`, `DEFAULT_TENANT_ID`, `tenantPath`, `current_tenant_id()`, `next_tenant_counter()` se definen una vez y se usan con el mismo nombre.
- **Numeración de migraciones:** 0026 (Task 2), 0027 (3), 0028 (4), 0029 (5), 0030 (6), 0031 (7), 0032 (8), 0033 (correcciones de Task 9); coincide con *File Structure*.
- **Fuera de alcance (Fases siguientes):** identidad con alias y login por ONG (F2), `proxy` y `getTenantDb` (F3), marca (F4), integraciones y crons (F5), plataforma (F6).
