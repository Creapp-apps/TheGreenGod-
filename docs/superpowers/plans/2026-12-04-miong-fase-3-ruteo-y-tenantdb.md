# MiONG Fase 3 — Resolución de ONG por Host, ruteo y `getTenantDb` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada request sabe de qué ONG es por su `Host` (dominio propio verificado o `slug.miong.com.ar`), con un header firmado que el código verifica en cada Server Component, Server Action y route handler; el servidor deja de usar `service_role` para datos de ONG y pasa a `getTenantDb(tenantId)`, que no puede ver ni tocar otra ONG.

**Architecture:** `src/proxy.ts` pasa a correr en todas las rutas (menos estáticos): normaliza el `Host`, lo resuelve contra `tenants`/`tenant_domains` con una caché por proceso de 30 s, borra todo `x-tenant-*` entrante y firma `x-tenant-id|slug|host|name` con HMAC ligado al host. `getTenant()` verifica esa firma y la compara con el `Host` real. `getTenantDb(tenantId)` tiene dos implementaciones tras la misma interfaz: plan A (JWT HS256 de 30 s con rol `tenant_service` y claim `tenant_id`; la RLS de la base aísla) y plan B (envoltorio que agrega el filtro de ONG a todo select/insert/upsert/update/delete). Un selector por variable de entorno elige; si falta configuración, falla cerrado. `service_role` queda solo en `src/lib/platform/db.ts`, importable desde una lista blanca que un test de AST hace cumplir.

**Tech Stack:** Next.js 16 (proxy en runtime Node.js; leer las guías citadas abajo antes de tocar proxy, headers o caché), Supabase local (Postgres + PostgREST + GoTrue + Storage), `@supabase/ssr`, `@supabase/supabase-js`, vitest (`pnpm test`, `pnpm test:db`, nuevo `pnpm test:e2e`), API REST de Vercel (solo detrás de `DomainProvider`; nunca en tests), TypeScript compiler API (ya está `typescript` en devDependencies) para los tests de AST.

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§6.3, §6.4, §6.5, §7.2.4, §7.4, §8 completo con el ruling §21 P7 —subdominio `slug.miong.com.ar` reemplaza al modo ruta—, §10.2–10.4 solo en lo que toca a `getTenantDb`, §12.5–12.7, §13 Fase 3, §20 Q-A/Q-B, §21 P3). Lecturas obligatorias: `docs/superpowers/spikes/S1.md` (plan A/B), `S4.md` (Vercel), `S5.md` (proxy y header firmado), `FASE-1-INFORME.md` (inventario "Huecos de la app", arrastres F3), `FASE-2-INFORME.md` (puerta 9, diferidos F3), `docs/superpowers/CHECKPOINT-miong.md`.

**Guías de Next 16 que este plan usa (citar en el código cuando aplique):**
- `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/proxy.md` — sin `matcher` corre en todo, incluidos estáticos (usar matcher negativo); orden de ejecución: los `headers` de `next.config` corren **antes** que el proxy; los Server Functions son POST a la ruta donde viven, así que "verificar auth dentro de cada Server Function, no solo en el proxy".
- `node_modules/next/dist/docs/01-app/02-guides/cdn-caching.md` — páginas dinámicas salen con `private, no-cache, no-store, max-age=0, must-revalidate`; `Vary` y el parámetro `_rsc`.
- `node_modules/next/dist/docs/01-app/02-guides/caching-without-cache-components.md` — `unstable_cache` (keyParts, tags), `export const revalidate` (ISR). `cacheComponents` **no** está activado en `next.config.ts`.
- `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/headers.md` y `.../rewrites.md`.
- `node_modules/next/dist/docs/01-app/02-guides/multi-tenant.md` — remite al "Platforms starter kit" (mismo patrón que S4/S5).

## Global Constraints

- **Nada se despliega ni se pushea.** Todo corre contra Supabase local. Rama `feat/miong-fase-0`, un solo PR final cuando el usuario lo pida.
- **Puerta de release:** ninguna fila en `public.tenants` del hospedado además de TGG (`00000000-0000-4000-8000-000000000001`) y `_platform` (`…00ff`) hasta cerrar la Fase 3 (bloqueo 7 de F1 / 6 de F2). Los tests crean A, B y C solo en local (`seedTenants()`).
- No se toca DNS ni se agrega ningún dominio real en Vercel. Los tests nunca llaman a la API de Vercel ni a DNS reales (usan `FakeDomainProvider` y `FakeDnsVerifier`).
- `tenant_id` **nunca** sale de input del usuario (body, query, header, cookie): solo de `getTenant()` (header firmado por el proxy y verificado contra el `Host`) o del JWT (§6.3.4).
- Solo se usa el header `Host`. `X-Forwarded-Host`, `Forwarded` y `X-Original-Host` se ignoran siempre (S5).
- Cookies de sesión **por host**: nunca se fija `Domain` (y menos `Domain=.miong.com.ar`). `SameSite=Lax`, `Secure` en producción.
- Slugs: `^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$`, sin `--`, fuera de `RESERVED_SLUGS` (§8.4). Cambio de slug → redirección permanente (308) desde el slug viejo; un slug liberado no se reasigna por 12 meses.
- `getTenantDb` falla cerrado: sin configuración válida **lanza**; nunca cae a `service_role` ni cambia de plan sola. Token del plan A: HS256, `role = "tenant_service"`, claim de primer nivel `tenant_id`, **TTL 30 s** (PostgREST acepta 30 s más de gracia → ventana total ≤ 60 s, §6.3 y checkpoint), se renueva cuando le quedan < 10 s.
- Variables de entorno nuevas (todas de servidor, nunca `NEXT_PUBLIC_`): `MIONG_ROOT_DOMAIN` (prod `miong.com.ar`, dev `localhost`), `PLATFORM_HOST` (host privado del superadmin; nombre lo elige el usuario, §21 P3), `DEV_TENANT_SLUG` (solo fuera de producción; default `the-green-god`), `TENANT_HEADER_SECRET` (≥ 32 bytes), `TENANT_DB_MODE` (`jwt` | `filter`), `SUPABASE_JWT_SECRET`, `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`.
- Migraciones nuevas desde **0038**, cada una con su bloque de reversa en `docs/runbooks/tenancy-rollback.md`, ensayado en local.
- Toda tabla nueva de ONG nace con RLS `enable`+`force`, `tenant_isolation` restrictiva y entra en la guardia (§12.2); las de plataforma van a `PLATFORM_TABLES`.
- Cada tarea termina con `pnpm test`, `pnpm exec tsc --noEmit` y `pnpm lint` verdes; si toca SQL, además `pnpm db:reset && pnpm test:db`. `gaps.baseline.json` sigue en `[]`.
- Copy es-AR (voseo). Página de host desconocido: 404 genérico de Next, sin nombre de ninguna ONG.
- Commits con el pie de atribución que indique el controlador.

## Review Focus

- **IDOR cross-ONG en cada superficie nueva** (acciones de dominios, rutas `/plataforma/*` nuevas, acciones migradas a `getTenantDb`): sesión de A + id de B → `no_encontrado`/404 y B intacto. Lo fijan los casos de `IDOR_CASES` que agrega cada tarea (Tasks 10–18, 22, 23) y la guardia de inventario de la Task 24.
- **Spoofing de Host:** `Host` desconocido con `X-Forwarded-Host`/`Forwarded` de una ONG real, `x-tenant-*` inyectados por el cliente, header firmado copiado de otro host → 404 o `getTenant()` lanza. Tests en Tasks 4 y 5.
- **Cache poisoning entre ONG:** la misma ruta pública pedida A/B/A/B nunca devuelve contenido de la otra (ISR, `generateStaticParams`, cachés de módulo, `Vary: Host`). Tests en Tasks 20 y 25.
- **`getTenantDb` que degrada a `service_role` sin avisar:** falta `SUPABASE_JWT_SECRET`, `TENANT_DB_MODE` vacío o inválido, tenant inválido o `_platform` → lanza; nunca devuelve un cliente sin filtro. Tests en Task 8; el AST de la Task 7 prohíbe el cliente crudo.
- **Cookies de sesión entre subdominios:** ningún `Set-Cookie` lleva `Domain=`; una cookie de `a.miong.com.ar` presentada en `b.miong.com.ar` → sesión cerrada (signOut local) y redirección a `/login`. Tests en Tasks 6 y 25.

---

## Inventario de `service_role` (relevado el 2026-12-04)

Comando: `grep -rln "createAdminClient\|SUPABASE_SERVICE_ROLE_KEY" src scripts | grep -v '\.test\.'` → **36 archivos en `src/` (35 consumidores + la fábrica) y 1 script**. Son más que los 29 del informe de F1 porque F2 sumó identidad, plataforma y `resolve.ts`. Además 28 tests mockean `@/lib/supabase/admin`: cada tarea que migra un archivo actualiza los mocks de sus tests.

Archivos que reciben el cliente por parámetro y también cambian: `src/lib/asociacion/submit.ts`, `src/lib/time/zone.ts`, `src/lib/bot/redaccion.ts`.

| # | Archivo | Clase | Destino | Tarea |
|---|---|---|---|---|
| 1 | `src/lib/supabase/admin.ts` | fábrica | se mueve a `src/lib/platform/db.ts`; se borra | 7 → 18 |
| 2 | `src/lib/tenant/resolve.ts` | plataforma (resolver ONG) | pasa a leer `getTenant()`; la consulta va a `src/lib/tenant/lookup.ts` (lista blanca) | 3, 4 |
| 3 | `src/lib/platform/auth.ts` | plataforma (`platform_admins`) | lista blanca | 18 |
| 4 | `scripts/create-platform-admin.ts` | plataforma (script) | lista blanca | 18 |
| 5 | `src/lib/identity/login.ts` | plataforma (GoTrue + `tenant_user_for_login`) | lista blanca | 18 |
| 6 | `src/lib/identity/throttle.ts` | plataforma (`login_throttle_*`) | lista blanca | 18 |
| 7 | `src/lib/identity/reset.ts` | plataforma (`password_resets`, GoTrue) | lista blanca; `tenants.name` vía `getTenantDb` | 18 |
| 8 | `src/lib/identity/users.ts` | plataforma (GoTrue + `tenant_users`) | lista blanca para Auth/`tenant_users`; `profiles`/`doctors` vía `getTenantDb` | 18 |
| 9 | `src/app/admin/ajustes/roles/actions.ts` | ONG | `getTenantDb` + `identity/users.ts` | 13 |
| 10 | `src/lib/catalogo/public.ts` | ONG (sitio público) | `getTenantDb` | 11 |
| 11 | `src/lib/site-copy/public.ts` | ONG (sitio público) | `getTenantDb` | 11 |
| 12 | `src/lib/landing/public-media.ts` | ONG (sitio público) | `getTenantDb` | 11 |
| 13 | `src/lib/org/public-contact.ts` | ONG (sitio público) | `getTenantDb` | 11 |
| 14 | `src/lib/publico/rate-limit.ts` | ONG (sitio público) | `getTenantDb` | 12 |
| 15 | `src/lib/turnos/public-booking.ts` | ONG (sitio público) | `getTenantDb` | 12 |
| 16 | `src/app/(public)/actions.ts` | ONG (sitio público) | `getTenantDb` | 12 |
| 17 | `src/app/(public)/asociarme/firmar/[token]/actions.ts` | ONG (sitio público) | `getTenantDb` | 12 |
| 18 | `src/app/admin/ajustes/actions.ts` | ONG (panel) | `getTenantDb` | 13 |
| 19 | `src/app/admin/ajustes/textos/actions.ts` | ONG (panel) | `getTenantDb` | 13 |
| 20 | `src/app/admin/ajustes/imagenes/actions.ts` | ONG (panel + storage) | `getTenantDb` + `getTenantStorage` | 13 |
| 21 | `src/app/admin/ajustes/documentos/actions.ts` | ONG (panel + storage) | `getTenantDb` + `getTenantStorage` | 13 |
| 22 | `src/app/admin/catalogo/actions.ts` | ONG (panel + storage) | `getTenantDb` + `getTenantStorage` | 14 |
| 23 | `src/app/admin/medicos/actions.ts` | ONG (panel + storage) | `getTenantDb` + `getTenantStorage` | 14 |
| 24 | `src/app/admin/socios/actions.ts` | ONG (panel) | `getTenantDb` | 15 |
| 25 | `src/app/admin/leads-lista/actions.ts` | ONG (panel) | `getTenantDb` | 15 |
| 26 | `src/app/admin/turnos/actions.ts` | ONG (panel) | `getTenantDb` | 15 |
| 27 | `src/app/admin/finanzas/insumos/actions.ts` | ONG (panel + storage) | `getTenantDb` + `getTenantStorage` | 15 |
| 28 | `src/app/admin/dispensario/[id]/ticket/route.ts` | ONG (route handler) | `getTenantDb` | 15 |
| 29 | `src/app/admin/actions.ts` | ONG (bandeja) | `getTenantDb` | 16 |
| 30 | `src/app/admin/conversation-actions.ts` | ONG (bandeja) | `getTenantDb` | 16 |
| 31 | `src/lib/meta/inbox.ts` | ONG (bandeja, lo llama el webhook) | `getTenantDb` con `tenantId` explícito | 16 |
| 32 | `src/lib/bot/runner.ts` | ONG (bot) | `getTenantDb` con `tenantId` explícito | 16 |
| 33 | `src/lib/bot/redaccion.ts` | ONG (bot) | recibe `TenantDb` | 16 |
| 34 | `src/lib/meta/receive.ts` | webhook | resuelve la ONG (`resolveInboundTenant`) y usa `getTenantDb` | 16 |
| 35 | `src/lib/meta/instagram-poll.ts` | cron | `getTenantDb(LEGACY_INTEGRATION_TENANT_ID)` | 17 |
| 36 | `src/app/api/cron/inactividad/route.ts` | cron | `getTenantDb(LEGACY_INTEGRATION_TENANT_ID)` | 17 |
| 37 | `src/app/api/cron/limpiar-borradores/route.ts` | cron (fan-out) | `listActiveTenantIds()` + `getTenantDb` por ONG | 17 |

