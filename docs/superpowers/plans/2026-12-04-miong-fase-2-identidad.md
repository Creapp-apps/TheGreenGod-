# MiONG Fase 2 — Identidad por ONG Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada persona tiene un usuario de Auth propio por ONG (alias sintético), con login por ONG, invitación y recuperación de contraseña propias, anti-fuerza-bruta, usuarios de TGG migrados y superadmin base con MFA.

**Architecture:** `tenant_users` mapea `(tenant_id, login_email)` ↔ `auth_user_id`/`alias_email`; Supabase Auth solo ve el alias (`u_<uuid>@t_<short>.id.miong.invalid`). El login resuelve la ONG con un seam `resolveRequestTenant()` (en F2 devuelve TGG; F3 lo reemplaza por Host), busca el alias y llama `signInWithPassword`. Invitación y recuperación usan tokens propios (hash en `password_resets`) enviados por un `Mailer` (Resend por HTTP; salida a consola/outbox en desarrollo). El superadmin vive en el tenant `_platform` con TOTP obligatorio (aal2).

**Tech Stack:** Next.js 16 (leer `node_modules/next/dist/docs/` antes de tocar proxy/rutas), Supabase local (Postgres + GoTrue), vitest (`pnpm test`, `pnpm test:db`), `@supabase/ssr`, Resend (API HTTP).

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§5.1, §6.1, §7, §12.5, §13 Fase 2, §20 Q-C, §21 P2/P3, §23) y `docs/superpowers/spikes/FASE-1-INFORME.md` (diferidos a F2).

## Global Constraints

- `app_metadata.tenant_id` es la única fuente de la ONG en el JWT; nunca `user_metadata`; `tenant_id` nunca viene de input del usuario (§6.3.4).
- Alias: `u_<uuid>@t_<tenant_short>.id.miong.invalid`; nunca se envía correo al alias (§7.1). `login_email` siempre lower-case y normalizado.
- Anti-enumeración: mismo mensaje y mismo orden de tiempo exista o no el email (§7.2, §7.3). Mensaje de login: `"Email o contraseña incorrectos."`.
- Tokens: 256 bits aleatorios, solo el hash SHA-256 en base; invitación vence ≤ 24 h, recuperación ≤ 1 h; un solo uso; uno nuevo invalida los anteriores.
- Toda tabla nueva de tenant nace con RLS `enable` + `force`, política restrictiva `tenant_isolation`, `anon` sin privilegios y entra en la guardia (§12.2); las de plataforma se agregan a `PLATFORM_TABLES` con política propia.
- Ninguna función `security definer` sin `search_path = public, pg_temp`; ninguna acepta `tenant_id` por parámetro salvo las ya permitidas en `DEFINER_TENANT_PARAM_ALLOWED`.
- Copy es-AR (voseo), sin mencionar "The Green God" en código nuevo (usar el nombre de la ONG resuelta).
- Cada tarea termina con `pnpm test`, `pnpm exec tsc --noEmit` y, si toca SQL, `pnpm db:reset && pnpm test:db` verdes. Commits con el pie de atribución del sistema.
- Next.js de este repo tiene cambios incompatibles: leer la guía relevante en `node_modules/next/dist/docs/` antes de escribir proxy, route handlers o server actions nuevos.

## Review Focus

- Login con email en mayúsculas/espacios o con alias de otra ONG → mismo error genérico, sin diferencia de tiempo apreciable.
- Dos personas con el mismo email real en ONG distintas → coexisten, cada una con su alias y contraseña.
- Token de reset reutilizado, vencido, o de otra ONG → rechazado; el viejo queda inválido al emitir uno nuevo.
- Último presidente por ONG: desactivar/borrar/degradar al único presidente falla aunque otra ONG tenga presidentes.
- Cambiar `login_email` a uno ya usado en la ONG → `ya_existe`; el alias no cambia y la sesión sigue válida.
- JWT sin `tenant_id` (sesión previa a 0032) → el proxy refresca y recupera la sesión; si no se puede, `/login`.
- Usuario con sesión de ONG A presentando cookie en contexto de ONG B (F3 la ejercita; acá se deja el chequeo `claims.tenant_id !== tenant resuelto` con test unitario).

---

## File Structure