**Lista blanca final** (`PLATFORM_DB_ALLOWLIST`, Task 18 la cierra): `src/lib/platform/db.ts`, `src/lib/platform/auth.ts`, `src/lib/platform/tenants.ts`, `src/lib/tenant/lookup.ts`, `src/lib/tenant/db.ts`, `src/lib/tenant/storage.ts`, `src/lib/identity/login.ts`, `src/lib/identity/throttle.ts`, `src/lib/identity/reset.ts`, `src/lib/identity/users.ts`, `src/lib/domains/service.ts`, `scripts/create-platform-admin.ts`. (`tenant/db.ts` y `tenant/storage.ts` están porque el plan B y el modo `filter` de storage usan la clave de servicio por debajo; son la única puerta y no exponen el cliente crudo.)

**Credenciales de integración en F3:** Meta e Instagram siguen con variables de entorno de la instalación (son de TGG). Por eso webhook y crons de WhatsApp/Instagram operan solo sobre `LEGACY_INTEGRATION_TENANT_ID = DEFAULT_TENANT_ID`. El webhook por ONG (`/api/webhooks/meta/[webhookKey]`) y el fan-out real con credenciales por ONG son de la Fase 5.

---

## File Structure

- `src/lib/tenant/host.ts` — `normalizeHost`, `classifyHost`, `hostConfigFromEnv` (puro).
- `src/lib/tenant/slugs.ts` — `RESERVED_SLUGS`, `isValidSlug` (puro).
- `src/lib/tenant/host-cache.ts` — caché por proceso con TTL e invalidación (puro).
- `src/lib/tenant/lookup.ts` — `resolveHost()`: consulta `tenants`, `tenant_domains`, `tenant_slug_redirects` con el cliente de plataforma.
- `src/lib/tenant/signed-header.ts` — firma y verificación HMAC de `x-tenant-*`.
- `src/lib/tenant/current.ts` — `getTenant()`, `getOngTenant()`.
- `src/lib/tenant/resolve.ts` — `resolveRequestTenant()` queda como alias de `getOngTenant()`.
- `src/lib/tenant/db.ts` — `getTenantDb()`, `TenantDb`, planes A y B, selector.
- `src/lib/tenant/storage.ts` — `getTenantStorage()`, `TenantStorage`.
- `src/lib/tenant/testing/instrumented.ts` — `getTenantDb` instrumentado para tests (§12.5 plan B).
- `src/lib/platform/db.ts` — `createPlatformClient()`, único lugar con `SUPABASE_SERVICE_ROLE_KEY`.
- `src/lib/platform/allowlist.ts` + `allowlist.test.ts` — lista blanca y test de AST.
- `src/lib/platform/tenants.ts` — `listActiveTenantIds()` para crons.
- `src/lib/domains/{provider.ts,vercel.ts,fake.ts,dns.ts,service.ts}` — alta y verificación de dominios.
- `src/app/admin/ajustes/dominios/{page.tsx,actions.ts}` — pantalla del Presidente.
- `src/app/plataforma/{invitacion/[token],recuperar}/*` — superadmin por su host.
- `src/proxy.ts`, `src/lib/supabase/session.ts` — proxy global por Host.
- `src/lib/auth/roles.ts` — puerta "ONG del JWT = ONG del pedido".
- `supabase/migrations/0038_tenant_routing.sql`, `0039_tenant_service_storage.sql`, `0040_tenant_service_trim.sql`, `0041_retire_fallback.sql`.
- `supabase/tests/isolation/app-idor.db.test.ts`, `app-inventory.ts`, `idor-cases.ts` — IDOR de la app con inventario generado.
- `supabase/tests/isolation/routing.db.test.ts`, `tenant-db.db.test.ts`, `tenant-service-grants.json`.
- `tests/e2e/*.e2e.ts` + `vitest.e2e.config.ts` + `scripts/e2e/start.sh` — ruteo, sesión y caché contra `next start`.

---

### Task 1: Reglas de host y slugs (funciones puras)

**Files:**
- Create: `src/lib/tenant/host.ts`, `src/lib/tenant/slugs.ts`
- Test: `src/lib/tenant/host.test.ts`, `src/lib/tenant/slugs.test.ts`

**Interfaces:**
- Produces:
  - `type HostConfig = { rootDomain: string; platformHost: string; devTenantSlug: string | null; production: boolean }`
  - `hostConfigFromEnv(env?: Record<string, string | undefined>): HostConfig` — `production = env.NODE_ENV === "production"`; `devTenantSlug = production ? null : (env.DEV_TENANT_SLUG ?? DEFAULT_TENANT_SLUG)`; lanza si falta `MIONG_ROOT_DOMAIN` o `PLATFORM_HOST`.
  - `normalizeHost(raw: string | null | undefined): string | null`
  - `type HostClass = { kind: "platform" } | { kind: "subdomain"; slug: string } | { kind: "custom"; hostname: string } | { kind: "unknown" }`
  - `classifyHost(host: string | null, cfg: HostConfig): HostClass`
  - `RESERVED_SLUGS: readonly string[]`, `isValidSlug(slug: string): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// host.test.ts
const cfg = { rootDomain: "miong.com.ar", platformHost: "consola.miong.com.ar", devTenantSlug: null, production: true };
test("normalizeHost: minúsculas, sin puerto, sin punto final", () => {
  expect(normalizeHost("TGG.Miong.com.ar:443")).toBe("tgg.miong.com.ar");
  expect(normalizeHost("ong.org.")).toBe("ong.org");
});
test("normalizeHost: rechaza basura", () => {
  for (const h of ["", " ", "a b.com", "ong.org/x", "user@ong.org", "ong..org", "-ong.org", null, undefined, "x".repeat(254)])
    expect(normalizeHost(h as string)).toBeNull();
});
test("classifyHost: subdominio, dominio propio, plataforma", () => {
  expect(classifyHost("tgg.miong.com.ar", cfg)).toEqual({ kind: "subdomain", slug: "tgg" });
  expect(classifyHost("ong.org", cfg)).toEqual({ kind: "custom", hostname: "ong.org" });
  expect(classifyHost("consola.miong.com.ar", cfg)).toEqual({ kind: "platform" });
});
test("classifyHost: raíz, www, dos niveles, slug inválido o reservado → unknown", () => {
  for (const h of ["miong.com.ar", "www.miong.com.ar", "a.b.miong.com.ar", "admin.miong.com.ar", "x--y.miong.com.ar"])
    expect(classifyHost(h, cfg)).toEqual({ kind: "unknown" });
});
test("classifyHost: IP y localhost en producción → unknown", () => {
  for (const h of ["127.0.0.1", "localhost", "10.0.0.1", "[::1]"]) expect(classifyHost(h, cfg)).toEqual({ kind: "unknown" });
});
test("classifyHost: en desarrollo localhost y 127.0.0.1 → DEV_TENANT_SLUG; a.localhost → slug a", () => {
  const dev = { rootDomain: "localhost", platformHost: "plataforma.localhost", devTenantSlug: "the-green-god", production: false };
  expect(classifyHost("localhost", dev)).toEqual({ kind: "subdomain", slug: "the-green-god" });
  expect(classifyHost("127.0.0.1", dev)).toEqual({ kind: "subdomain", slug: "the-green-god" });
  expect(classifyHost("ong-a.localhost", dev)).toEqual({ kind: "subdomain", slug: "ong-a" });
  expect(classifyHost("plataforma.localhost", dev)).toEqual({ kind: "platform" });
});
test("hostConfigFromEnv: DEV_TENANT_SLUG se ignora en producción", () => {
  expect(hostConfigFromEnv({ NODE_ENV: "production", MIONG_ROOT_DOMAIN: "miong.com.ar", PLATFORM_HOST: "c.miong.com.ar", DEV_TENANT_SLUG: "x" }).devTenantSlug).toBeNull();
});
// slugs.test.ts
test("isValidSlug", () => {
  expect(isValidSlug("the-green-god")).toBe(true);
  for (const s of ["a", "ab-", "-ab", "a--b", "Ab", "a_b", "a".repeat(41), "admin", "www", "plataforma", "_next"]) expect(isValidSlug(s)).toBe(false);
});
test("RESERVED_SLUGS incluye los de §8.4", () => {
  for (const s of ["admin", "api", "app", "www", "login", "plataforma", "_next", "static", "public", "assets", "auth", "webhooks", "cron", "status", "soporte", "miong", "recuperar", "invitacion", "consola"])
    expect(RESERVED_SLUGS).toContain(s);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/host.test.ts src/lib/tenant/slugs.test.ts`
Expected: FAIL ("Cannot find module './host'").

- [ ] **Step 3: Implement `host.ts` and `slugs.ts`**

`normalizeHost`: quita puerto (también `[::1]:3000`), punto final y pasa a minúsculas; valida con `domainToASCII` de `node:url` y cada etiqueta con `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`; largo ≤ 253. `classifyHost`: platform si es igual a `platformHost`; subdominio solo si hay **exactamente una** etiqueta delante de `rootDomain` y pasa `isValidSlug`; IP literal (v4/v6) o `localhost` → `unknown` salvo en desarrollo con `devTenantSlug`; el resto → `custom`. `RESERVED_SLUGS` agrega a la lista de §8.4 cada segmento de primer nivel de `src/app` (`admin`, `login`, `recuperar`, `invitacion`, `acceso-denegado`, `plataforma`, `api`, …) y `consola`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test src/lib/tenant/host.test.ts src/lib/tenant/slugs.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tenant/host.ts src/lib/tenant/slugs.ts src/lib/tenant/host.test.ts src/lib/tenant/slugs.test.ts
git commit -m "feat(tenant): normalización y clasificación de Host, slugs reservados"
```

---

### Task 2: Migración 0038 — slugs, redirecciones y estado de dominios

**Files:**
- Create: `supabase/migrations/0038_tenant_routing.sql`
- Modify: `supabase/tests/isolation/guard.ts` (`PLATFORM_TABLES` += `tenant_slug_redirects`), `scripts/verify-tenant-migration.sql`, `docs/runbooks/tenancy-rollback.md` (bloque 0038), `src/types/database.types.ts` (`pnpm db:types`)
- Test: `supabase/tests/isolation/routing.db.test.ts`, `src/lib/tenant/slugs-sql-parity.test.ts`

**Interfaces:**
- Consumes: `RESERVED_SLUGS`, `isValidSlug` (Task 1).
- Produces (SQL):
  - `public.is_reserved_slug(p text) returns boolean` (immutable, `search_path = public, pg_temp`), con la misma lista que `RESERVED_SLUGS`.
  - `tenants_slug_ck`: `slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' and slug not like '%--%' and not is_reserved_slug(slug)` — **excepto** la fila `_platform` (`id = '…00ff'`).
  - Tabla de plataforma `public.tenant_slug_redirects(old_slug text primary key, tenant_id uuid not null references tenants, created_at timestamptz not null default now())`; solo `service_role`.
  - Trigger `tenants_slug_change` (security definer): al cambiar `tenants.slug`, inserta el viejo en `tenant_slug_redirects`; un `slug` nuevo que esté en `tenant_slug_redirects` de **otra** ONG con `created_at > now() - interval '12 months'` → error `slug_reservado`.
  - `tenant_domains` += `status text not null default 'pending' check (status in ('pending','verified','misconfigured','error'))`, `verify_token_hash text`, `dns_records jsonb not null default '[]'`, `last_checked_at timestamptz`, `updated_at timestamptz not null default now()`; check `verified_at is not null` ⇔ `status in ('verified','misconfigured')`.
  - `public.set_primary_domain(p_domain_id uuid) returns void` (security definer, solo `service_role`): en una transacción apaga el primario actual de la ONG de ese dominio y prende este; error `dominio_no_verificado` si `verified_at is null`.

- [ ] **Step 1: Write the failing tests**

```ts
// routing.db.test.ts (contra la base local, como el resto de supabase/tests/isolation)
test("tenants_slug_ck: rechaza reservado, doble guion y mayúsculas", async () => {
  for (const s of ["admin", "a--b", "Abc"]) await expect(db.query("update tenants set slug=$1 where id=$2", [s, TENANTS.A.id])).rejects.toThrow(/tenants_slug_ck/);
});
test("cambio de slug deja redirección y bloquea el viejo 12 meses para otra ONG", async () => {
  await db.query("update tenants set slug='ong-a-nueva' where id=$1", [TENANTS.A.id]);
  expect((await db.query("select tenant_id from tenant_slug_redirects where old_slug=$1", [TENANTS.A.slug])).rows[0].tenant_id).toBe(TENANTS.A.id);
  await expect(db.query("update tenants set slug=$1 where id=$2", [TENANTS.A.slug, TENANTS.B.id])).rejects.toThrow(/slug_reservado/);
});
test("la misma ONG puede volver a su slug viejo", async () => { /* A vuelve a TENANTS.A.slug → ok */ });
test("set_primary_domain: un solo primario y no acepta dominios sin verificar", async () => { /* dos dominios verificados de A: alternar primario; is_primary = true en uno solo; dominio pending → dominio_no_verificado */ });
test("tenant_slug_redirects y set_primary_domain: sin acceso para authenticated, anon y tenant_service", async () => { /* asUser/asTenantService/asAnon → 401/403 o 0 filas */ });
// slugs-sql-parity.test.ts
test("RESERVED_SLUGS coincide con is_reserved_slug de 0038", () => {
  const sql = readFileSync("supabase/migrations/0038_tenant_routing.sql", "utf8");
  expect(parseReservedArray(sql).sort()).toEqual([...RESERVED_SLUGS].sort());
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm db:reset && pnpm test:db supabase/tests/isolation/routing.db.test.ts && pnpm test src/lib/tenant/slugs-sql-parity.test.ts`
Expected: FAIL (no existe `tenant_slug_redirects`; no existe el archivo 0038).

- [ ] **Step 3: Write `0038_tenant_routing.sql`**

`parseReservedArray` en el test lee el literal `array['admin', …]` que está entre los marcadores `-- reserved:begin` y `-- reserved:end`. Antes del check, verificar que TGG cumple (`the-green-god` sí cumple). Agregar el bloque de reversa al runbook y el chequeo nuevo a `verify-tenant-migration.sql`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm db:reset && pnpm test:db && pnpm db:types && pnpm test src/lib/tenant/slugs-sql-parity.test.ts`
Expected: PASS; `gaps.baseline.json` sigue en `[]`.

- [ ] **Step 5: Ensayar la reversa de 0038**

Run: `supabase db reset --version 0037` y comparar el esquema con la reversa aplicada sobre 0038 (mismo método que F2).
Expected: esquema idéntico.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/0038_tenant_routing.sql supabase/tests/isolation/routing.db.test.ts supabase/tests/isolation/guard.ts src/lib/tenant/slugs-sql-parity.test.ts src/types/database.types.ts scripts/verify-tenant-migration.sql docs/runbooks/tenancy-rollback.md
git commit -m "feat(db): 0038 slugs válidos, redirecciones de slug y estado de dominios"
```

---

### Task 3: `resolveHost()` con caché por proceso

**Files:**
- Create: `src/lib/tenant/host-cache.ts`, `src/lib/tenant/lookup.ts`
- Test: `src/lib/tenant/host-cache.test.ts`, `src/lib/tenant/lookup.test.ts`, `supabase/tests/isolation/routing.db.test.ts` (casos de `resolveHost` contra la base)

**Interfaces:**
- Consumes: `HostConfig`, `classifyHost`, `normalizeHost` (Task 1); tablas de 0038 (Task 2). Por ahora usa `createAdminClient` de `@/lib/supabase/admin`; la Task 7 lo cambia a `createPlatformClient`.
- Produces:
  - `type ResolvedTenant = { id: string; slug: string; name: string; host: string }`
  - `type HostResolution = { kind: "tenant"; tenant: ResolvedTenant } | { kind: "platform"; host: string } | { kind: "redirect"; location: string } | { kind: "not_found" }`
  - `HOST_CACHE_TTL_MS = 30_000`, `HOST_CACHE_NEGATIVE_TTL_MS = 5_000`, `HOST_CACHE_MAX = 1_000`
  - `createHostCache(opts: { ttlMs: number; negativeTtlMs: number; maxEntries: number; now?: () => number }): HostCache` con `get(host): HostResolution | undefined`, `set(host, r: HostResolution): void`, `invalidateHost(host): void`, `invalidateTenant(tenantId): void`, `clear(): void`
  - `hostCache: HostCache` (instancia del proceso)
  - `resolveHost(rawHost: string | null, cfg: HostConfig, deps?: { cache?: HostCache; client?: SupabaseClient<Database> }): Promise<HostResolution>`

- [ ] **Step 1: Write the failing tests**

```ts
// host-cache.test.ts
test("vence a los 30 s; not_found a los 5 s", () => { /* now() controlado: tenant visible a 29_999, ausente a 30_000; not_found ausente a 5_000 */ });
test("invalidateTenant borra todos los hosts de esa ONG", () => { /* dos hosts de A + uno de B; invalidateTenant(A) deja solo B */ });
test("no supera maxEntries (saca el más viejo)", () => {});
// lookup.test.ts (cliente simulado)
test("un error de la base lanza y no se guarda en caché", async () => {});
test("subdominio de ONG suspendida → not_found", async () => {});
test("plataforma no consulta la base", async () => {});
// routing.db.test.ts
test("resolveHost: subdominio de A → A; dominio propio verificado de B → B", async () => {});
test("resolveHost: dominio propio sin verificar → not_found", async () => {});
test("resolveHost: ONG C (suspendida) → not_found por subdominio y por dominio", async () => {});
test("resolveHost: slug viejo → redirect 308 a https://<slug-nuevo>.<root> conservando path", async () => {
  // resolveHost recibe solo el host: devuelve location sin path; el proxy agrega path y query (Task 5)
});
test("resolveHost: host del tenant _platform por subdominio → not_found", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/host-cache.test.ts src/lib/tenant/lookup.test.ts`
Expected: FAIL (módulos inexistentes).

- [ ] **Step 3: Implement `host-cache.ts` (Map con orden de inserción) and `lookup.ts`**