- `supabase/migrations/0035_identity.sql` — `tenant_users`, `platform_admins`, `password_resets`, `login_throttle`, tenant `_platform`, backfill de alias, RLS, funciones.
- `supabase/migrations/0036_profiles_directory.sql` — quita `profiles: staff lee directorio`; reemplaza `lead_drawer`/embeds.
- `src/lib/tenant/resolve.ts` — `resolveRequestTenant()` (seam F2→F3).
- `src/lib/identity/alias.ts`, `email.ts`, `tokens.ts` — funciones puras (alias, normalización, tokens).
- `src/lib/identity/users.ts` — alta/edición/baja de usuarios por ONG (admin API + `tenant_users`).
- `src/lib/identity/login.ts`, `throttle.ts`, `reset.ts` — lógica de login, throttling, recuperación.
- `src/lib/mail/{mailer.ts,resend.ts,templates.ts}` — interfaz `Mailer`, Resend, plantillas.
- `src/app/login/*`, `src/app/recuperar/*`, `src/app/invitacion/[token]/*` — UI y actions.
- `src/app/plataforma/*` — login + MFA del superadmin (host propio en F3).
- `src/lib/supabase/session.ts` — refresh si falta `tenant_id`.
- Tests: `src/lib/identity/*.test.ts`, `supabase/tests/isolation/identity.db.test.ts`.

---

### Task 1: Spike — alias en `auth.users` conservando la contraseña

**Files:**
- Create: `docs/superpowers/spikes/F2-S1-alias.md`
- Create (temporal, no se commitea): `scratch/alias-spike.ts` en el scratchpad

**Interfaces:**
- Produces: decisión escrita: `swap por SQL` (UPDATE `auth.users.email` + `auth.identities`) o `swap por admin API` (`updateUserById({ email })`), y confirmación de que el hash sobrevive.

- [ ] **Step 1:** Con `pnpm db:reset` y un usuario de prueba creado con `auth.admin.createUser` (contraseña conocida), cambiar su email al alias por las dos vías (SQL directo en transacción; `admin.updateUserById`).
- [ ] **Step 2:** Verificar que `signInWithPassword({ email: alias, password })` funciona y que con el email viejo falla; verificar que `auth.identities.identity_data.email` y `provider_id` quedan alineados.
- [ ] **Step 3:** Escribir la conclusión (vía elegida, evidencia, límites: confirmaciones, `email_change`) en `docs/superpowers/spikes/F2-S1-alias.md`.
- [ ] **Step 4: Commit** `docs(miong): spike F2-S1, swap de email a alias conservando la contraseña`.

### Task 2: Funciones puras — alias, email, tokens

**Files:**
- Create: `src/lib/identity/alias.ts`, `src/lib/identity/email.ts`, `src/lib/identity/tokens.ts`
- Test: `src/lib/identity/alias.test.ts`, `email.test.ts`, `tokens.test.ts`

**Interfaces:**
- Produces:
  - `tenantShort(tenantId: string): string` — primeros 12 hex del uuid sin guiones.
  - `buildAlias(tenantId: string, authUuid: string): string` → `u_<uuid>@t_<short>.id.miong.invalid`.
  - `isAlias(email: string): boolean`.
  - `normalizeEmail(raw: string): string | null` — trim + lower; `null` si no cumple `/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/` o supera 254 chars.
  - `newToken(): { token: string; hash: string }` — 32 bytes base64url; `hashToken(token: string): string` — SHA-256 hex.
  - `tokenExpiry(kind: "invite" | "reset", now?: Date): Date` — +24 h / +1 h.

- [ ] **Step 1: Write failing tests** — `buildAlias` produce exactamente `u_<uuid>@t_<12hex>.id.miong.invalid`; `isAlias` true solo para ese dominio; `normalizeEmail("  Ana@Mail.COM ")==="ana@mail.com"`, `normalizeEmail("x")===null`, `normalizeEmail("a b@c.com")===null`; `newToken().token` tiene 43 chars y `hashToken(token)===hash`; dos tokens nunca iguales; `tokenExpiry("invite",d)-d===24h`, `reset===1h`.
- [ ] **Step 2:** `pnpm vitest run src/lib/identity` → FAIL (módulos inexistentes).
- [ ] **Step 3: Implement** las firmas de Interfaces con `node:crypto`.
- [ ] **Step 4:** mismo comando → PASS.
- [ ] **Step 5: Commit** `feat(identity): alias, normalización de email y tokens de un solo uso`.

### Task 3: Migración 0035 — tablas de identidad, tenant `_platform`, backfill

**Files:**
- Create: `supabase/migrations/0035_identity.sql`
- Modify: `supabase/tests/isolation/guard.ts` (`PLATFORM_TABLES` += `platform_admins`, `password_resets`, `login_throttle` si no llevan `tenant_id`), `supabase/tests/isolation/exec.allowlist.json`
- Test: `supabase/tests/isolation/identity.db.test.ts`

**Interfaces:**
- Produces (tablas, columnas exactas de spec §5.1):
  - `tenant_users(auth_user_id uuid pk → auth.users on delete cascade, tenant_id uuid not null → tenants, login_email text not null check (login_email = lower(login_email)), alias_email text not null unique, created_at, disabled_at, unique(tenant_id, login_email))`, RLS restrictiva `tenant_isolation`, FK compuesta `(tenant_id, auth_user_id)` hacia `profiles(tenant_id,id)` **no** (el perfil se crea por trigger después): solo `unique (tenant_id, auth_user_id)`.
  - `platform_admins(auth_user_id pk → auth.users, role check in ('owner','support','readonly'), created_at)` sin acceso a `authenticated`/`anon`/`tenant_service`.
  - `password_resets(id uuid pk, tenant_id, auth_user_id, kind check in ('invite','reset'), token_hash text unique, expires_at, used_at, created_at)` — solo `service_role`/`postgres`.
  - `login_throttle(tenant_id uuid, login_email text, ip inet, failures int, window_start timestamptz, locked_until timestamptz, pk (tenant_id, login_email, ip))` — solo plataforma.
  - Tenant `_platform` (`status='active'`, slug `_platform`, uuid fijo `00000000-0000-4000-8000-0000000000ff`).
  - Backfill: por cada usuario con perfil, fila en `tenant_users` (`login_email = lower(auth.users.email)`, alias nuevo) y swap de email a alias según la vía decidida en Task 1 (en la misma transacción); usuarios sin perfil quedan sin tocar (NOTICE).
  - Función `public.tenant_user_for_login(p_tenant uuid, p_email text) returns text` (`security definer`, `search_path = public, pg_temp`, solo `service_role`): devuelve `alias_email` o null; no ejecutable por `authenticated`.

- [ ] **Step 1: Write failing db tests** (`identity.db.test.ts`): (a) tras `db:reset` todo usuario con perfil tiene fila en `tenant_users` y su `auth.users.email = alias_email`; (b) mismo `login_email` en dos ONG coexiste, duplicado en la misma falla (`23505`); (c) `authenticated` y `anon` no leen `password_resets`, `login_throttle`, `platform_admins`; (d) `tenant_users` de A invisible para B (matriz del fixture); (e) `login_email` en mayúsculas rechazado por el check.
- [ ] **Step 2:** `pnpm db:reset && pnpm test:db` → FAIL.
- [ ] **Step 3: Implement** la migración con las tablas de Interfaces, política `tenant_isolation` restrictiva + permisiva `staff lee tenant_users` solo para `presidente` de la ONG (`current_app_role()`), revoke a `anon`, `grant` mínimo a `tenant_service` (select en `tenant_users`).
- [ ] **Step 4:** `pnpm db:reset && pnpm test:db` → PASS (guardia con `gaps.baseline.json = []`).
- [ ] **Step 5: Commit** `feat(db): identidad por ONG — tenant_users, platform_admins, password_resets, login_throttle (0035)`.

### Task 4: Seam de ONG + `Mailer`

**Files:**
- Create: `src/lib/tenant/resolve.ts`, `src/lib/mail/mailer.ts`, `src/lib/mail/resend.ts`, `src/lib/mail/templates.ts`
- Test: `src/lib/tenant/resolve.test.ts`, `src/lib/mail/mailer.test.ts`, `src/lib/mail/templates.test.ts`