`resolveHost`: `custom` → `tenant_domains` con `hostname = host and verified_at is not null` unido a `tenants` con `status = 'active'`; `subdomain` → `tenants.slug = slug and status = 'active' and id <> PLATFORM_TENANT_ID`; si no hay ONG, `tenant_slug_redirects.old_slug = slug` → `redirect` al slug actual de esa ONG (solo si está activa); `platform` → `{ kind: "platform", host }` sin consulta; `unknown` → `not_found`. Guarda en caché solo resultados, nunca errores.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test src/lib/tenant && pnpm test:db supabase/tests/isolation/routing.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tenant/host-cache.ts src/lib/tenant/lookup.ts src/lib/tenant/*.test.ts supabase/tests/isolation/routing.db.test.ts
git commit -m "feat(tenant): resolveHost con caché por proceso de 30 s"
```

---

### Task 4: Header firmado, `getTenant()` y el seam `resolveRequestTenant()`

**Files:**
- Create: `src/lib/tenant/signed-header.ts`, `src/lib/tenant/current.ts`
- Modify: `src/lib/tenant/resolve.ts` (pasa a `getOngTenant()`), `src/lib/tenant/resolve.test.ts`, `.env.example` (variables de Global Constraints)
- Test: `src/lib/tenant/signed-header.test.ts`, `src/lib/tenant/current.test.ts`

**Interfaces:**
- Consumes: `ResolvedTenant` (Task 3), `normalizeHost` (Task 1).
- Produces:
  - `TENANT_HEADERS = { id: "x-tenant-id", slug: "x-tenant-slug", host: "x-tenant-host", name: "x-tenant-name", sig: "x-tenant-sig" } as const`
  - `tenantHeaderSecret(env?: Record<string, string | undefined>): string` — lanza si falta o mide < 32.
  - `signTenant(t: ResolvedTenant, secret: string): string` — HMAC-SHA256 de `v1|id|slug|host|encodeURIComponent(name)`, base64url.
  - `writeTenantHeaders(h: Headers, t: ResolvedTenant, secret: string): void` (borra antes todo `x-tenant-*`; el nombre va con `encodeURIComponent`).
  - `stripTenantHeaders(h: Headers): void` — borra todo header cuyo nombre empiece con `x-tenant-`.
  - `readSignedTenant(h: Headers, secret: string): ResolvedTenant | null` — `timingSafeEqual`; además exige `normalizeHost(h.get("host")) === x-tenant-host`.
  - `class TenantResolutionError extends Error`
  - `getTenant: () => Promise<ResolvedTenant>` (React `cache()`; lee `headers()`; lanza `TenantResolutionError` si no hay firma válida). En el host de plataforma devuelve `{ id: PLATFORM_TENANT_ID, slug: "_platform", name: "MiONG", host }`.
  - `getOngTenant: () => Promise<ResolvedTenant>` — como `getTenant()` pero lanza si es `_platform`.
  - `resolveRequestTenant(): Promise<RequestTenant>` — misma firma que en F2 (`{ id, slug, name }`), ahora devuelve `getOngTenant()`.

- [ ] **Step 1: Write the failing tests**

```ts
// signed-header.test.ts
const secret = "s".repeat(32);
const A = { id: TENANT_A, slug: "ong-a", host: "ong-a.miong.com.ar", name: "ONG Á" };
test("ida y vuelta con el mismo host", () => {
  const h = new Headers({ host: "ong-a.miong.com.ar" }); writeTenantHeaders(h, A, secret);
  expect(readSignedTenant(h, secret)).toEqual(A);
});
test("header firmado para A presentado con Host de B → null", () => {
  const h = new Headers({ host: "ong-b.miong.com.ar" }); writeTenantHeaders(h, A, secret);
  expect(readSignedTenant(h, secret)).toBeNull();
});
test("cambiar id, slug o nombre invalida la firma", () => {});
test("sin firma, firma vacía o de otro largo → null (sin lanzar)", () => {});
test("stripTenantHeaders borra X-Tenant-Id en cualquier capitalización y x-tenant-lo-que-sea", () => {});
test("tenantHeaderSecret lanza si falta o mide 31", () => {});
// current.test.ts (mock de next/headers)
test("getTenant lanza TenantResolutionError sin headers firmados", async () => {});
test("getOngTenant lanza en el host de plataforma", async () => {});
test("resolveRequestTenant devuelve { id, slug, name } de la ONG del Host", async () => {});
test("x-forwarded-host no cambia nada", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/signed-header.test.ts src/lib/tenant/current.test.ts src/lib/tenant/resolve.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `signed-header.ts`, `current.ts` and rewrite `resolve.ts`**

`resolve.ts` deja de importar el cliente admin. Los llamadores actuales (`src/app/login/actions.ts`, `src/app/recuperar/actions.ts`, `src/app/invitacion/[token]/actions.ts`, `src/lib/identity/*`) no cambian de firma; sus tests mockean `@/lib/tenant/current`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tenant .env.example
git commit -m "feat(tenant): header firmado ligado al host y getTenant() que falla cerrado"
```

---

### Task 5: Proxy global por Host

**Files:**
- Modify: `src/proxy.ts` (matcher negativo), `src/lib/supabase/session.ts` (se va la caché de F2 `PROXY_TENANT_TTL_MS`/`resetProxyTenantCache`; recibe la ONG ya resuelta), `src/lib/supabase/session.test.ts`
- Test: `src/proxy.test.ts`

**Interfaces:**
- Consumes: `hostConfigFromEnv` (Task 1), `resolveHost`, `hostCache` (Task 3), `writeTenantHeaders`, `stripTenantHeaders`, `tenantHeaderSecret` (Task 4).
- Produces:
  - `proxy(request: NextRequest): Promise<NextResponse>` con este orden: (1) `stripTenantHeaders` siempre; (2) rutas de plataforma técnica `/api/cron/*` y `/api/webhooks/*` siguen sin resolver Host (resuelven su ONG por su cuenta, Tasks 16–17); (3) `resolveHost(request.headers.get("host"))`; `not_found` → `NextResponse.rewrite` a `/_not-found` con 404; `redirect` → 308 a `location + pathname + search`; (4) host de plataforma: solo `/plataforma` y `/plataforma/*` (y `/` → rewrite a `/plataforma`); el resto → 404. Host de ONG: `/plataforma/*` → 404; (5) firma headers con `NextResponse.next({ request: { headers } })`; (6) `updateSession(request, tenant)`; (7) cabeceras de caché (abajo).
  - `updateSession(request: NextRequest, ctx: { tenantId: string; platform: boolean }): Promise<NextResponse>` — misma lógica que F2 pero compara el tenant del JWT con `ctx.tenantId` (también en el host de plataforma, donde `ctx.tenantId = PLATFORM_TENANT_ID`); mismatch → `signOut({ scope: "local" })` + `/login` (o `/plataforma/login`). Sin sesión: solo `/admin/*` y `/plataforma/*` (salvo login/mfa/recuperar/invitacion) redirigen.
  - Cabeceras: rutas del panel y de cuenta (`/admin`, `/plataforma`, `/login`, `/recuperar`, `/invitacion`, `/acceso-denegado`) → `Cache-Control: private, no-store`; el resto de respuestas de ONG → `Vary: Host` (agregado, sin pisar el `Vary` de Next).
  - `config.matcher = ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)"]` (matcher negativo de `proxy.md`).
  - Si falta `TENANT_HEADER_SECRET` o la config de host: 503 genérico (falla cerrado), log fijo sin PII.

- [ ] **Step 1: Write the failing tests**

```ts
// proxy.test.ts (NextRequest real; resolveHost y session con dobles)
test("host desconocido → 404 aunque X-Forwarded-Host/Forwarded/X-Original-Host digan una ONG real", async () => {
  const res = await proxy(req("https://desconocido.com/", { "x-forwarded-host": "ong-a.miong.com.ar", forwarded: "host=ong-a.miong.com.ar", "x-original-host": "ong-a.miong.com.ar" }));
  expect(res.status).toBe(404);
});
test("x-tenant-* del cliente nunca llega al render: se reemplaza por la firma del proxy", async () => {
  const res = await proxy(req("https://ong-a.miong.com.ar/", { "x-tenant-id": TENANT_B, "x-tenant-sig": "falsa" }));
  expect(forwardedRequestHeader(res, "x-tenant-id")).toBe(TENANT_A);
});
test("dominio propio sin verificar → 404", async () => {});
test("slug viejo → 308 a https://ong-a-nueva.miong.com.ar/turnos?x=1", async () => {});
test("/plataforma en host de ONG → 404; /admin en host de plataforma → 404", async () => {});
test("/ en host de plataforma → rewrite a /plataforma", async () => {});
test("Cache-Control private, no-store en /admin y /login; Vary incluye Host en /", async () => {});
test("/api/cron/x y /api/webhooks/meta: no resuelve Host pero sí borra x-tenant-*", async () => {});
test("sin TENANT_HEADER_SECRET → 503 sin cuerpo con datos", async () => {});
test("Server Action (POST con header next-action) en /admin pasa por el proxy y queda firmada", async () => {});
// session.test.ts (adaptado)
test("JWT de A en host de B → signOut local y 307 a /login", async () => {});
test("JWT de A en host de plataforma → signOut local y 307 a /plataforma/login", async () => {});
test("ya no existe resetProxyTenantCache ni PROXY_TENANT_TTL_MS", () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/proxy.test.ts src/lib/supabase/session.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the proxy and update `session.ts`**

Leer antes `proxy.md` (matcher negativo, orden de ejecución, nota de Server Functions). Los `headers()` de `next.config.ts` corren antes del proxy: las cabeceras de caché se fijan en el proxy, no en `next.config.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/proxy.ts src/proxy.test.ts src/lib/supabase/session.ts src/lib/supabase/session.test.ts
git commit -m "feat(proxy): resolución global por Host, header firmado y cabeceras de caché"
```

---

### Task 6: Puerta de F2 — la ONG del JWT tiene que ser la del pedido, y cookies por host

**Files:**
- Modify: `src/lib/auth/roles.ts` (`requireUser`, `getSessionProfile`), `src/lib/platform/auth.ts` (`platformUser` exige además `getTenant().id === PLATFORM_TENANT_ID`), `src/lib/supabase/server.ts`, `src/lib/supabase/session.ts`, `src/lib/supabase/client.ts` (opciones de cookie)
- Test: `src/lib/auth/roles.test.ts`, `src/lib/platform/auth.test.ts`, `src/lib/supabase/cookies.test.ts`

**Interfaces:**
- Consumes: `getTenant()` (Task 4).
- Produces:
  - `requireUser()` — si `tenantId` del JWT ≠ `getTenant().id`: `supabase.auth.signOut({ scope: "local" })` y `redirect("/login")`. Si `getTenant()` lanza: `redirect("/acceso-denegado")` sin cerrar sesión.
  - `SESSION_COOKIE_OPTIONS = { sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" } as const` (sin `domain`) en `src/lib/supabase/server.ts`, usado por los tres clientes (`cookieOptions`).

- [ ] **Step 1: Write the failing tests**

```ts
// roles.test.ts
test("route handler/Server Action fuera del matcher: JWT de A con ONG del pedido B → signOut local y redirect /login", async () => {
  mockClaims({ sub: U, app_metadata: { tenant_id: TENANT_A } }); mockTenant(TENANT_B);
  await expect(getSessionProfile()).rejects.toThrow("NEXT_REDIRECT");
  expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  expect(profilesQuery).not.toHaveBeenCalled();
});
test("misma ONG: perfil normal y sin signOut", async () => {});
test("getTenant lanza → /acceso-denegado sin signOut", async () => {});
// platform/auth.test.ts
test("sesión _platform en host de ONG → /plataforma/login aunque tenga aal2 y fila en platform_admins", async () => {});
// cookies.test.ts
test("ningún cliente de Supabase fija domain en las cookies", () => {
  for (const f of ["src/lib/supabase/server.ts", "src/lib/supabase/session.ts", "src/lib/supabase/client.ts"])
    expect(readFileSync(f, "utf8")).not.toMatch(/domain\s*:/i);
});
test("setAll del proxy escribe Set-Cookie sin Domain= y con SameSite=Lax", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/auth/roles.test.ts src/lib/platform/auth.test.ts src/lib/supabase/cookies.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`signOut` desde un Server Component no puede escribir cookies (lo ignora `setAll`); igual se redirige y el proxy limpia en el próximo request. Documentarlo en el comentario de `requireUser`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/auth src/lib/platform/auth.ts src/lib/platform/auth.test.ts src/lib/supabase
git commit -m "fix(auth): puerta F3 — ONG del JWT igual a la del pedido en todo el servidor; cookies sin Domain"
```

---

### Task 7: `src/lib/platform/db.ts` y lista blanca verificada por AST

**Files:**
- Create: `src/lib/platform/db.ts`, `src/lib/platform/allowlist.ts`, `src/lib/platform/allowlist.test.ts`, `src/lib/platform/ast-scan.ts`
- Modify: `src/lib/supabase/admin.ts` (temporal: re-exporta `createAdminClient = createPlatformClient` y se borra en la Task 18), `src/lib/tenant/lookup.ts` (usa `createPlatformClient`)

**Interfaces:**
- Produces:
  - `createPlatformClient(): SupabaseClient<Database>` — único lugar que lee `SUPABASE_SERVICE_ROLE_KEY`.
  - `PLATFORM_DB_ALLOWLIST: readonly { file: string; reason: string }[]` — la lista final del inventario.
  - `PENDING_MIGRATION: readonly { file: string; task: number }[]` — los consumidores que todavía no migraron (filas 9–37 del inventario con su tarea). Cada tarea de migración saca sus filas; la Task 18 la deja vacía.
  - `scanServiceRoleUsage(roots: string[]): { file: string; kind: "import-platform-db" | "import-supabase-admin" | "service-key" | "jwt-secret" | "raw-createClient" }[]` — con la API de TypeScript: imports de `@/lib/platform/db` y `@/lib/supabase/admin`, el texto `SUPABASE_SERVICE_ROLE_KEY` o `SUPABASE_JWT_SECRET` en cualquier literal o `process.env.X`, e import de valor de `createClient` desde `@supabase/supabase-js`. Excluye `*.test.ts` y `supabase/tests/**`.

- [ ] **Step 1: Write the failing tests**

```ts
// allowlist.test.ts
const usage = scanServiceRoleUsage(["src", "scripts"]);
const allowed = new Set([...PLATFORM_DB_ALLOWLIST.map((a) => a.file), ...PENDING_MIGRATION.map((p) => p.file), "src/lib/supabase/admin.ts"]);
test("ningún archivo fuera de la lista blanca usa service_role", () => {
  expect(usage.filter((u) => !allowed.has(u.file))).toEqual([]);
});
test("la lista blanca coincide exactamente con el inventario (sin entradas muertas)", () => {
  const used = new Set(usage.map((u) => u.file));
  expect([...allowed].filter((f) => !used.has(f))).toEqual([]);
});
test("SUPABASE_SERVICE_ROLE_KEY solo aparece en platform/db.ts; SUPABASE_JWT_SECRET solo en tenant/db.ts y tenant/storage.ts", () => {});
test("el escáner detecta un import nuevo (fixture en memoria)", () => { /* ts.createSourceFile con import { createAdminClient } → aparece */ });
test("el escáner detecta createClient de supabase-js con la clave de servicio armada por concatenación", () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/platform/allowlist.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `db.ts`, `ast-scan.ts`, `allowlist.ts`; `admin.ts` re-exporta**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/platform src/lib/supabase/admin.ts src/lib/tenant/lookup.ts
git commit -m "feat(plataforma): cliente de plataforma único y lista blanca por AST"
```

---

### Task 8: `getTenantDb` con planes A y B tras la misma interfaz

**Files:**
- Create: `src/lib/tenant/db.ts`, `src/lib/tenant/testing/instrumented.ts`
- Modify: `src/lib/platform/allowlist.ts` (`src/lib/tenant/db.ts`), `.env.example`
- Test: `src/lib/tenant/db.test.ts`, `supabase/tests/isolation/tenant-db.db.test.ts`

**Interfaces:**
- Consumes: `createPlatformClient` (Task 7), `PLATFORM_TENANT_ID`.
- Produces:
  - `type TenantTable` = unión de nombres de tablas de `Database["public"]["Tables"]` que tienen `tenant_id` (se genera del tipo; excluye `tenants`, `tenant_domains`, `tenant_slug_redirects`, `tenant_users`, `platform_admins`, `password_resets`, `login_throttle`).
  - `interface TenantDb { readonly tenantId: string; readonly mode: "jwt" | "filter"; from<T extends TenantTable>(table: T): ReturnType<SupabaseClient<Database>["from"]> }` — **sin** `rpc`, `storage`, `auth` ni `schema` (no hay RPC en estos flujos; agregarlas exige tarea y tests propios).
  - `getTenantDb(tenantId: string): TenantDb`
  - `TENANT_TOKEN_TTL_SEC = 30`, `TENANT_TOKEN_RENEW_SEC = 10`
  - `signTenantServiceToken(tenantId: string, opts?: { now?: () => number; secret?: string }): string`
  - `tenantDbMode(env?): "jwt" | "filter"` — lanza si `TENANT_DB_MODE` falta o no es uno de los dos.
  - Ambas implementaciones agregan `tenant_id` a cada fila de `insert`/`upsert` (y lanzan si una fila trae otro `tenant_id`). El plan B además agrega `.eq("tenant_id", id)` a `select`, `update` y `delete`.
  - `instrumentedTenantDb(tenantId: string): { db: TenantDb; requests: { method: string; url: string; body: unknown }[] }` — plan B sobre un `fetch` que graba y responde `[]`.
  - `assertAllScoped(requests, tenantId): void` — falla si algún request a `/rest/v1/` no lleva `tenant_id=eq.<id>` en la URL (GET/PATCH/DELETE) o `tenant_id` en cada fila del cuerpo (POST).

- [ ] **Step 1: Write the failing tests**

```ts
// db.test.ts
test("falla cerrado: sin TENANT_DB_MODE, con valor inválido, o modo jwt sin SUPABASE_JWT_SECRET → lanza", () => {
  for (const env of [{}, { TENANT_DB_MODE: "x" }, { TENANT_DB_MODE: "jwt" }]) expect(() => withEnv(env, () => getTenantDb(TENANT_A))).toThrow();
});
test("nunca devuelve un cliente con la clave de servicio en modo jwt", () => {
  const fetchSpy = recordFetch(); withEnv(JWT_ENV, () => getTenantDb(TENANT_A).from("leads").select("id"));
  expect(fetchSpy.lastAuthorization()).not.toContain(SERVICE_KEY);
});
test("tenantId inválido, vacío o _platform → lanza", () => {});
test("token: role tenant_service, tenant_id, exp - iat = 30, firmado HS256", () => {});
test("reusa el token hasta que le quedan 10 s", () => {});
test("plan B: select/update/delete llevan tenant_id=eq.A; insert y upsert llevan tenant_id A", async () => {
  const { db, requests } = instrumentedTenantDb(TENANT_A);
  await db.from("leads").select("id").eq("id", X); await db.from("leads").update({ notes: "x" }).eq("id", X);
  await db.from("leads").delete().eq("id", X); await db.from("leads").insert({ full_name: "x" });
  assertAllScoped(requests, TENANT_A);
});
test("insert con tenant_id de B → lanza antes de enviar (en los dos modos)", () => {});
test("TenantDb no expone rpc, storage, auth ni schema", () => {
  const db = withEnv(JWT_ENV, () => getTenantDb(TENANT_A)) as unknown as Record<string, unknown>;
  for (const k of ["rpc", "storage", "auth", "schema"]) expect(db[k]).toBeUndefined();
});
// tenant-db.db.test.ts (PostgREST real, los dos modos)
test.each(["jwt", "filter"])("%s: A lee solo filas de A en cada tabla sembrada", async (mode) => {});
test.each(["jwt", "filter"])("%s: update/delete por id de B → 0 filas y B intacto (huella md5)", async (mode) => {});
test("jwt: token vencido hace 31 s → 401 (gracia de PostgREST ≤ 30 s)", async () => {});
test("jwt: ONG C (suspendida) → 0 filas", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/db.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `db.ts` and `testing/instrumented.ts`**

Plan A: `createClient(url, anonKey, { global: { headers: { Authorization: "Bearer <token>" }, fetch }, auth: { persistSession: false, autoRefreshToken: false } })`, firmando con `node:crypto` `createHmac("sha256", SUPABASE_JWT_SECRET)` como `supabase/tests/isolation/rest.ts` `signJwt`. Plan B: `Proxy` sobre el `PostgrestQueryBuilder` del cliente de plataforma; el cliente crudo queda en una variable de módulo no exportada.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test src/lib/tenant && pnpm db:reset && pnpm test:db supabase/tests/isolation/tenant-db.db.test.ts`
Expected: PASS en los dos modos.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tenant/db.ts src/lib/tenant/testing src/lib/tenant/db.test.ts supabase/tests/isolation/tenant-db.db.test.ts src/lib/platform/allowlist.ts .env.example
git commit -m "feat(tenant): getTenantDb con plan A (JWT tenant_service) y plan B (filtro), falla cerrado"
```

---

### Task 9: `getTenantStorage` y storage para `tenant_service` (0039)

**Files:**
- Create: `src/lib/tenant/storage.ts`, `supabase/migrations/0039_tenant_service_storage.sql` (solo si el Step 1 da viable)
- Modify: `src/lib/platform/allowlist.ts`, `docs/runbooks/tenancy-rollback.md`, `docs/runbooks/storage-prefijo-ong.md`
- Test: `src/lib/tenant/storage.test.ts`, `supabase/tests/isolation/storage.db.test.ts` (casos nuevos)

**Interfaces:**
- Consumes: `tenantPath`, `assertTenantPath` (`src/lib/tenant/constants.ts`), `tenantDbMode`, `signTenantServiceToken` (Task 8).
- Produces:
  - `type TenantBucket = "landing-media" | "doctor-photos" | "strain-images" | "finance-receipts" | "org-documents"`
  - `interface TenantStorage { upload(bucket: TenantBucket, relPath: string, body: Blob | ArrayBuffer, opts?: { contentType?: string; upsert?: boolean }): Promise<string /* ruta completa */>; remove(bucket: TenantBucket, fullPaths: string[]): Promise<void>; signedUrl(bucket: TenantBucket, fullPath: string, ttlSec: number): Promise<string>; publicUrl(bucket: TenantBucket, fullPath: string): string }`
  - `getTenantStorage(tenantId: string): TenantStorage` — `upload` arma la ruta con `tenantPath`; `remove`, `signedUrl` y `publicUrl` exigen `assertTenantPath`; `signedUrl` solo en buckets privados y `ttlSec ≤ 300`; `publicUrl` solo en buckets públicos.

- [ ] **Step 1: Spike corto (local): ¿Storage API aplica el rol `tenant_service` del JWT?**

Run: con `signTenantServiceToken(A)` subir a `org-documents/<A>/x.txt` vía `supabase.storage` después de otorgar en una transacción de prueba `grant select, insert, update, delete on storage.objects to tenant_service` + política por prefijo.
Expected: anotar en `docs/superpowers/spikes/F3-S1-storage.md` uno de dos resultados. **Viable** → modo `jwt` usa el token y se escribe 0039. **No viable** → ruling: `getTenantStorage` usa en los dos modos la puerta con clave de servicio + `assertTenantPath` (aislamiento de aplicación, compensado con los tests de abajo), sin 0039.

- [ ] **Step 2: Write the failing tests**

```ts
// storage.test.ts (cliente simulado)
test("remove/signedUrl/publicUrl con ruta de B, ../, %2e%2e o sin prefijo → lanza sin llamar a Storage", async () => {});
test("signedUrl en bucket público o con ttl 301 → lanza", async () => {});
test("upload devuelve <A>/<relPath> y nunca acepta relPath con prefijo de B", async () => {});
// storage.db.test.ts
test("getTenantStorage(A): no lista, no lee, no escribe ni borra en el prefijo de B", async () => {});
test("URL firmada de A vence (ttl 1 s → 400 después de 2 s)", async () => {});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/storage.test.ts`
Expected: FAIL.

- [ ] **Step 4: Implement `storage.ts` (y 0039 si el spike dio viable, con guardia `bucket_no_prefix_policy` en verde)**

- [ ] **Step 5: Run tests to verify they pass**

Run: `pnpm test src/lib/tenant && pnpm db:reset && pnpm test:db supabase/tests/isolation/storage.db.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/lib/tenant/storage.ts src/lib/tenant/storage.test.ts supabase docs
git commit -m "feat(tenant): getTenantStorage con prefijo de ONG obligatorio"
```

---

### Task 10: Arnés de IDOR de la app con inventario generado

**Files:**
- Create: `supabase/tests/isolation/app-inventory.ts`, `supabase/tests/isolation/idor-cases.ts`, `supabase/tests/isolation/app-idor.db.test.ts`, `supabase/tests/isolation/app-harness.ts`
- Test: los mismos

**Interfaces:**
- Consumes: `seedTenants`, `asUser` (`fixtures.ts`), `signTenant` (Task 4), `getTenantDb` (Task 8).
- Produces:
  - `listAppEntrypoints(): { id: string; file: string; exportName: string; kind: "action" | "route" }[]` — recorre `src/app/**`: todo archivo con `"use server"` (cada export async es una action) y todo `route.ts` (cada `GET|POST|PUT|PATCH|DELETE`). `id = "<file>#<export>"`.
  - `type IdorCase = { kind: "by-id"; run: (h: Harness, foreignId: string) => Promise<unknown>; foreignIds: (s: Seeded) => string[]; expectDenied: (r: unknown) => void } | { kind: "no-id"; run: (h: Harness) => Promise<unknown>; assertScopedToA: (h: Harness) => Promise<void> } | { kind: "public"; reason: string } | { kind: "platform"; reason: string }`
  - `IDOR_CASES: Record<string, IdorCase>` y `IDOR_PENDING: Record<string, number /* tarea */>`
  - `createHarness(s: Seeded, as: { tenant: TenantKey; role: RoleKey }): Promise<Harness>` — mockea `next/headers` (headers firmados de la ONG + cookies de la sesión real de GoTrue) y `next/cache`; `Harness.fingerprint(tenant)` = md5 de todas las tablas sembradas de esa ONG + `storage.objects` de su prefijo.

- [ ] **Step 1: Write the failing tests**

```ts
// app-idor.db.test.ts
test("todo entrypoint tiene caso o está pendiente con tarea", () => {
  const missing = listAppEntrypoints().filter((e) => !IDOR_CASES[e.id] && IDOR_PENDING[e.id] === undefined).map((e) => e.id);
  expect(missing).toEqual([]);
});
test("no hay casos ni pendientes de entrypoints que ya no existen", () => {});
for (const [id, c] of Object.entries(IDOR_CASES)) if (c.kind === "by-id")
  test(`${id}: sesión de A + ids de B y C → denegado y B/C intactos`, async () => {
    const before = await h.fingerprint("B");
    for (const fid of c.foreignIds(seeded)) c.expectDenied(await c.run(h, fid));
    expect(await h.fingerprint("B")).toBe(before);
  });
test("headers x-tenant-id/slug del cliente y tenant_id en el cuerpo apuntando a B → ignorados", async () => {});
```

Al crear el arnés: **todos** los entrypoints van a `IDOR_PENDING` con la tarea que los cubre (11–18, 22–24). Se migran los 5 casos de roles de F2 (`roles-idor.db.test.ts` queda como está; su inventario se referencia desde `IDOR_CASES` con `kind: "by-id"`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: FAIL (módulos inexistentes).

- [ ] **Step 3: Implement the four files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS (inventario completo con pendientes).

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/isolation/app-*.ts supabase/tests/isolation/idor-cases.ts
git commit -m "test(isolation): arnés IDOR de la app con inventario generado de actions y route handlers"
```

---

> **Patrón de las Tasks 11–18 (migración a `getTenantDb`).** En cada archivo: `createAdminClient()` → `getTenantDb((await getOngTenant()).id)` en código de request, o `getTenantDb(tenantId)` cuando el `tenantId` llega explícito (webhook, cron, bot). Se borra todo `.eq("tenant_id", …)` redundante **solo** si el test instrumentado lo cubre (en el plan B lo agrega el envoltorio). Las rutas de storage pasan a `getTenantStorage`. Se sacan las filas del archivo de `PENDING_MIGRATION` (Task 7) y de `IDOR_PENDING` (Task 10), y se agregan sus casos a `IDOR_CASES`. Los tests unitarios existentes cambian el mock de `@/lib/supabase/admin` por `@/lib/tenant/db` (`instrumentedTenantDb`). Cada tarea agrega una prueba instrumentada por action: `assertAllScoped(requests, TENANT_A)`.

### Task 11: Sitio público — lecturas

**Files:**
- Modify: `src/lib/catalogo/public.ts`, `src/lib/site-copy/public.ts`, `src/lib/landing/public-media.ts`, `src/lib/org/public-contact.ts`, `src/lib/time/zone.ts` (recibe `TenantDb`), `src/lib/platform/allowlist.ts`
- Test: `src/lib/catalogo/public.test.ts`, `src/lib/site-copy/public.test.ts`, `src/lib/landing/public-media.test.ts`, `src/lib/org/public-contact.test.ts`, `src/lib/time/zone.test.ts` (los que existan se adaptan; los que no, se crean)

**Interfaces:**
- Consumes: `getOngTenant` (Task 4), `getTenantDb`, `instrumentedTenantDb`, `assertAllScoped` (Task 8).
- Produces: firmas públicas sin cambios (`getPublishedStrains()`, `getSiteCopy()`, `getLandingMedia()`, `getPublicContact()`, …); `zone.ts` cambia el tipo del parámetro de cliente a `TenantDb`.

- [ ] **Step 1: Write the failing tests**

```ts
test.each([getPublishedStrains, getSiteCopy, getLandingMedia, getPublicContact])("%o consulta solo la ONG del Host", async (fn) => {
  const { db, requests } = instrumentedTenantDb(TENANT_A); mockGetTenantDb(db); mockOngTenant(TENANT_A);
  await fn(); expect(requests.length).toBeGreaterThan(0); assertAllScoped(requests, TENANT_A);
});
test("sin ONG resuelta (getOngTenant lanza) → lanza, no devuelve datos de ninguna ONG", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/catalogo src/lib/site-copy src/lib/landing src/lib/org src/lib/time`
Expected: FAIL.

- [ ] **Step 3: Migrate the five files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS; `allowlist.test.ts` verde con 4 filas menos en `PENDING_MIGRATION`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/catalogo src/lib/site-copy src/lib/landing src/lib/org src/lib/time src/lib/platform/allowlist.ts
git commit -m "refactor(publico): lecturas del sitio público por getTenantDb"
```

---

### Task 12: Sitio público — acciones (formularios, turnos, asociación)

**Files:**
- Modify: `src/app/(public)/actions.ts`, `src/app/(public)/asociarme/firmar/[token]/actions.ts`, `src/lib/turnos/public-booking.ts`, `src/lib/asociacion/submit.ts`, `src/lib/publico/rate-limit.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/app/(public)/actions.test.ts`, `src/app/(public)/asociarme/firmar/[token]/actions.test.ts`, `src/lib/turnos/public-booking.test.ts`, `src/lib/publico/rate-limit.test.ts`

**Interfaces:**
- Consumes: igual que la Task 11.
- Produces: `rateLimit()` cuenta `public_submissions` **por ONG** (antes era global); `public-booking.ts` y `submit.ts` reciben `TenantDb` en lugar del cliente admin.

- [ ] **Step 1: Write the failing tests**

```ts
test("cada action pública: todas las consultas e inserts llevan la ONG del Host", async () => { /* instrumented + assertAllScoped por action */ });
test("tenant_id/slug/x-tenant-id en el FormData → ignorados: el lead queda en A", async () => {});
test("rateLimit: 10 envíos en B no bloquean a A", async () => {});
test("firmar/[token]: token de un borrador de B usado en el host de A → no encontrado, sin escribir", async () => {});
// idor-cases.ts: casos para src/app/(public)/actions.ts#* y firmar/[token]/actions.ts#* (by-id con ids de borrador/turno de B)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test "src/app/(public)" src/lib/turnos src/lib/publico`
Expected: FAIL.

- [ ] **Step 3: Migrate the five files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(public)" src/lib/turnos src/lib/asociacion src/lib/publico src/lib/platform/allowlist.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(publico): acciones públicas por getTenantDb y límite de envíos por ONG"
```

---

### Task 13: Panel — Ajustes (textos, imágenes, documentos, contacto, roles)

**Files:**
- Modify: `src/app/admin/ajustes/actions.ts`, `src/app/admin/ajustes/textos/actions.ts`, `src/app/admin/ajustes/imagenes/actions.ts`, `src/app/admin/ajustes/documentos/actions.ts`, `src/app/admin/ajustes/roles/actions.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/app/admin/ajustes/**/actions.test.ts`, `src/app/admin/ajustes/roles/idor.test.ts`

**Interfaces:**
- Consumes: `getTenantDb`, `getTenantStorage` (Tasks 8–9); `identity/users.ts` (sin cambios de firma).
- Produces: `roles/actions.ts` deja de importar el cliente de plataforma: `profiles`/`doctors` por `getTenantDb(profile.tenantId)`; todo lo de Auth y `tenant_users` sigue por `identity/users.ts`.

- [ ] **Step 1: Write the failing tests**

```ts
test("upsert de business_settings lleva tenant_id A (y no B aunque venga en el form)", async () => {});
test("imagenes/documentos: subir usa <A>/…; borrar una ruta guardada de B → lanza, nada se borra", async () => {});
test("roles/idor.test.ts sigue verde con getTenantDb instrumentado (23 casos de F2)", async () => {});
// idor-cases.ts: src/app/admin/ajustes/**/actions.ts#* (by-id para documentos/imagenes con rutas de B)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/app/admin/ajustes`
Expected: FAIL.

- [ ] **Step 3: Migrate the five files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts supabase/tests/isolation/roles-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/ajustes src/lib/platform/allowlist.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(ajustes): Ajustes del panel por getTenantDb y getTenantStorage"
```

---

### Task 14: Panel — Catálogo y Médicos (con storage)

**Files:**
- Modify: `src/app/admin/catalogo/actions.ts`, `src/app/admin/medicos/actions.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/app/admin/catalogo/actions.test.ts`, `src/app/admin/medicos/actions.test.ts`

**Interfaces:**
- Consumes: `getTenantDb`, `getTenantStorage`.
- Produces: sin cambios de firma en las actions.

- [ ] **Step 1: Write the failing tests**

```ts
test("catálogo: update/delete de una genética de B por id → no_encontrado; foto de B intacta", async () => {});
test("médicos: licencia/foto/disponibilidad de un médico de B → no_encontrado y sin escrituras", async () => {});
test("cada action: assertAllScoped(requests, TENANT_A)", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/app/admin/catalogo src/app/admin/medicos`
Expected: FAIL.

- [ ] **Step 3: Migrate both files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/catalogo src/app/admin/medicos src/lib/platform/allowlist.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(panel): catálogo y médicos por getTenantDb"
```

---

### Task 15: Panel — Socios, Leads, Turnos, Insumos y ticket del Dispensario

**Files:**
- Modify: `src/app/admin/socios/actions.ts`, `src/app/admin/leads-lista/actions.ts`, `src/app/admin/turnos/actions.ts`, `src/app/admin/finanzas/insumos/actions.ts`, `src/app/admin/dispensario/[id]/ticket/route.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: los `actions.test.ts` de cada carpeta y `src/app/admin/dispensario/[id]/ticket/route.test.ts`

**Interfaces:**
- Consumes: `getTenantDb`, `getTenantStorage`, `getOngTenant`.
- Produces: el route handler del ticket verifica la sesión (`requirePermission`) y usa `getTenantDb(profile.tenantId)`; un id de dispensa de B → 404.

- [ ] **Step 1: Write the failing tests**

```ts
test("ticket/route.ts: GET con id de B → 404 y sin datos legales de ninguna ONG en el cuerpo", async () => {});
test("socios: borrar un socio de B → no_encontrado; conteos previos no leen B", async () => {});
test("leads-lista, turnos: borrar/cambiar por id de B → no_encontrado y B intacto", async () => {});
test("insumos: comprobante de B → lanza; la compra usa la ruta <A>/…", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/app/admin/socios src/app/admin/leads-lista src/app/admin/turnos src/app/admin/finanzas/insumos src/app/admin/dispensario`
Expected: FAIL.

- [ ] **Step 3: Migrate the five files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/socios src/app/admin/leads-lista src/app/admin/turnos src/app/admin/finanzas/insumos "src/app/admin/dispensario/[id]/ticket" src/lib/platform/allowlist.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(panel): socios, leads, turnos, insumos y ticket por getTenantDb"
```

---

### Task 16: Bandeja, bot y webhook de Meta

**Files:**
- Create: `src/lib/meta/tenant.ts`
- Modify: `src/app/admin/actions.ts`, `src/app/admin/conversation-actions.ts`, `src/lib/meta/inbox.ts`, `src/lib/meta/receive.ts`, `src/lib/bot/runner.ts`, `src/lib/bot/redaccion.ts`, `src/lib/tenant/constants.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/lib/meta/tenant.test.ts`, `src/lib/meta/inbox.test.ts`, `src/lib/meta/receive.test.ts`, `src/lib/bot/runner.test.ts`, `src/app/admin/actions.test.ts`, `src/app/admin/conversation-actions.test.ts`

**Interfaces:**
- Consumes: `getTenantDb`.
- Produces:
  - `LEGACY_INTEGRATION_TENANT_ID = DEFAULT_TENANT_ID` en `constants.ts` (dueña de las credenciales de Meta por variable de entorno, hasta la Fase 5).
  - `resolveInboundTenant(payload: unknown): string | null` — devuelve `LEGACY_INTEGRATION_TENANT_ID` solo si el `phone_number_id`/`page_id` del payload coincide con los de las variables de entorno actuales; si no, `null` → se descarta y se loguea (sin PII).
  - `recordInbound(tenantId: string, msg: InboundMessage)`, `recordOutbound(tenantId: string, params)`, `runBot(tenantId: string, …)`, `maybeRunBot(tenantId: string, …)` — el `tenantId` pasa a ser el primer parámetro.

- [ ] **Step 1: Write the failing tests**

```ts
test("resolveInboundTenant: phone_number_id desconocido → null y no se escribe nada", async () => {});
test("recordInbound(A, msg): upsert de conversación y mensaje con tenant_id A (mismo número en B no se toca)", async () => {});
test("runBot(A, …): horario, leads y consents solo de A", async () => {});
test("responder desde el panel (admin/actions.ts) a una conversación de B → no_encontrado y nada se manda a Meta", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/meta src/lib/bot src/app/admin/actions.test.ts src/app/admin/conversation-actions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Migrate the six files and update callers** (`src/app/api/webhooks/meta/route.ts` pasa el tenant; no se crea `[webhookKey]`: es de la Fase 5)

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/meta src/lib/bot src/app/admin/actions.ts src/app/admin/conversation-actions.ts src/app/api/webhooks src/lib/tenant/constants.ts src/lib/platform/allowlist.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(bandeja): bandeja, bot y webhook con tenant explícito y getTenantDb"
```

---

### Task 17: Crons

**Files:**
- Create: `src/lib/platform/tenants.ts`
- Modify: `src/app/api/cron/inactividad/route.ts`, `src/app/api/cron/limpiar-borradores/route.ts`, `src/app/api/cron/instagram-sync/route.ts`, `src/lib/meta/instagram-poll.ts`, `src/lib/platform/allowlist.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/lib/platform/tenants.test.ts`, los `route.test.ts` de cada cron, `src/lib/meta/instagram-poll.test.ts`

**Interfaces:**
- Consumes: `createPlatformClient`, `getTenantDb`, `LEGACY_INTEGRATION_TENANT_ID`.
- Produces: `listActiveTenantIds(): Promise<string[]>` (excluye `_platform` y las no `active`).

- [ ] **Step 1: Write the failing tests**

```ts
test("limpiar-borradores: una ONG que falla no frena a las otras (try/catch por ONG) y cada borrado lleva su tenant_id", async () => {});
test("limpiar-borradores: ONG suspendida no se procesa", async () => {});
test("inactividad e instagram-sync: operan solo sobre LEGACY_INTEGRATION_TENANT_ID; la respuesta no incluye credenciales", async () => {});
test("sin CRON_SECRET válido → 401 sin tocar la base", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/app/api/cron src/lib/platform/tenants.test.ts src/lib/meta/instagram-poll.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `tenants.ts` and migrate the crons**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/platform src/app/api/cron src/lib/meta/instagram-poll.ts supabase/tests/isolation/idor-cases.ts
git commit -m "refactor(cron): crons por ONG con getTenantDb; fan-out en limpiar-borradores"
```

---

### Task 18: Identidad y plataforma al cliente de plataforma; cerrar la lista blanca

**Files:**
- Modify: `src/lib/identity/login.ts`, `src/lib/identity/throttle.ts`, `src/lib/identity/reset.ts`, `src/lib/identity/users.ts`, `src/lib/platform/auth.ts`, `scripts/create-platform-admin.ts`, `src/lib/platform/allowlist.ts` (`PENDING_MIGRATION = []`), los 28 tests que mockean `@/lib/supabase/admin`
- Delete: `src/lib/supabase/admin.ts`
- Test: `src/lib/platform/allowlist.test.ts`, `src/lib/identity/*.test.ts`

**Interfaces:**
- Consumes: `createPlatformClient`, `getTenantDb`.
- Produces: `identity/*` usan `createPlatformClient()` solo para GoTrue Admin, `tenant_users`, `password_resets`, `login_throttle` y sus RPC de `service_role`; `profiles`, `doctors` y `tenants.name` (vía `tenantName`) pasan a `getTenantDb(tenantId)`.

- [ ] **Step 1: Write the failing tests**

```ts
test("PENDING_MIGRATION está vacía y src/lib/supabase/admin.ts no existe", () => {
  expect(PENDING_MIGRATION).toEqual([]); expect(existsSync("src/lib/supabase/admin.ts")).toBe(false);
});
test("ningún archivo importa @/lib/supabase/admin (tampoco tests)", () => {});
test("users.ts: lecturas de profiles/doctors van por getTenantDb(A) (assertAllScoped)", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/platform/allowlist.test.ts src/lib/identity`
Expected: FAIL.

- [ ] **Step 3: Migrate, update test mocks, delete `admin.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm exec tsc --noEmit && pnpm lint && pnpm db:reset && pnpm test:db`
Expected: PASS; `grep -rn "supabase/admin" src scripts` vacío.

- [ ] **Step 5: Commit**

```bash
git add -A src scripts
git commit -m "refactor(plataforma): identidad por cliente de plataforma; lista blanca cerrada y admin.ts borrado"
```

---

### Task 19: Recortar `tenant_service_all` y retirar el fallback (0040, 0041)

**Files:**
- Create: `supabase/tests/isolation/tenant-service-grants.json`, `scripts/gen-tenant-service-trim.ts`, `supabase/migrations/0040_tenant_service_trim.sql` (generada), `supabase/migrations/0041_retire_fallback.sql`, `src/lib/tenant/usage-scan.ts`
- Modify: `supabase/tests/isolation/full-matrix.db.test.ts`, `supabase/tests/isolation/guard.ts`, `docs/runbooks/tenancy-rollback.md`, `scripts/verify-tenant-migration.sql`
- Test: `src/lib/tenant/usage-scan.test.ts`, `supabase/tests/isolation/tenant-service-trim.db.test.ts`

**Interfaces:**
- Consumes: el código ya migrado (Tasks 11–18).
- Produces:
  - `scanTenantDbUsage(roots: string[]): Record<TenantTable, ("select" | "insert" | "update" | "delete")[]>` — AST: `getTenantDb(...).from("<t>")` seguido de `.select/.insert/.upsert/.update/.delete` (`upsert` = insert + update).
  - `tenant-service-grants.json`: `{ "<tabla>": ["select", …] }` — lo que usa el código, revisado a mano.
  - 0040: por tabla, borra `tenant_service_all` y crea `tenant_service_<cmd>` solo para los comandos del JSON, con `using/with check (tenant_id = (select public.current_tenant_id()))`; `revoke` de los comandos que sobran; tablas sin uso → sin privilegios.
  - 0041: borra el trigger `tenant_default_fallback`, la función `sole_active_tenant()` y la política `public_read_published_strains`.

- [ ] **Step 1: Write the failing tests**

```ts
// usage-scan.test.ts
test("lo que usa el código ⊆ tenant-service-grants.json (si alguien agrega un update nuevo, falla)", () => {
  const used = scanTenantDbUsage(["src"]); const granted = JSON.parse(readFileSync(GRANTS, "utf8"));
  for (const [t, cmds] of Object.entries(used)) for (const c of cmds) expect(granted[t] ?? []).toContain(c);
});
test("0040 está generada a partir del JSON (regenerar da el mismo archivo)", () => {});
// tenant-service-trim.db.test.ts
test("para cada tabla × comando: tenant_service de A puede si y solo si está en el JSON", async () => {});
test("no queda ninguna política tenant_service_all", async () => {});
test("insert como service_role sin tenant_id → error (sin fallback)", async () => {});
test("sole_active_tenant y public_read_published_strains ya no existen", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/usage-scan.test.ts && pnpm test:db supabase/tests/isolation/tenant-service-trim.db.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the scanner, the JSON, the generator, 0040 and 0041; update `full-matrix` expectations for `tenant_service`**

- [ ] **Step 4: Run tests to verify they pass, and rehearse the reversal**

Run: `pnpm db:reset && pnpm test:db && pnpm test && scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`
Expected: PASS; ensayo de 0041 a 0026 en `PASS (0 FAIL)`.

- [ ] **Step 5: Commit**

```bash
git add supabase scripts src/lib/tenant/usage-scan.ts src/lib/tenant/usage-scan.test.ts docs/runbooks/tenancy-rollback.md
git commit -m "feat(db): 0040 recorta tenant_service a lo que usa el código; 0041 retira el fallback"
```

---

### Task 20: Auditoría de cachés

**Files:**
- Create: `src/lib/tenant/cache-audit.ts`, `src/lib/tenant/cache-audit.test.ts`
- Modify: `src/app/(public)/catalogo/page.tsx` (se va `export const revalidate = 300`), `src/app/(public)/guias/[slug]/page.tsx` (se va `generateStaticParams`), `docs/runbooks/` (nota en el runbook de despliegue F3)

**Interfaces:**
- Produces:
  - `tenantCacheKey(tenantId: string, ...parts: string[]): string[]` — única forma admitida de armar `keyParts`/`cacheTag` por ONG.
  - `auditCaches(roots: string[]): { file: string; line: number; rule: string }[]` — reglas: (1) `unstable_cache` cuyo segundo argumento no es una llamada a `tenantCacheKey`; (2) directiva `"use cache"` o `cacheTag`/`cacheLife` sin `tenantCacheKey` en el mismo cuerpo; (3) `fetch(…, { cache: "force-cache" })` o `next: { revalidate }`; (4) `export const revalidate` distinto de `0`; (5) `generateStaticParams` en archivos que importan datos de ONG (`getTenant*`, `getTenantDb`, `src/lib/{catalogo,site-copy,landing,org}/*`); (6) `Map`/`let` de módulo usado como caché en `src/lib/**` que no sea `hostCache` ni la caché de token de `tenant/db.ts` (lista explícita `MODULE_CACHE_ALLOWLIST`).

- [ ] **Step 1: Write the failing tests**

```ts
test("el repo no tiene ningún hallazgo", () => { expect(auditCaches(["src"])).toEqual([]); });
test.each([
  ["unstable_cache(fn, ['x'])", "unstable_cache_sin_tenant"],
  ["'use cache'; return db()", "use_cache_sin_tenant"],
  ["fetch(u, { cache: 'force-cache' })", "fetch_cache"],
  ["export const revalidate = 300", "isr"],
  ["import { getLandingMedia } from '@/lib/landing/public-media'; export function generateStaticParams() {}", "static_params_con_datos_de_ong"],
  ["const memo = new Map(); export function f() { memo.get(1) }", "cache_de_modulo"],
])("detecta %s", (src, rule) => { expect(auditSource(src).map((f) => f.rule)).toContain(rule); });
test("unstable_cache(fn, tenantCacheKey(id, 'x')) no es hallazgo", () => {});
test("React cache() (por request) no es hallazgo", () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/tenant/cache-audit.test.ts`
Expected: FAIL (hoy da `isr` en `catalogo/page.tsx` y `static_params_con_datos_de_ong` en `guias/[slug]/page.tsx`).

- [ ] **Step 3: Implement the audit and fix both pages**

- [ ] **Step 4: Run tests and a production build**

Run: `pnpm test && pnpm build`
Expected: PASS; en la salida de `next build` ninguna ruta de `(public)` figura como estática (`○`) ni ISR.

- [ ] **Step 5: Commit**

```bash
git add src/lib/tenant/cache-audit.ts src/lib/tenant/cache-audit.test.ts "src/app/(public)/catalogo/page.tsx" "src/app/(public)/guias/[slug]/page.tsx" docs/runbooks
git commit -m "fix(cache): sin ISR ni prerender con datos de ONG; auditoría de cachés por AST"
```

---

### Task 21: Dominios — `DomainProvider`, Vercel, verificación por token y servicio

**Files:**
- Create: `src/lib/domains/provider.ts`, `src/lib/domains/vercel.ts`, `src/lib/domains/fake.ts`, `src/lib/domains/dns.ts`, `src/lib/domains/service.ts`, `src/lib/domains/hostname.ts`
- Modify: `src/lib/platform/allowlist.ts` (`src/lib/domains/service.ts`), `.env.example`
- Test: `src/lib/domains/vercel.test.ts`, `src/lib/domains/hostname.test.ts`, `src/lib/domains/service.test.ts`, `supabase/tests/isolation/domains.db.test.ts`

**Interfaces:**
- Consumes: `createPlatformClient`, `hostCache.invalidateTenant` (Task 3), `set_primary_domain` y columnas de 0038 (Task 2), `newToken`/hash SHA-256 (`src/lib/identity/tokens.ts`).
- Produces:
  - `type DnsRecord = { type: "A" | "CNAME" | "TXT"; name: string; value: string }`
  - `interface DomainProvider { add(hostname: string): Promise<{ records: DnsRecord[] }>; verify(hostname: string): Promise<{ verified: boolean; records: DnsRecord[] }>; config(hostname: string): Promise<{ misconfigured: boolean; records: DnsRecord[] }>; remove(hostname: string): Promise<void> }`
  - `createVercelDomainProvider(opts: { token: string; projectId: string; teamId?: string; fetch?: typeof fetch }): DomainProvider` — REST: `POST /v10/projects/{id}/domains`, `POST /v9/projects/{id}/domains/{d}/verify`, `GET /v6/domains/{d}/config`, `DELETE /v9/projects/{id}/domains/{d}` con `?teamId=`. Sin SDK nuevo (ruling: `fetch` evita una dependencia).
  - `class FakeDomainProvider implements DomainProvider` (estado en memoria, controlable por el test).
  - `interface DnsVerifier { txt(name: string): Promise<string[]> }`, `nodeDnsVerifier` (`node:dns/promises` `resolveTxt`), `FakeDnsVerifier`.
  - `normalizeCustomHostname(raw: string, cfg: HostConfig): string | null` — rechaza IP, `localhost`, comodines, `*.vercel.app`, el dominio raíz y cualquier subdominio de `MIONG_ROOT_DOMAIN`, y el `PLATFORM_HOST`.
  - `VERIFY_TXT_NAME = (h: string) => "_miong-verify." + h`, valor `miong-verify=<token>`.
  - `addCustomDomain(tenantId: string, raw: string, deps: DomainDeps): Promise<{ ok: true; domainId: string; records: DnsRecord[] } | { ok: false; error: "invalido" | "ya_existe" | "proveedor" }>`
  - `checkDomain(tenantId: string, domainId: string, deps): Promise<{ status: "pending" | "verified" | "misconfigured" | "error" } | { error: "no_encontrado" }>` — `verified_at` se fija **solo** si el TXT propio coincide **y** `provider.verify` da `verified` **y** `provider.config` no da `misconfigured`.
  - `setPrimaryDomain(tenantId, domainId, deps)`, `removeDomain(tenantId, domainId, deps)` — todas filtran por `tenantId` y llaman a `hostCache.invalidateTenant(tenantId)`.
  - `type DomainDeps = { provider: DomainProvider; dns: DnsVerifier; db?: SupabaseClient<Database>; now?: () => Date }`; `defaultDomainDeps()` arma Vercel + `nodeDnsVerifier` desde env y lanza si falta `VERCEL_TOKEN`/`VERCEL_PROJECT_ID`.

- [ ] **Step 1: Write the failing tests**

```ts
// vercel.test.ts (fetch simulado; nunca red)
test("add: POST /v10/projects/P/domains?teamId=T con Bearer y body { name }", async () => {});
test("respuesta 409 de Vercel → error proveedor sin filtrar el token en el mensaje", async () => {});
// service.test.ts / domains.db.test.ts
test("dominio que Vercel da por verificado pero sin el TXT propio → sigue pending", async () => {});
test("TXT ok + verify ok + config misconfigured → misconfigured, no resuelve en resolveHost", async () => {});
test("todo ok → verified; resolveHost lo resuelve después de invalidar la caché", async () => {});
test("hostname ya cargado por otra ONG → ya_existe, sin llamar al proveedor", async () => {});
test("checkDomain/setPrimary/remove con un domainId de B → no_encontrado y B intacto", async () => {});
test("normalizeCustomHostname rechaza ong-b.miong.com.ar, miong.com.ar, x.vercel.app, 1.2.3.4, *.ong.org", () => {});
test("el token de verificación se guarda solo como hash", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/domains`
Expected: FAIL.

- [ ] **Step 3: Implement the six files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test src/lib/domains && pnpm db:reset && pnpm test:db supabase/tests/isolation/domains.db.test.ts`
Expected: PASS; ningún test hace red (`vi.stubGlobal("fetch", …)` que falla ante URLs no simuladas).

- [ ] **Step 5: Commit**

```bash
git add src/lib/domains src/lib/platform/allowlist.ts supabase/tests/isolation/domains.db.test.ts .env.example
git commit -m "feat(dominios): DomainProvider con Vercel y fake, verificación por TXT propio"
```

---

### Task 22: Dominios — pantalla y acciones del Presidente

**Files:**
- Create: `src/app/admin/ajustes/dominios/page.tsx`, `src/app/admin/ajustes/dominios/actions.ts`, `src/app/admin/ajustes/dominios/domains-table.tsx`
- Modify: `src/lib/auth/permissions.ts` (permiso `dominios`, solo `presidente`), `src/lib/auth/permissions.test.ts`, `src/components/admin/nav-config.ts`, `supabase/tests/isolation/idor-cases.ts`
- Test: `src/app/admin/ajustes/dominios/actions.test.ts`

**Interfaces:**
- Consumes: `addCustomDomain`, `checkDomain`, `setPrimaryDomain`, `removeDomain`, `defaultDomainDeps` (Task 21); `requirePermission("dominios")`.
- Produces: actions `addDomainAction(formData)`, `checkDomainAction(domainId)`, `setPrimaryDomainAction(domainId)`, `removeDomainAction(domainId)`; el `tenantId` sale **solo** de `requirePermission` (nunca del form). La página lista dominios de la ONG con estado y registros DNS a cargar; muestra el subdominio `slug.<root>` como fijo.

- [ ] **Step 1: Write the failing tests**

```ts
test("Administración, Tesorería, Médico y Paciente → /acceso-denegado", async () => {});
test("tenant_id en el form → ignorado; el dominio queda en la ONG de la sesión", async () => {});
test("cada action con domainId de B → no_encontrado (deps con FakeDomainProvider)", async () => {});
test("copy es-AR: 'Cargá estos registros en tu proveedor de DNS'", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/app/admin/ajustes/dominios src/lib/auth/permissions.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement page, table and actions**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/admin/ajustes/dominios src/lib/auth/permissions.ts src/lib/auth/permissions.test.ts src/components/admin/nav-config.ts supabase/tests/isolation/idor-cases.ts
git commit -m "feat(dominios): alta y verificación de dominios propios desde Ajustes"
```

---

### Task 23: Superadmin por su host — invitación y recuperación que conservan el TOTP

**Files:**
- Create: `src/app/plataforma/invitacion/[token]/{page.tsx,actions.ts}`, `src/app/plataforma/recuperar/{page.tsx,actions.ts}`
- Modify: `src/lib/identity/reset.ts` (`siteBaseUrl` por ONG/plataforma; `consumeToken` compara la ONG del token con `getTenant().id`), `src/lib/platform/create-admin.ts` (enlace a `https://<PLATFORM_HOST>/plataforma/invitacion/<token>`), `next.config.ts` (`noLeak` también en las rutas nuevas), `supabase/tests/isolation/idor-cases.ts`
- Test: `src/lib/identity/reset.test.ts`, `src/lib/platform/create-admin.test.ts`, `supabase/tests/isolation/identity.db.test.ts` (caso nuevo)

**Interfaces:**
- Consumes: `getTenant()` (Task 4), proxy (Task 5: `/plataforma/*` solo en el host de plataforma).
- Produces:
  - `linkBaseFor(tenant: ResolvedTenant): string` — `https://<tenant.host>`; en desarrollo admite `http`.
  - `consumeToken(token, newPassword)` — si la ONG del token ≠ `getTenant().id` → `{ ok: false, error: "invalido" }` sin gastar el token (cierra el diferido F2 "consumo desde el host de otra ONG").
  - `/plataforma/recuperar` llama a `requestReset(PLATFORM_TENANT_ID, …)`; `/recuperar` en un host de ONG nunca manda mail a un superadmin (mismo mensaje genérico).

- [ ] **Step 1: Write the failing tests**

```ts
test("invitación del superadmin apunta a https://<PLATFORM_HOST>/plataforma/invitacion/<token>", async () => {});
test("enlace de recuperación de A consumido en el host de B → invalido y el token sigue vivo", async () => {});
test("identity.db: recuperar la contraseña del superadmin conserva sus factores TOTP (mismo id y cantidad)", async () => {});
test("/recuperar en host de ONG con el email del superadmin → mensaje genérico, sin token ni mail", async () => {});
test("respuestas de /plataforma/invitacion y /plataforma/recuperar: Referrer-Policy no-referrer, Cache-Control no-store, X-Robots-Tag noindex", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test src/lib/identity/reset.test.ts src/lib/platform/create-admin.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement the routes and the changes in `reset.ts` / `create-admin.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm test && pnpm db:reset && pnpm test:db supabase/tests/isolation/identity.db.test.ts supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/plataforma src/lib/identity/reset.ts src/lib/platform/create-admin.ts next.config.ts src/lib supabase/tests/isolation
git commit -m "feat(plataforma): invitación y recuperación del superadmin por su host, sin borrar el TOTP"
```

---

### Task 24: IDOR — cerrar el inventario (actions y route handlers restantes)

**Files:**
- Modify: `supabase/tests/isolation/idor-cases.ts` (`IDOR_PENDING = {}`)
- Test: `supabase/tests/isolation/app-idor.db.test.ts`

Entrypoints que todavía no tienen caso al llegar acá (los que usan el cliente con sesión y la RLS): `src/app/admin/dispensario/actions.ts`, `src/app/admin/expedientes/actions.ts`, `src/app/admin/finanzas/actions.ts`, `src/app/admin/inbox-data.ts`, `src/app/admin/leads/assign-actions.ts`, `src/app/admin/socios/convert-actions.ts`, `src/app/login/actions.ts`, `src/app/recuperar/actions.ts`, `src/app/invitacion/[token]/actions.ts`, `src/app/plataforma/login/actions.ts`, `src/app/plataforma/mfa/actions.ts`, `src/app/api/admin/badges/route.ts`, `src/app/admin/leads/[id]/declaracion/route.ts`, `src/app/api/webhooks/meta/route.ts`, `src/app/api/cron/*/route.ts`.

**Interfaces:**
- Consumes: arnés (Task 10).
- Produces: `IDOR_PENDING` vacío; el test de inventario ya no admite pendientes.

- [ ] **Step 1: Write the failing test**

```ts
test("IDOR_PENDING está vacío", () => { expect(IDOR_PENDING).toEqual({}); });
test("fuzz: cada caso by-id con 20 uuid aleatorios → denegado y sin efectos", async () => {});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: FAIL (quedan pendientes).

- [ ] **Step 3: Add the cases** (`kind: "public"`/`"platform"` solo con `reason`; login/recuperar/invitación: `no-id` con chequeo de que la sesión o el token quedan en la ONG del Host; webhook: payload con `phone_number_id` ajeno → descartado; crons: 401 sin secreto)

- [ ] **Step 4: Run to verify it passes, and prove the tests bite**

Run: `pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`
Expected: PASS. Prueba de mordida (sin commitear): poner `TENANT_DB_MODE=filter` y quitar el `.eq("tenant_id")` del envoltorio del plan B → fallan casos by-id; anotar cuántos en el informe.

- [ ] **Step 5: Commit**

```bash
git add supabase/tests/isolation/idor-cases.ts supabase/tests/isolation/app-idor.db.test.ts
git commit -m "test(isolation): inventario IDOR completo de actions y route handlers"
```

---

### Task 25: E2E — ruteo, sesión entre ONG y caché A/B contra `next start`

**Files:**
- Create: `vitest.e2e.config.ts`, `scripts/e2e/start.sh`, `tests/e2e/routing.e2e.ts`, `tests/e2e/session.e2e.ts`, `tests/e2e/cache-ab.e2e.ts`
- Modify: `package.json` (`"test:e2e": "scripts/e2e/start.sh && vitest run -c vitest.e2e.config.ts"`)

**Interfaces:**
- Consumes: todo lo anterior; `seedTenants()` con A y B con nombres y textos distintos en `business_settings`.
- Produces: `scripts/e2e/start.sh` — `pnpm build` y `next start -p 3100` con `MIONG_ROOT_DOMAIN=localhost`, `PLATFORM_HOST=plataforma.localhost`, `TENANT_HEADER_SECRET` de prueba, `TENANT_DB_MODE` (corre dos veces: `jwt` y `filter`) y la URL de Supabase **local** (se niega a correr si `NEXT_PUBLIC_SUPABASE_URL` no es local). Los pedidos usan `fetch("http://127.0.0.1:3100/…", { headers: { host: "<slug>.localhost" } })`.

- [ ] **Step 1: Write the failing tests**

```ts
// routing.e2e.ts
test("Host desconocido → 404; con X-Forwarded-Host de A → 404 igual", async () => {});
test("ong-a.localhost/ → 200 con el nombre de A; plataforma.localhost/admin → 404; ong-a.localhost/plataforma → 404", async () => {});
test("slug viejo → 308 al nuevo", async () => {});
// session.e2e.ts (sesión real de GoTrue)
test("cookie de sesión de A presentada en ong-b.localhost/admin → 307 /login y Set-Cookie que borra la sesión", async () => {});
test("ningún Set-Cookie de login/refresh lleva Domain=", async () => {});
test("Server Action del panel de B llamada con la cookie de A → redirect, sin efectos en A ni B", async () => {});
// cache-ab.e2e.ts
test("A/B/A/B x 10 en /, /catalogo, /guias/<slug>, /turnos: cada respuesta tiene solo el nombre y los textos de su ONG", async () => {});
test("respuestas públicas con Vary que incluye Host; /admin y /login con Cache-Control private, no-store", async () => {});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test:e2e`
Expected: FAIL (no existe la config).

- [ ] **Step 3: Implement config, start script and the three files**

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm db:reset && pnpm test:e2e`
Expected: PASS en los dos modos (`jwt` y `filter`).

- [ ] **Step 5: Commit**

```bash
git add vitest.e2e.config.ts scripts/e2e tests/e2e package.json
git commit -m "test(e2e): ruteo por Host, sesión de A en B y caché A/B contra next start"
```

---

### Task 26: Salida de la Fase 3 — runbooks, informe y checkpoint

**Files:**
- Create: `docs/runbooks/dominios.md`, `docs/superpowers/spikes/FASE-3-INFORME.md`
- Modify: `docs/runbooks/despliegue-fase-1.md` (sección "Fase 3"), `docs/runbooks/tenancy-rollback.md` (0041 → 0038 ensayado), `docs/runbooks/auth-config-hospedado.md`, `docs/superpowers/CHECKPOINT-miong.md`, `scripts/verify-tenant-migration.sql`

**Interfaces:**
- Consumes: resultados de las Tasks 1–25.
- Produces: documentación; ningún cambio de código.

- [ ] **Step 1: Run the full suite after a clean reset**

Run: `pnpm db:reset && pnpm test:db && pnpm test && pnpm exec tsc --noEmit && pnpm lint && pnpm test:e2e`
Expected: todo verde; `gaps.baseline.json` = `[]`. Anotar cifras.

- [ ] **Step 2: Write `dominios.md`**

Contenido: variables `VERCEL_TOKEN` (crear con la sesión de Vercel del usuario, alcance al proyecto), `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`; DNS comodín `*.miong.com.ar` con nameservers de Vercel (acción del usuario, S4); alta de un dominio propio paso a paso (TXT `_miong-verify`, registro de Vercel, chequeo); alta del dominio de TGG cuando el usuario cambie su DNS (Q-A); qué hacer si un dominio queda `misconfigured`.

- [ ] **Step 3: Update `despliegue-fase-1.md` (sección "Fase 3")**

Orden: variables nuevas en Vercel (`MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET`, `TENANT_DB_MODE`, `SUPABASE_JWT_SECRET`, Vercel); **antes** confirmar en staging que PostgREST hospedado acepta HS256 con rol `tenant_service` (si no: `TENANT_DB_MODE=filter`, decisión registrada); 0038–0041 en la misma ventana que el código; sin `DEV_TENANT_SLUG` en producción; chequeo `select count(*) from tenants where id not in ('…0001','…00ff')` = 0 hasta cerrar F3; no usar el Instant Rollback con 0041 aplicada (sin fallback, el código viejo falla en los inserts).

- [ ] **Step 4: Write `FASE-3-INFORME.md`**

Mismo formato que `FASE-2-INFORME.md`: migraciones, módulos, tabla de criterios de salida (§13 F3) con evidencia, cifras, rulings, diferidos con destino, bloqueos de release (incluido: "TGG por su dominio y por `the-green-god.miong.com.ar` en staging" queda **pendiente de DNS** si el usuario no lo configuró; la evidencia local es `the-green-god.localhost`), pasos manuales. Cuando todo lo anterior esté verde, el informe declara levantado el bloqueo 7/6 **para local**; en el hospedado sigue hasta el despliegue.

- [ ] **Step 5: Update `CHECKPOINT-miong.md`**

- [ ] **Step 6: Commit**

```bash
git add docs scripts/verify-tenant-migration.sql
git commit -m "docs(miong): informe de salida de la Fase 3, runbooks de dominios y despliegue"
```

---

## Auto-revisión

**1. Cobertura de la spec.**
- §8.1/§8.2 (Host, dominio verificado, subdominio, host desconocido → 404, borrar `x-tenant-*`, header firmado, caché con TTL e invalidación): Tasks 1, 3, 4, 5, 21.
- §8.4 (slug válido, reservados, redirección permanente, 12 meses): Tasks 1, 2, 3, 5.
- §8.5 (con P7: solo la coherencia de tenant; cookies por host): Tasks 5, 6, 25.
- §8.6 (alta por API de Vercel, verificación antes de activar, `hostname` único, sin IP ni localhost en producción): Tasks 21, 22.
- §6.3 (lista blanca, `getTenantDb` planes A y B, ≤ 60 s, cliente crudo prohibido, test de que la lista coincide con el inventario, `tenant_id` nunca del usuario): Tasks 7, 8, 11–18; recorte de `tenant_service_all`: Task 19.
- §6.4 (storage por prefijo, URL firmadas cortas, sin listado): Task 9 y las tareas con storage (13, 14, 15).
- §6.5 (cachés con `tenant_id`, test que falla, `Vary: Host`, `private, no-store`): Tasks 5, 20, 25.
- §7.2.4 y puerta 9 de F2: Task 6. §7.4 / §21 P3 (host privado, `noindex`): Tasks 5, 23.
- §12.5 (IDOR con inventario generado, fuzz, headers falsos, lista blanca, instrumentación del plan B): Tasks 8, 10, 24. §12.6: Tasks 4, 5, 25. §12.7 storage y cachés: Tasks 9, 20, 25; webhooks y crons en lo que toca a F3: Tasks 16, 17, 24 (el webhook por ONG es de F5).
- §13 F3 salida "TGG por su dominio y por subdominio en staging": depende de DNS (fuera de alcance) → evidencia local con `*.localhost` y queda como bloqueo en el informe (Task 26).
- Arrastres de F1/F2: retirar el fallback y `public_read_published_strains` (Task 19), layout que lee el email (queda en `identity/users.ts`, lista blanca, Task 18), consumo de enlace desde otra ONG (Task 23), superadmin por host (Task 23).

**2. Pasos.** Cada paso de código tiene archivo y firma; los de test, nombres y aserciones; los de verificación, comando y salida esperada. Las Tasks 11–18 comparten un patrón escrito una sola vez arriba de la Task 11.

**3. Tipos.** `ResolvedTenant` (Task 3) lo usan las Tasks 4, 5, 23. `getTenant`/`getOngTenant` (Task 4) en 6, 11–18, 23. `TenantDb`, `getTenantDb`, `instrumentedTenantDb`, `assertAllScoped` (Task 8) en 11–19. `TenantStorage`/`getTenantStorage` (Task 9) en 13–15. `PENDING_MIGRATION`/`PLATFORM_DB_ALLOWLIST` (Task 7) en 8–18. `IDOR_CASES`/`IDOR_PENDING` (Task 10) en 12–17, 22–24. `hostCache.invalidateTenant` (Task 3) en 21. `LEGACY_INTEGRATION_TENANT_ID` (Task 16) en 17.

**4. Review Focus.** Las cinco líneas tienen sus tests asignados: IDOR (10, 12–18, 22–24), spoofing (4, 5, 25), cache poisoning (20, 25), degradación de `getTenantDb` (7, 8), cookies entre subdominios (6, 25).

**5. Proporción.** Los bloques de código son solo tests y firmas; los cuerpos los escribe quien implementa.