**Interfaces:**
- Produces:
  - `resolveRequestTenant(): Promise<{ id: string; slug: string; name: string }>` — F2: lee `tenants` (cliente de plataforma) por `DEFAULT_TENANT_ID`; lanza si no está `active`. Comentario: F3 lo reemplaza por Host.
  - `interface Mailer { send(m: { to: string; subject: string; html: string; text: string; fromName: string }): Promise<{ ok: boolean }> }`.
  - `getMailer(): Mailer` — `RESEND_API_KEY` presente → Resend (`POST https://api.resend.com/emails`, `from = MAIL_FROM`); ausente en desarrollo → `ConsoleMailer` que guarda en memoria y loguea el enlace; ausente en producción → devuelve `{ ok:false }` (el flujo lo informa, no falla en silencio).
  - `inviteEmail({ orgName, link, expiresHours }): { subject; html; text }` y `resetEmail(...)`: es-AR, sin PII salvo el nombre de la ONG, link único.

- [ ] **Step 1: Write failing tests**: `resolve` devuelve TGG y lanza con ONG suspendida; `getMailer()` elige Resend con `RESEND_API_KEY` (fetch mockeado: header `Authorization: Bearer`, body con `to`, `from`, `subject`), consola sin clave en dev, `{ok:false}` sin clave en prod; las plantillas contienen el link y el nombre de la ONG y **no** contienen `miong.invalid`.
- [ ] **Step 2:** `pnpm vitest run src/lib/tenant src/lib/mail` → FAIL.
- [ ] **Step 3: Implement** con las firmas de Interfaces; `fetch` nativo, sin dependencias nuevas.
- [ ] **Step 4:** → PASS. Documentar `RESEND_API_KEY`, `MAIL_FROM` en `.env.example`.
- [ ] **Step 5: Commit** `feat(mail): Mailer con Resend y seam resolveRequestTenant`.

### Task 5: Throttling de login

**Files:**
- Create: `src/lib/identity/throttle.ts`
- Test: `src/lib/identity/throttle.test.ts`, `supabase/tests/isolation/identity.db.test.ts` (caso de concurrencia)

**Interfaces:**
- Produces:
  - `checkThrottle(tenantId: string, loginEmail: string, ip: string): Promise<{ allowed: boolean; retryAfterSec?: number }>`.
  - `recordFailure(tenantId, loginEmail, ip): Promise<void>`, `recordSuccess(tenantId, loginEmail, ip): Promise<void>` (limpia).
  - Política: 5 fallos en 15 min por `(tenant,email,ip)` → bloqueo 15 min con backoff ×2 hasta 24 h; además 20 fallos/15 min por IP en la ONG. Devuelve el mismo `allowed:false` exista o no el email.
  - Función SQL `public.login_throttle_hit(p_tenant uuid, p_email text, p_ip inet) returns timestamptz` atómica (`security definer`, `service_role`), para que no haya carrera.

- [ ] **Step 1: Write failing tests**: 5 fallos → 6.º `allowed:false`; éxito limpia; ventana vencida resetea; 20 intentos concurrentes (`Promise.all`) no pierden cuenta (db test); email inexistente se comporta idéntico.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar `throttle.ts` sobre la función SQL (agregar `login_throttle_hit` a 0035). **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(identity): throttling de login atómico por ONG, email e IP`.

### Task 6: Login por ONG

**Files:**
- Create: `src/lib/identity/login.ts`
- Modify: `src/app/login/actions.ts`, `src/app/login/page.tsx` (sin cambios visuales; muestra el nombre de la ONG si ya hay branding, si no el actual)
- Test: `src/lib/identity/login.test.ts`, `src/app/login/actions.test.ts`

**Interfaces:**
- Consumes: Task 2 (`normalizeEmail`), Task 3 (`tenant_user_for_login`), Task 4 (`resolveRequestTenant`), Task 5 (throttle).
- Produces: `authenticate(input: { email: string; password: string; ip: string }): Promise<{ ok: true } | { ok: false; error: "credenciales" | "bloqueado"; retryAfterSec?: number }>`.
  - Pasos: normaliza; `checkThrottle`; busca alias (si no existe, hace `signInWithPassword` contra un alias ficticio fijo para igualar tiempo); `signInWithPassword({ email: alias, password })`; en éxito verifica `claims.app_metadata.tenant_id === tenant.id` (si no: `signOut` y `credenciales`); registra éxito/fallo; usuario con `disabled_at` o perfil inactivo → `credenciales`.
  - `signIn` (server action) mantiene firma `(prev, formData)` y devuelve `{ error }` con `"Email o contraseña incorrectos."` o `"Demasiados intentos. Probá de nuevo en unos minutos."`; la IP sale de `x-forwarded-for` (primer valor) solo para el throttle.

- [ ] **Step 1: Write failing tests** (supabase mockeado a nivel módulo): email desconocido y contraseña mala devuelven el **mismo** `{error}`; sesión de otra ONG (`tenant_id` distinto) se cierra y devuelve error; con 5 fallos devuelve `bloqueado`; mayúsculas/espacios en el email se normalizan; la action nunca incluye `alias` en la respuesta.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `pnpm test`.
- [ ] **Step 5: Commit** `feat(auth): login por ONG con alias, throttling y anti-enumeración`.

### Task 7: Gestión de usuarios por ONG (`ajustes/roles`) con alias

**Files:**
- Create: `src/lib/identity/users.ts`
- Modify: `src/app/admin/ajustes/roles/actions.ts`, `page.tsx`, `actions.test.ts`; `src/lib/auth/roles.ts` (agregar `tenantId` a `Profile` desde `claims.app_metadata.tenant_id`)
- Test: `src/lib/identity/users.test.ts`, `supabase/tests/isolation/identity.db.test.ts` (último presidente por ONG)

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces (`users.ts`, todas reciben `tenantId` explícito):
  - `createTenantUser(tenantId, { loginEmail, fullName, role, invite: boolean, password?: string }): Promise<{ ok: true; userId: string; inviteLink?: string } | { ok: false; error: "email_invalido"|"ya_existe"|"error" }>` — genera uuid, `createUser({ email: buildAlias(...), password: <aleatoria si invite>, email_confirm: true, app_metadata: { tenant_id } })`, inserta `tenant_users`, crea `password_resets(kind='invite')` y manda mail.
  - `changeLoginEmail(tenantId, userId, newEmail): Promise<RoleActionResult>` — solo cambia `tenant_users.login_email` (el alias no cambia); `ya_existe` si choca.
  - `deleteTenantUser(tenantId, userId)` — borra auth user (cascada a `tenant_users`).
  - `ROLES`/`validateRoleChange` sin cambios; `listOrgUsers` muestra `login_email` (no el alias) y usa paginación de `listUsers` (resuelve diferido de F1).
- `actions.ts`: `createUser` acepta `invite` (default `true`; el campo contraseña pasa a opcional), mantiene `setUserPassword` solo si no hay invitación pendiente; todas obtienen la ONG de `requirePermission("roles")` → `profile.tenantId`, ya no de `DEFAULT_TENANT_ID`.

- [ ] **Step 1: Write failing tests**: crear con invitación guarda alias en auth y `login_email` real en `tenant_users`; mismo email en otra ONG permitido; `ya_existe` en la misma; `updateUserDetails` cambia `login_email` y deja el alias; `deleteUser` del único presidente falla en A aunque B tenga presidente (db test); `listOrgUsers` nunca devuelve `miong.invalid`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar y ajustar actions/UI (campo "Enviar invitación por email" activado por defecto; si el mailer devuelve `ok:false`, la UI muestra el enlace para copiar). **Step 4:** PASS (`pnpm test`, `tsc`, `pnpm test:db`).
- [ ] **Step 5: Commit** `feat(roles): usuarios por ONG con alias, invitación y paginación`.

### Task 8: Invitación y recuperación de contraseña

**Files:**
- Create: `src/lib/identity/reset.ts`, `src/app/recuperar/{page.tsx,actions.ts}`, `src/app/invitacion/[token]/{page.tsx,actions.ts}`
- Test: `src/lib/identity/reset.test.ts`, `src/app/recuperar/actions.test.ts`, `src/app/invitacion/[token]/actions.test.ts`; db test en `identity.db.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 4, 5.
- Produces:
  - `requestReset(tenantId: string, rawEmail: string, ip: string): Promise<void>` — siempre resuelve igual; si existe, invalida resets previos (`used_at = now()`), crea uno (`kind='reset'`, 1 h) y manda mail al **email real**; throttle por IP.
  - `consumeToken(token: string, newPassword: string): Promise<{ ok: true } | { ok: false; error: "invalido" | "vencido" | "password_corta" | "password_larga" }>` — valida con `validatePassword`, marca `used_at` en una sola sentencia atómica (`update … where used_at is null and expires_at > now() returning`), `updateUserById({ password })`, invalida sesiones del usuario.
  - Rutas: `/recuperar` (formulario → mensaje fijo "Si el email existe, te mandamos un enlace.") y `/invitacion/[token]` (fijar contraseña; también sirve para reset).

- [ ] **Step 1: Write failing tests**: token usado dos veces → segundo `invalido`; vencido → `vencido`; emitir uno nuevo invalida el anterior; token de ONG A no cambia la contraseña de usuario de ONG B (db test); respuesta de `requestReset` idéntica con email inexistente (mismo valor y sin llamar al mailer); el enlace usa solo el hash en base (`password_resets.token_hash` ≠ token).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `feat(auth): invitación y recuperación de contraseña propias con tokens de un solo uso`.

### Task 9: Sesiones previas, proxy y `staff lee directorio`

**Files:**
- Modify: `src/lib/supabase/session.ts`, `src/proxy.ts`
- Create: `supabase/migrations/0036_profiles_directory.sql`
- Modify: consumidores de `profiles` embebido (`lead_drawer`, `actor:profiles(...)` en leads/inbox)
- Test: `src/lib/supabase/session.test.ts`, `supabase/tests/isolation/identity.db.test.ts`

**Interfaces:**
- Produces: `updateSession` — si hay sesión pero `claims.app_metadata.tenant_id` falta, llama `supabase.auth.refreshSession()` una vez; si sigue sin tenant, redirige a `/login` y limpia cookies; si `tenant_id` ≠ ONG resuelta (`resolveRequestTenant`) cierra sesión (§8.5.f).
- Migración 0036: `drop policy "profiles: staff lee directorio"`; reemplazo por vista/función `public.org_directory()` (`security invoker`, filtra por `current_tenant_id()`, columnas `id, full_name, role`) usada por `lead_drawer` y los embeds; test db: un `medico` ya no lista perfiles de otros roles salvo vía función; guardia verde. También auditar `tenant_is_active`/`sole_active_tenant` (quién las ejecuta) y revocar EXECUTE a `authenticated` si ninguna política lo necesita (actualizar `exec.allowlist.json`).

- [ ] **Step 1: Write failing tests**: JWT sin `tenant_id` → se llama `refreshSession` una vez y se continúa; con `tenant_id` distinto → redirect `/login`; db: `select * from profiles` como paciente devuelve solo su fila.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** `pnpm db:reset && pnpm test:db && pnpm test` PASS (revisar smoke de bandeja/leads con el test existente).
- [ ] **Step 5: Commit** `feat(auth): refresco de sesión sin tenant y retiro de "staff lee directorio" (0036)`.

### Task 10: Signup público y config de Auth

**Files:**
- Modify: `supabase/config.jsonc` (`enable_signup: false`, MFA TOTP `enroll_enabled`/`verify_enabled: true`), `docs/runbooks/despliegue-fase-1.md` (nota de ajustes equivalentes en el proyecto hospedado)
- Test: `supabase/tests/isolation/identity.db.test.ts`

**Interfaces:**
- Produces: signup desactivado (todas las cuentas las crea el servidor con service_role); test que intenta `POST /auth/v1/signup` y espera 4xx; runbook con los toggles que hay que replicar en el dashboard (signup off, MFA TOTP on, confirmaciones off).

- [ ] **Step 1: Write failing test** (signup responde error). **Step 2:** FAIL. **Step 3:** Cambiar config; `pnpm db:stop && pnpm db:start`. **Step 4:** PASS.
- [ ] **Step 5: Commit** `chore(auth): signup público desactivado y TOTP habilitado`.

### Task 11: Superadmin base con MFA

**Files:**
- Create: `src/lib/platform/auth.ts`, `src/app/plataforma/{layout.tsx,page.tsx,login/page.tsx,login/actions.ts,mfa/page.tsx,mfa/actions.ts}`, `scripts/create-platform-admin.ts`
- Modify: `src/proxy.ts` (matcher `/plataforma/:path*`, cabecera `X-Robots-Tag: noindex`)
- Test: `src/lib/platform/auth.test.ts`, `supabase/tests/isolation/identity.db.test.ts`

**Interfaces:**
- Produces:
  - `requirePlatformAdmin(): Promise<{ id: string; role: "owner"|"support"|"readonly" }>` — exige sesión del tenant `_platform`, fila en `platform_admins` y `aal === "aal2"`; si no, redirige a `/plataforma/login` o `/plataforma/mfa`.
  - `scripts/create-platform-admin.ts <email> <owner|support|readonly>`: crea el usuario en `_platform` (alias, `app_metadata.tenant_id` = `_platform`), fila en `platform_admins`, imprime enlace de invitación; exige `SUPABASE_SERVICE_ROLE_KEY` local salvo `--yes-hosted`.
  - Páginas: login (mismo `authenticate` contra tenant `_platform`), enrolar TOTP (`auth.mfa.enroll`) y verificar (`challenge`+`verify`). Sin enlaces desde el sitio público; `robots: noindex`.

- [ ] **Step 1: Write failing tests**: usuario ONG normal (aal1 o con `tenant_id` TGG) → `requirePlatformAdmin` redirige; superadmin aal1 → `/plataforma/mfa`; aal2 → acceso; `authenticated` de una ONG no puede leer `platform_admins`; `current_tenant_id()` del superadmin = `_platform` no ve filas de ninguna ONG.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS; probar a mano en el navegador local: alta con script → login → enrolar TOTP → panel vacío.
- [ ] **Step 5: Commit** `feat(plataforma): superadmin base en _platform con MFA obligatorio`.

### Task 12: Tests de aplicación (§12.5 auth), CI y cierre de fase

**Files:**
- Create: `src/app/admin/ajustes/roles/idor.test.ts`
- Modify: `supabase/tests/isolation/full-matrix.db.test.ts` (agrega `tenant_users` a la matriz), `docs/superpowers/spikes/FASE-2-INFORME.md` (nuevo), `docs/superpowers/CHECKPOINT-miong-fase-1.md` → renombrar a `CHECKPOINT-miong.md` con el estado F2, memoria `miong-multitenant.md`

**Interfaces:**
- Produces: tests que prueban que toda action de `ajustes/roles` con un `userId` de otra ONG responde `no_encontrado` sin efecto lateral; que `tenant_id`/`x-tenant-id` en el cuerpo se ignora; informe de salida con criterios (anti-enumeración, "último presidente" por ONG, usuarios de TGG migrados, migración reversible) y nota de reversa de 0035/0036 en `docs/runbooks/tenancy-rollback.md`.

- [ ] **Step 1: Write failing tests** (IDOR con dos ONG sembradas). **Step 2:** FAIL. **Step 3:** Ajustar lo que falle. **Step 4:** corrida completa: `pnpm db:reset && pnpm test:db && pnpm test && pnpm exec tsc --noEmit && pnpm lint` verdes; `gaps.baseline.json = []`.
- [ ] **Step 5: Commit** `test(identity): IDOR de roles, matriz con tenant_users e informe de Fase 2`.

---

## Self-Review

- **Cobertura §13 Fase 2:** `tenant_users` + alias (T3), login por ONG (T6), invitación/recuperación (T8) con proveedor (T4), throttling (T5), migración de usuarios TGG (T3 backfill; conserva contraseña, mejor que Q-C), `ajustes/roles` (T7), superadmin MFA (T11). Diferidos de F1: `refreshSession`, `staff lee directorio`, `tenant_is_active`, signup, `listUsers` paginado, email único global (T7–T10). Salida §12.5 auth, anti-enumeración, último presidente por ONG (T6, T7, T12).
- **Tipos:** `buildAlias`, `normalizeEmail`, `newToken`/`hashToken`, `resolveRequestTenant`, `Mailer`, `authenticate`, `checkThrottle`, `consumeToken` se usan con las mismas firmas en todas las tareas.
- **Riesgos abiertos:** (1) envío real de correo exige `RESEND_API_KEY` y dominio verificado (P2) — sin eso, la UI muestra el enlace; (2) vía de swap de email decidida por T1; (3) en hospedado, TOTP y signup se activan a mano (runbook).
