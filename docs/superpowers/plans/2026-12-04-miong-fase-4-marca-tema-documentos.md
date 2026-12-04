# MiONG Fase 4 — Marca, tema y documentos por ONG: plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`) para el seguimiento.

**Objetivo:** que cada ONG se vea y se nombre con su propia marca (nombre, logos, colores, favicon, imagen social, textos, PDF y correos), que no quede ningún literal "The Green God" en `src/`, y cerrar el diferido grande de la F3: los módulos que todavía usan cliente de sesión pasan a `getTenantDb` (migración 0043).

**Arquitectura:** una tabla `tenant_branding` (1:1 con `tenants`) que se lee por pedido con `getTenantDb` y React `cache()` (nunca caché entre pedidos). Los colores se validan (formato hex y contraste WCAG) al guardar y se vuelcan como variables CSS `--color-pub-*` en un `<style>` del layout de cada superficie de ONG. Los logos van al bucket público `landing-media` bajo `<tenant_id>/brand/…` mediante `getTenantStorage`. Los textos (bot, chat, guías, legales, site-copy) usan `{{ong.*}}` y se completan con los datos de la ONG. El host de plataforma usa la marca MiONG fija.

**Stack:** Next 16 (App Router; leer `node_modules/next/dist/docs/` antes de tocar metadata, layouts o `dynamic`), Supabase (Postgres + Storage, local por CLI), pdf-lib, Resend, vitest (`pnpm test`, `pnpm test:db`), E2E propio (`pnpm e2e:f3`).

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§5.1 `tenant_branding`, §6.3–6.5, §9, §12.7, §13 Fase 4). Contexto de la F3: `docs/superpowers/spikes/FASE-3-INFORME.md`, `docs/superpowers/CHECKPOINT-miong.md`.

## Global Constraints

- Rama `feat/miong-fase-0` (un solo PR al final, sin push sin OK del usuario). Base: `11a4742`.
- Next 16: leer la guía de `node_modules/next/dist/docs/` correspondiente antes de usar `generateMetadata`, `dynamic`, `icons`/`openGraph` (AGENTS.md).
- Texto visible nuevo en español rioplatense (es-AR, voseo), con el nombre de la ONG parametrizado (spec §18.6).
- **Ningún literal "The Green God" en `src/` fuera de fixtures de tests** (spec §9.2); lo verifica un test.
- Colores: solo `#rrggbb` (hex de 6 dígitos, se guarda en minúsculas). Contraste exigido al guardar (spec §9.2, literal): "`on-night/night` ≥ 4.5:1, `primary` con texto blanco ≥ 4.5:1, `accent` sobre `night` ≥ 4.5:1 para texto grande; si falla, se rechaza con mensaje y se ofrece corrección automática".
- Tipografías fijas de la plataforma (Bricolage Grotesque + Public Sans, más Oswald en el sitio público); no configurables.
- `tenant_id` nunca sale del input del usuario: solo de `getTenant()` o del JWT (spec §6.3.4).
- Acceso del servidor a la base y al storage solo por `getTenantDb` / `requestTenantDb` / `getTenantStorage`; el cliente de plataforma solo en la lista blanca (`src/lib/platform/allowlist.ts`).
- Marca leída por pedido (React `cache()`); prohibido `unstable_cache`, `use cache`, `fetch` con caché o `revalidateTag`/`revalidatePath` para datos de marca (spec §6.5; `cache-audit.test.ts` ya cubre los tres primeros).
- Valores por defecto: los de The Green God quedan **solo** como la fila de la ONG n.º 1 en la migración; una ONG sin fila usa la paleta base neutra, nunca la de TGG (spec §9.2 y §9.3).
- Marca MiONG (spec §9.1): degradado `#0F6E80`→`#0A8A66`, acento `#12B981`, tinta `#0B2F3B`.
- Migraciones nuevas con su bloque de reversa en `docs/runbooks/tenancy-rollback.md` y ensayo con `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`.
- Gates de cada tarea: `pnpm test` y, si toca base o arnés, `pnpm db:reset && pnpm test:db`; `pnpm exec tsc --noEmit` y `pnpm lint` con 0 errores.
- Commits con el pie de atribución vigente de la sesión.

### Política de modelo y revisión (pedido del usuario: optimizar recursos)

| Tarea | Implementa | Revisión |
|---|---|---|
| 1 (0043, módulos a `getTenantDb`) | opus | completa (opus) |
| 2 (paleta y contraste) | sonnet | grupo A (sonnet), junto con 4 |
| 3 (0044–0045 `tenant_branding`, lectura y storage de marca) | opus | completa (opus) |
| 4 (variables CSS) | sonnet | grupo A (sonnet) |
| 5 (metadata y login dinámico) | sonnet | grupo B (sonnet), junto con 6 |
| 6 (barrido de literales en UI y test de cero literales) | sonnet | grupo B (sonnet) |
| 7 (textos parametrizados) | sonnet | grupo C (sonnet), junto con 8 |
| 8 (PDF y correos por ONG) | sonnet | grupo C (sonnet) |
| 9 (Ajustes → Marca) | sonnet | grupo D (sonnet), junto con 10 |
| 10 (marca MiONG en plataforma) | sonnet | grupo D (sonnet) |
| 11 (E2E A/B de marca y revisión visual) | sonnet | sin review propia (la cubre la final) |
| 12 (salida de fase) | sonnet | sin review propia; **review final de rama con opus** |

## Review Focus

1. **ONG sin fila de marca o con datos a medias** (ONG nueva, columnas en `null`): el sitio se ve con la paleta base y el nombre de `tenants.name`; nunca con la marca de TGG ni con error 500. Test en la Task 3 (`brandingFromRow` con fila nula y con columnas nulas).
2. **Valor de color hostil** (`red;}</style><script>…`) que llegue por la base o el formulario: al `<style>` solo llega `#rrggbb`; la base lo rechaza con `CHECK` y `brandStyleCss` lanza. Tests en las Tasks 3 (CHECK) y 4 (`brandStyleCss`).
3. **Subida de logo peligrosa**: SVG, HTML disfrazado de PNG, archivo de más de 512 KB o ruta con otra ONG o `../` → rechazo sin escribir nada. Test en la Task 3 (`uploadBrandAsset`).
4. **Pedidos alternados A/B/A/B en la misma instancia**: nombre, colores, favicon y logos nunca se mezclan. Test en la Task 11 (`cache-ab.e2e.ts`).
5. **Rol sin permiso tras 0043**: al pasar de cliente de sesión (RLS por rol) a `getTenantDb` (`tenant_service` no mira el rol), una persona con rol tesorería o médico que llama acciones de expedientes o dispensario que antes frenaba la RLS sigue recibiendo rechazo. Test en la Task 1 (arnés con rol distinto de Presidente).

---

### Task 1: Migración 0043 — dispensario, finanzas, expedientes, bandeja y convert a `getTenantDb`

**Modelo:** opus · **Revisión:** completa (opus)

Cierra el diferido mayor de la F3. Las RPC que dependen de `auth.uid()` (por ejemplo `advance_case`, `create_case`, `requeue_reminders`, `finance_register_member_payment`, `finance_transfer`) **siguen** por el cliente de sesión, porque `tenant_service` no tiene usuario. Quedan en una lista explícita de excepciones con su motivo. Aprovecha que esta tarea toca la matriz para cerrar tres diferidos baratos de la misma zona: `WITH CHECK` en `guard.ts`, la regla `db["from"]` de `usage-scan` y el borrado amplio de `idor-cases.ts:1267`.

**Archivos:**
- Modificar: `src/app/admin/dispensario/actions.ts`, `src/app/admin/finanzas/actions.ts`, `src/app/admin/expedientes/actions.ts`, `src/app/admin/inbox-data.ts`, `src/app/admin/socios/convert-actions.ts`
- Modificar: `scripts/gen-tenant-service-trim.ts` (parámetro `--out <archivo>` y constante `LATEST_GENERATED`; `--check` valida la última migración generada)
- Modificar: `supabase/tests/isolation/tenant-service-grants.json` (regenerado con `scanTenantDbUsage` y revisado a mano)
- Crear: `supabase/migrations/0043_tenant_service_modules.sql` (generada, no se edita a mano)
- Modificar: `src/lib/tenant/usage-scan.ts` (falla ante `db["from"](…)` y `db[variable](…)`)
- Modificar: `supabase/tests/isolation/guard.ts` (valida `WITH CHECK` además de `USING` en `tenant_service_update` y `tenant_service_insert`)
- Modificar: `supabase/tests/isolation/idor-cases.ts` (casos de los cinco módulos con `getTenantDb`; el borrado de `:1267` se acota a `login_email = seedEmail("B","presidente")`)
- Crear: `src/lib/tenant/session-client-scan.test.ts`
- Modificar: `supabase/tests/isolation/app-idor.db.test.ts` (corrida extra con roles distintos de Presidente)
- Modificar: `docs/runbooks/tenancy-rollback.md` (bloque `rollback-0043`)

**Interfaces:**
- Consume: `requestTenantDb(): Promise<TenantDb>` y `rethrowTenantDenial(e)` (`src/lib/tenant/request-db.ts`); `createHarness(s, { tenant, role })` (`supabase/tests/isolation/app-harness.ts`).
- Produce: `SESSION_RPC_EXCEPTIONS: Readonly<Record<string, { rpcs: readonly string[]; reason: string }>>`, exportada desde `src/lib/platform/allowlist.ts`, con clave = ruta del archivo. Las Tasks siguientes no la tocan.

- [ ] **Paso 1: Inventario de roles.** Para cada tabla que tocan los cinco módulos, anotar en el encabezado del test del Paso 2 la condición de rol que hoy impone la RLS de `authenticated` (0025/0029: `is_admin`, `can_finance`, scopes de médico) y qué `requirePermission`/scope del código la reemplaza. Si falta un chequeo en el código, se agrega en el Paso 5 (no se relaja nada).

- [ ] **Paso 2: Tests que fallan.**
  - `session-client-scan.test.ts` → `test("los módulos migrados solo usan el cliente de sesión para las RPC de SESSION_RPC_EXCEPTIONS")`: por AST, en esos cinco archivos el cliente de `@/lib/supabase/server` no llama a `.from(` y solo llama a `.rpc(` con nombres de la lista; `expect(violations).toEqual([])`.
  - `usage-scan.test.ts` → `test("db['from'] y db[variable] son error")`: fixture con `db["from"]("leads")` → `scanTenantDbUsage` lanza con un mensaje que nombra el archivo.
  - `guard.db.test.ts` → `test("tenant_service_update e insert exigen WITH CHECK de ONG")`: política de prueba con `USING` de ONG y `WITH CHECK (true)` → la guardia la reporta.
  - `app-idor.db.test.ts` → `describe.each(["tesoreria","medico","administracion"])`: cada caso de dispensario, finanzas y expedientes que la matriz de `permissions.ts` le niega a ese rol devuelve un rechazo (`expectAnyDenial`) y deja intacta la fila de A.

- [ ] **Paso 3: Correr y ver que fallan.** `pnpm test src/lib/tenant` y `pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts supabase/tests/isolation/guard.db.test.ts`. Esperado: FAIL en los cuatro tests nuevos.

- [ ] **Paso 4: Generador y matriz.** `gen-tenant-service-trim.ts --out 0043_tenant_service_modules.sql` emite una regeneración completa e idempotente (`drop policy if exists tenant_service_<op>` para cada tabla de tenant y op, luego `create` según el JSON, más los `grant`/`revoke` de tabla que ya emite para 0040). `LATEST_GENERATED = "0043_tenant_service_modules.sql"`. Regenerar el JSON con `scanTenantDbUsage` después del Paso 5 y revisarlo a mano: ninguna op nueva sobre tablas que el código no usa.

- [ ] **Paso 5: Migrar los cinco módulos.** Las lecturas y escrituras `.from(…)` pasan a `requestTenantDb()`; las RPC de la excepción quedan con el cliente de sesión. Cada acción conserva o agrega el chequeo de rol del Paso 1 **antes** de tocar la base. Códigos de error: `no_encontrado` unificado (como en la F3).

- [ ] **Paso 6: Correr el generador, aplicar y verificar.** `pnpm exec tsx scripts/gen-tenant-service-trim.ts --out 0043_tenant_service_modules.sql`, luego `pnpm exec tsx scripts/gen-tenant-service-trim.ts --check`, luego `pnpm db:reset && pnpm test:db && pnpm test`. Esperado: todo verde, `gaps.baseline.json` = `[]`. La prueba de mordida del plan B (`TENANT_DB_MODE=filter`, filtro desactivado a propósito) ahora también rompe los casos de los cinco módulos.

- [ ] **Paso 7: Reversa.** Bloque `rollback-0043` en `tenancy-rollback.md` (volver a ejecutar las políticas de 0040 según su JSON original, guardado como `tenant-service-grants.0040.json`), y ensayo con `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`. Esperado: `RESULTADO: PASS`.

- [ ] **Paso 8: Commit.** `git commit -m "feat(tenant): dispensario, finanzas, expedientes, bandeja y convert por getTenantDb (0043)"`

---

### Task 2: Paleta — contraste WCAG, corrección y derivación

**Modelo:** sonnet · **Revisión:** grupo A (con la Task 4)

**Archivos:**
- Crear: `src/lib/brand/palette.ts`, `src/lib/brand/palette.test.ts`
- Crear: `src/lib/brand/defaults.ts`, `src/lib/brand/defaults.test.ts`

**Interfaces:**
- Produce:
  - `type PaletteKey = "primary" | "primaryDark" | "tint" | "accent" | "night" | "onNight" | "onNightDim" | "line" | "mist" | "ink" | "muted"` (mismo orden que las columnas `color_*` de §5.1)
  - `type BrandPalette = Record<PaletteKey, string>`
  - `isHex(s: string): boolean` (solo `^#[0-9a-f]{6}$`, sin distinguir mayúsculas)
  - `contrastRatio(a: string, b: string): number` (fórmula WCAG 2.x de luminancia relativa)
  - `type PaletteIssue = { pair: "onNight/night" | "white/primary" | "accent/night"; ratio: number; min: 4.5 }`
  - `validatePalette(p: BrandPalette): PaletteIssue[]`
  - `fixPalette(p: BrandPalette): BrandPalette` (aclara u oscurece el color de primer plano del par en falta, en pasos de luminosidad HSL, hasta llegar a 4.5; no toca el fondo)
  - `derivePalette(primary: string, accent?: string): BrandPalette` (devuelve una paleta que pasa `validatePalette`)
  - `BASE_PALETTE: BrandPalette` (paleta neutra para ONG sin marca, `derivePalette("#0a8a66", "#12b981")`)
  - `MIONG_BRAND: { name: "MiONG"; palette: BrandPalette; gradient: ["#0f6e80", "#0a8a66"]; accent: "#12b981"; ink: "#0b2f3b" }`

- [ ] **Paso 1: Tests que fallan** (`palette.test.ts`):
  - `contrastRatio("#ffffff", "#000000")` ≈ 21 (`toBeCloseTo(21, 1)`); `contrastRatio("#eaf4ec", "#0f2a1e")` ≥ 12 (comentario de `globals.css`).
  - `validatePalette(TGG)` = `[]`, donde `TGG` es la paleta actual de `globals.css` (fixture del test: primary `#2c7554`, primaryDark `#174432`, tint `#dcebe2`, accent `#b8f24a`, night `#0f2a1e`, onNight `#eaf4ec`, onNightDim `#9fc0ab`, line `#d3e1d8`, mist `#f1f6f3`, ink `#14261e`, muted `#46594f`).
  - Paleta con `onNight = "#1a1a1a"` y `night = "#0f2a1e"` → un problema `{ pair: "onNight/night" }`; `validatePalette(fixPalette(esa))` = `[]` y `fixPalette(esa).night === "#0f2a1e"`.
  - `isHex("#AbC123")` true; `isHex("red")`, `isHex("#abc")`, `isHex("#abcdef;}")` false.
  - `test.each(["#ff0000","#00ff00","#0000ff","#ffff00","#777777","#0a8a66"])("derivePalette(%s) pasa el contraste")`.
  - `defaults.test.ts`: `validatePalette(BASE_PALETTE)` = `[]`; `BASE_PALETTE.primary !== "#2c7554"` (no es la de TGG).
- [ ] **Paso 2: Correr.** `pnpm test src/lib/brand`. Esperado: FAIL (módulo inexistente).
- [ ] **Paso 3: Implementar** `palette.ts` y `defaults.ts` con las firmas de arriba. Funciones puras, sin dependencias nuevas.
- [ ] **Paso 4: Correr.** `pnpm test src/lib/brand`. Esperado: PASS.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): paleta con contraste WCAG, corrección y derivación"`

---

### Task 3: `tenant_branding` (0044–0045), lectura por pedido y storage de marca

**Modelo:** opus · **Revisión:** completa (opus): migración, `getTenantDb` y storage

**Archivos:**
- Crear: `supabase/migrations/0044_tenant_branding.sql` (escrita a mano)
- Crear: `supabase/migrations/0045_tenant_service_branding.sql` (generada con `--out`; `LATEST_GENERATED` pasa a apuntarla)
- Modificar: `supabase/tests/isolation/tenant-service-grants.json` (`tenant_branding: ["select","insert","update"]`)
- Modificar: `supabase/tests/isolation/seed-catalog.ts` / `fixtures.ts` (filas de marca para A y B con paletas distintas)
- Modificar: `src/types/database.types.ts` (`pnpm db:types`)
- Modificar: `src/lib/tenant/storage.ts` (`upload` acepta `cacheControl?: string`) y sus llamadas en `src/app/admin/ajustes/imagenes/actions.ts` y en la subida de fotos de médicos (`"31536000"` y `"3600"`, como antes de la F3)
- Crear: `src/lib/brand/branding.ts`, `src/lib/brand/branding.test.ts`
- Crear: `src/lib/brand/assets.ts`, `src/lib/brand/assets.test.ts`
- Crear: `supabase/tests/isolation/branding.db.test.ts`
- Modificar: `docs/runbooks/tenancy-rollback.md` (`rollback-0045`, `rollback-0044`)

**Interfaces:**
- Consume: `BrandPalette`, `PaletteKey`, `BASE_PALETTE`, `MIONG_BRAND`, `isHex` (Task 2); `getTenant()`, `requestTenantDb()`, `getTenantDb(tenantId)`, `getTenantStorage(tenantId)`.
- Produce:
  - `type Branding = { tenantId: string; displayName: string; tagline: string | null; palette: BrandPalette; logoMarkUrl: string | null; logoWordmarkUrl: string | null; faviconUrl: string | null; ogImageUrl: string | null }`
  - `brandingFromRow(row: BrandingRow | null, tenant: { id: string; name: string }, publicUrl: (path: string) => string): Branding` (pura; cada color nulo o inválido cae al de `BASE_PALETTE`)
  - `getBranding(): Promise<Branding>` (React `cache()`; en el host de plataforma devuelve `MIONG_BRAND` sin ir a la base)
  - `getBrandingForTenant(tenantId: string): Promise<Branding>` (sin request: PDF, bot, correos)
  - `type BrandAssetKind = "mark" | "wordmark" | "favicon" | "og"`
  - `uploadBrandAsset(tenantId: string, kind: BrandAssetKind, file: { bytes: ArrayBuffer; type: string }): Promise<string>` → ruta completa `<tenant_id>/brand/<kind>-<uuid>.<ext>`
  - `BRAND_ASSET_MAX_BYTES = 512_000`; tipos aceptados: `image/png`, `image/webp`, `image/jpeg` (sin SVG)

**Esquema de 0044** (spec §5.1): `tenant_branding(tenant_id uuid pk references tenants on delete cascade, display_name text, tagline text, logo_mark_path text, logo_wordmark_path text, favicon_path text, og_image_path text, color_primary … color_muted text, updated_at timestamptz default now())`. `CHECK (color_x is null or color_x ~ '^#[0-9a-f]{6}$')` por cada color; `CHECK` de que cada `*_path` es nula o empieza con `tenant_id::text || '/brand/'` (mismo patrón que 0031). RLS `enabled` y `forced`, política restrictiva `tenant_isolation`, trigger `forbid_tenant_change`, lectura y escritura de `authenticated` solo para `is_admin()`, sin privilegios para `anon`. Inserta la fila de TGG (`00000000-0000-4000-8000-000000000001`) con `display_name = 'The Green God'` y la paleta actual de `globals.css`; los logos de TGG se suben después desde Ajustes (Task 9 + runbook de la Task 12).

- [ ] **Paso 1: Tests que fallan.**
  - `branding.db.test.ts`: (a) la guardia de completitud (`guard.db.test.ts`) sigue verde con la tabla nueva; (b) `insert` de `color_primary = 'red;}</style>'` → error de `CHECK`; (c) `logo_mark_path` con el prefijo de B en la fila de A → error de `CHECK`; (d) `asUser(A,"presidente")` no lee ni actualiza la fila de B (0 filas); `asUser(A,"tesoreria")` no actualiza la propia; (e) `asTenantService(A)` lee solo la de A; (f) `anon` sin privilegios.
  - `branding.test.ts`: `brandingFromRow(null, {id, name:"ONG Nueva"}, url)` → `displayName "ONG Nueva"`, `palette` igual a `BASE_PALETTE`, logos `null`; con fila de colores mezclados (`color_night: null`, `color_accent: "#zzzzzz"`) → esos dos de `BASE_PALETTE` y el resto de la fila; con `display_name: null` → `tenant.name`.
  - `assets.test.ts` (con `fakeRestTenantDb` / storage falso): rechaza `image/svg+xml`; rechaza bytes HTML con tipo `image/png` (primeros bytes distintos de la firma PNG, WebP o JPEG); rechaza 512_001 bytes; acepta un PNG chico y devuelve una ruta que cumple `^<tenantId>/brand/mark-[0-9a-f-]{36}\.png$`; pasa `cacheControl: "31536000"` a `upload`.
- [ ] **Paso 2: Correr.** `pnpm db:reset && pnpm test:db supabase/tests/isolation/branding.db.test.ts` y `pnpm test src/lib/brand`. Esperado: FAIL.
- [ ] **Paso 3: Migración 0044**, `pnpm db:types`, JSON de grants, `gen-tenant-service-trim.ts --out 0045_tenant_service_branding.sql`.
- [ ] **Paso 4: Implementar** `branding.ts` (las lecturas usan `select` explícito de columnas, sin `*`) y `assets.ts` (verificación de la firma de bytes antes de subir; extensión según el tipo verificado, no según el nombre del archivo). Agregar `cacheControl` a `TenantStorage.upload` y devolverlo a las subidas de portada (`"31536000"`) y de fotos (`"3600"`).
- [ ] **Paso 5: Correr todo.** `pnpm db:reset && pnpm test:db && pnpm test && pnpm exec tsx scripts/gen-tenant-service-trim.ts --check`. Esperado: verde, `gaps.baseline.json` = `[]`.
- [ ] **Paso 6: Reversa** (`rollback-0045`, `rollback-0044`) y ensayo `rehearsal --yes-local`. Esperado: PASS.
- [ ] **Paso 7: Commit.** `git commit -m "feat(marca): tenant_branding (0044-0045), lectura por pedido y subida de logos"`

---

### Task 4: Variables CSS inyectadas por pedido

**Modelo:** sonnet · **Revisión:** grupo A (con la Task 2)

**Archivos:**
- Crear: `src/lib/brand/css.ts`, `src/lib/brand/css.test.ts`
- Crear: `src/components/brand/brand-style.tsx`
- Modificar: `src/app/(public)/layout.tsx`, `src/app/admin/layout.tsx` (insertar `<BrandStyle />`)
- Modificar: `src/app/globals.css` (los valores de `--color-pub-*` quedan como respaldo; `.pub-dark` pasa a usar `var()` de los tokens base en lugar de hex fijos)
- Modificar: `src/components/publico/landing/immersive-home.tsx`, `src/components/publico/landing/contact-section.tsx`, `src/app/(public)/asociarme/page.tsx`, `src/components/admin/ajustes/slot-editor.tsx` (hex de la paleta → `var(--color-pub-…)`)

**Interfaces:**
- Consume: `BrandPalette`, `isHex` (Task 2); `getBranding()` (Task 3).
- Produce:
  - `brandCssVars(p: BrandPalette): Record<string, string>`. Mapa: primary→`--color-pub-green-600`, primaryDark→`--color-pub-green-800`, tint→`--color-pub-green-100`, accent→`--color-pub-lime`, night→`--color-pub-night`, onNight→`--color-pub-on-night`, onNightDim→`--color-pub-on-night-dim`, line→`--color-pub-line`, mist→`--color-pub-mist`, ink→`--color-pub-ink`, muted→`--color-pub-muted`. Derivados: `--color-pub-green-700` (mezcla 50 % de primary y primaryDark), `--color-pub-night-2` (night aclarado 6 % en L), `--color-pub-line-dark` (night aclarado 18 % en L).
  - `brandStyleCss(p: BrandPalette): string` → `:root{--color-pub-…:#rrggbb;…}`; lanza si algún valor no pasa `isHex`.
  - `<BrandStyle />` (Server Component): `<style>` con `brandStyleCss((await getBranding()).palette)`.

- [ ] **Paso 1: Tests que fallan** (`css.test.ts`): `brandCssVars(TGG)["--color-pub-night"] === "#0f2a1e"`; las 14 claves presentes; `brandStyleCss({...TGG, accent: "red;}</style><script>"})` lanza; la salida de `brandStyleCss(TGG)` cumple `/^:root\{(--color-pub-[a-z0-9-]+:#[0-9a-f]{6};)+\}$/`.
- [ ] **Paso 2: Correr.** `pnpm test src/lib/brand/css.test.ts`. Esperado: FAIL.
- [ ] **Paso 3: Implementar** `css.ts`, `brand-style.tsx`, insertarlo en los dos layouts, y reemplazar los hex de los cuatro componentes por `var()`. No se tocan `guide-mock.tsx` ni `signature-pad.tsx`/`firma-stage.tsx`: son ilustraciones y tinta de firma, no marca.
- [ ] **Paso 4: Correr.** `pnpm test` y `pnpm exec tsc --noEmit`. Esperado: PASS. Revisar a ojo `/` en `the-green-god.localhost`: tiene que verse igual que antes.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): variables CSS de la ONG inyectadas por pedido"`

---

### Task 5: Metadata por ONG y `/login` dinámico

**Modelo:** sonnet · **Revisión:** grupo B (con la Task 6)

**Archivos:**
- Modificar: `src/app/layout.tsx` (metadata neutra: `title: "MiONG"`, sin "CRM + bot")
- Modificar: `src/app/(public)/layout.tsx` (`metadata` estática → `generateMetadata`; cierra el diferido de la F3)
- Modificar: `src/app/(public)/asociarme/page.tsx` (descripción con el nombre de la ONG vía `generateMetadata`)
- Modificar: `src/app/admin/layout.tsx` (`generateMetadata` con el nombre de la ONG)
- Modificar: `src/app/login/page.tsx` (`dynamic = "force-dynamic"`, logo y nombre desde `getBranding()`)
- Modificar: `src/components/auth/auth-card.tsx` (recibe `brand: Pick<Branding,"displayName"|"logoWordmarkUrl">` por props)
- Modificar: `src/components/admin/sidebar-nav.tsx` (el título de la pestaña `"(3) <nombre>"` recibe el nombre por props)
- Test: `src/app/(public)/layout.metadata.test.ts`, `src/app/login/page.test.tsx`

**Interfaces:**
- Consume: `getBranding(): Promise<Branding>` (Task 3).
- Produce: nada nuevo para otras tareas.

- [ ] **Paso 1: Tests que fallan.** Con `getBranding` simulado como `{displayName:"ONG A", faviconUrl:"https://x/a.png", ogImageUrl:"https://x/og.png", …}`: `generateMetadata()` del layout público devuelve `title.default === "ONG A"`, `title.template === "%s | ONG A"`, `icons` con `https://x/a.png`, `openGraph.siteName === "ONG A"` y la imagen social. Sin favicon ni OG → sin `icons` ni `openGraph.images` (nada de TGG). `/login` renderiza `alt="ONG A"`.
- [ ] **Paso 2: Correr.** `pnpm test src/app`. Esperado: FAIL.
- [ ] **Paso 3: Implementar** (leer antes `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md`). `/ui-mobile` queda estática y sin marca (sigue siendo solo de desarrollo).
- [ ] **Paso 4: Correr.** `pnpm test` y `scripts/verify-cache-headers.sh` contra `next start`. Esperado: verde, con `/login` ahora dinámica y con `private, no-store`. Actualizar la lista de rutas estáticas esperadas si el script o la auditoría la fijan.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): metadata, favicon e imagen social por ONG; login dinámico"`

---

### Task 6: Barrido de literales en la UI y test de cero literales

**Modelo:** sonnet · **Revisión:** grupo B (con la Task 5)

**Archivos:**
- Crear: `src/lib/brand/no-literals.test.ts`
- Modificar (nombre, `alt`, `aria-label` y logo desde `Branding`, por props o `getBranding()`): `src/components/publico/brand-mark.tsx`, `core-mark.tsx`, `splash-screen.tsx`, `site-footer.tsx`, `chat-widget.tsx`, `green-loader.tsx`, `lead-form.tsx`, `booking-flow.tsx`, `asociarme/sections.tsx`, `asociacion/asociacion-form.tsx`, `asociacion/asociacion-success.tsx`; `src/components/admin/admin-sidebar.tsx`, `profile-avatar.tsx`, `ajustes/copy-previews.tsx`; `src/app/(public)/terminos/page.tsx` (solo la frase del nombre; el resto del texto legal va en la Task 7); comentario de `src/lib/tenant/constants.ts`
- Mover: `public/logo-greengod.png`, `public/logo-thegreengod.png`, `public/logo-letras.png`, `public/logo-horizontal.png` → `docs/brand/tgg/` (dejan de servirse en los hosts de otras ONG; se suben a TGG desde Ajustes → Marca)
- Crear: `src/components/brand/fallback-mark.tsx` (isotipo neutro: inicial del nombre en un círculo `bg-pub-green-600`, para ONG sin logo)

**Interfaces:**
- Consume: `Branding`, `getBranding()` (Task 3).
- Produce: `NO_LITERAL_PENDING: readonly string[]`, exportada desde `no-literals.test.ts` a un módulo hermano `src/lib/brand/no-literals.pending.ts`. Lista los archivos que todavía tienen literales y que vacían las Tasks 7 y 8: `src/lib/bot/copy.ts`, `src/lib/publico/chat-script.ts`, `src/lib/publico/guias.ts`, `src/lib/site-copy/schema.ts`, `src/lib/asociacion/declaracion-pdf.ts`, `src/lib/dispensario/ticket-pdf.ts`, `src/lib/dispensario/logo-data.ts`.
- `FallbackMark({ name }: { name: string })`.

- [ ] **Paso 1: Test que falla** (`no-literals.test.ts`): recorre `src/**/*.{ts,tsx,css}`, salvo `*.test.*`, `src/lib/tenant/testing/**` y `src/types/database.types.ts`, buscando `/the green god|green god|greengod|thegreengod/i`. `expect(offenders.filter(f => !NO_LITERAL_PENDING.includes(f))).toEqual([])` y además `test("ningún archivo pendiente ya está limpio")`, que falla si un archivo de la lista ya no tiene literales (obliga a sacarlo de la lista).
- [ ] **Paso 2: Correr.** `pnpm test src/lib/brand/no-literals.test.ts`. Esperado: FAIL con la lista de componentes.
- [ ] **Paso 3: Barrido.** Los Client Components reciben `displayName`/`logo*Url` por props desde su layout o página servidor; no llaman a `getBranding`. Sin logo → `FallbackMark`. Mover los PNG de TGG.
- [ ] **Paso 4: Correr.** `pnpm test`, `pnpm exec tsc --noEmit` y `pnpm lint`. Esperado: verde; los únicos ofensores son los de `NO_LITERAL_PENDING`.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): nombre y logos de la ONG en toda la UI; test de cero literales"`

---

### Task 7: Textos parametrizados — bot, chat, guías, site-copy y legales

**Modelo:** sonnet · **Revisión:** grupo C (con la Task 8)

**Archivos:**
- Crear: `src/lib/brand/ong-text.ts`, `src/lib/brand/ong-text.test.ts`
- Modificar: `src/lib/bot/copy.ts` (+ quienes lo llaman en `src/lib/bot/*`), `src/lib/publico/chat-script.ts`, `src/lib/publico/guias.ts`
- Modificar: `src/lib/site-copy/schema.ts` (default de `hero.brand` = `"{{ong.name}}"`) y `src/lib/site-copy/public.ts` (completa `{{ong.*}}` después de fusionar los overrides)
- Modificar: `src/app/(public)/privacidad/page.tsx`, `terminos/page.tsx`, `eliminar-datos/page.tsx` (plantilla base con `{{ong.name}}`, `{{ong.legalName}}`, `{{ong.email}}`, `{{ong.address}}`; la revisión legal de la plantilla es un entregable externo, P6)
- Modificar: `src/lib/brand/no-literals.pending.ts` (saca los cuatro archivos de texto)

**Interfaces:**
- Consume: `getBrandingForTenant`, `getBranding` (Task 3); `getPublicContact()` y la clave `organization` de `business_settings` (`src/lib/org/settings.ts`).
- Produce:
  - `type OngTextVars = { name: string; legalName: string | null; email: string | null; phone: string | null; address: string | null }`
  - `fillOng(template: string, ong: OngTextVars): string` (reemplaza `{{ong.name}}`, `{{ong.legalName}}`, `{{ong.email}}`, `{{ong.phone}}`, `{{ong.address}}`; un valor nulo deja `""`; las claves desconocidas quedan sin tocar)
  - `getOngTextVars(tenantId: string): Promise<OngTextVars>` (`name` = `Branding.displayName`; `legalName` = `legal_name` de la clave `organization`)

- [ ] **Paso 1: Tests que fallan.** `ong-text.test.ts`: `fillOng("Hola, soy {{ong.name}}", {name:"ONG A",…})` = `"Hola, soy ONG A"`; un valor con `{{ong.email}}` adentro no se re-expande; `{{otra}}` queda igual. En los tests existentes del bot, de `chat-script` y de `site-copy`: con `name: "ONG B"`, el saludo y los textos de socio contienen `"ONG B"` y no contienen `"ONG A"`.
- [ ] **Paso 2: Correr.** `pnpm test src/lib/brand src/lib/bot src/lib/publico src/lib/site-copy`. Esperado: FAIL.
- [ ] **Paso 3: Implementar.** Las constantes del bot pasan a funciones que reciben `OngTextVars` (el bot conoce `tenantId` desde la F3). Los overrides que ya guardó TGG en `site_copy` no se tocan (si escribió "The Green God" a mano, es dato de la ONG, no un literal de `src/`).
- [ ] **Paso 4: Correr.** `pnpm test`. Esperado: verde.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): textos del bot, chat, guías, portada y legales con los datos de la ONG"`

---

### Task 8: PDF y correos por ONG

**Modelo:** sonnet · **Revisión:** grupo C (con la Task 7)

**Archivos:**
- Modificar: `src/lib/dispensario/ticket-pdf.ts` (colores desde `Branding.palette`; logo desde `logoMarkUrl` en bytes PNG o JPEG; sin logo → solo el nombre; `setProducer("MiONG")`, `setTitle`/`setAuthor` = nombre de la ONG)
- Borrar: `src/lib/dispensario/logo-data.ts`
- Modificar: `src/lib/asociacion/declaracion-pdf.ts` (`setProducer("MiONG")`, `setAuthor` = nombre de la ONG)
- Modificar: quienes llaman a los dos PDF (`src/app/admin/dispensario/…`, `src/app/admin/leads/[id]/declaracion/…`) para pasar `Branding` y los bytes del logo
- Crear: `src/lib/brand/logo-bytes.ts` (descarga el logo público de la ONG con tiempo límite de 3 s; ante error devuelve `null`)
- Modificar: `src/lib/mail/templates.ts` (pie opcional "Gestionado con MiONG", controlado por `EmailInput.platformFooter?: boolean`, por defecto `true`)
- Crear: `src/lib/testing/pdf-text.ts` (helper de test `extractPdfText(bytes: Uint8Array): Promise<string>`, que decodifica las cadenas de texto de los content streams con pdf-lib)
- Test: `src/lib/dispensario/ticket-pdf.test.ts`, `src/lib/asociacion/declaracion-pdf.test.ts`, `src/lib/mail/templates.test.ts`
- Modificar: `src/lib/brand/no-literals.pending.ts` (queda vacía: `[]`)

**Interfaces:**
- Consume: `Branding`, `getBrandingForTenant` (Task 3); `BrandPalette` (Task 2).
- Produce: `TicketInput` suma `brand: Branding; logo: Uint8Array | null`. `fetchLogoBytes(url: string | null): Promise<Uint8Array | null>`.

- [ ] **Paso 1: Tests que fallan.** `ticket-pdf.test.ts` → `test("PDF de dos ONG sin mezcla")`: se construyen tickets con marca A (nombre "ONG A", night `#112233`) y marca B ("ONG B", night `#445566`); `extractPdfText(a)` contiene "ONG A" y no "ONG B" (y al revés); el título del documento es el nombre de la ONG; con `logo: null` el PDF se genera igual. `declaracion-pdf.test.ts`: `getProducer() === "MiONG"`. `templates.test.ts`: `inviteEmail({orgName:"ONG B",…})` no contiene "ONG A", trae el pie "Gestionado con MiONG", y con `platformFooter:false` no lo trae.
- [ ] **Paso 2: Correr.** `pnpm test src/lib/dispensario src/lib/asociacion src/lib/mail`. Esperado: FAIL.
- [ ] **Paso 3: Implementar.** La conversión de hex a `rgb()` de pdf-lib vive en `ticket-pdf.ts`.
- [ ] **Paso 4: Correr.** `pnpm test` (incluye `no-literals.test.ts` con la lista pendiente vacía) y `pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts` (los casos de ticket y declaración siguen verdes). Esperado: verde.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): comprobante, declaración jurada y correos con la marca de la ONG"`

---

### Task 9: Ajustes → Marca (editor)

**Modelo:** sonnet · **Revisión:** grupo D (con la Task 10)

**Archivos:**
- Crear: `src/app/admin/ajustes/marca/page.tsx`, `src/app/admin/ajustes/marca/actions.ts`, `src/app/admin/ajustes/marca/actions.test.ts`
- Crear: `src/components/admin/ajustes/brand-editor.tsx` (Client Component: nombre visible, lema, 11 colores con selector, botón "Generar paleta desde mi color" (`derivePalette`), vista previa en vivo escritorio y celular, subida de los 4 logos)
- Modificar: navegación de Ajustes (agregar "Marca", visible con el mismo permiso que "Imágenes")
- Modificar: `supabase/tests/isolation/idor-cases.ts` (casos de `saveBranding` y `uploadBrandLogo`; el inventario generado los exige)

**Interfaces:**
- Consume: `validatePalette`, `fixPalette`, `derivePalette`, `isHex` (Task 2); `uploadBrandAsset`, `BRAND_ASSET_MAX_BYTES` (Task 3); `brandCssVars` (Task 4, para la vista previa).
- Produce:
  - `saveBranding(input: { displayName: string; tagline: string | null; palette: BrandPalette }): Promise<{ ok: true } | { ok: false; error: "permiso" | "invalido" | "contraste"; issues?: PaletteIssue[]; suggestion?: BrandPalette }>`
  - `uploadBrandLogo(kind: BrandAssetKind, form: FormData): Promise<{ ok: true; url: string } | { ok: false; error: "permiso" | "archivo" }>` (borra el archivo anterior de ese tipo de la misma ONG después de guardar la ruta nueva)

- [ ] **Paso 1: Tests que fallan** (`actions.test.ts`, con `fakeRestTenantDb`): con un rol sin permiso → `error: "permiso"` y sin escritura; `palette.night = "#zz0000"` → `"invalido"`; paleta con `onNight` casi igual a `night` → `"contraste"` con `issues` y una `suggestion` que pasa `validatePalette`; paleta válida → `ok` y un `update` sobre `tenant_branding` sin `tenant_id` en el cuerpo (lo pone `getTenantDb`); `displayName` de más de 60 caracteres → `"invalido"`. En el arnés: sesión de A + intento de pisar la marca o un logo de B → B intacto.
- [ ] **Paso 2: Correr.** `pnpm test src/app/admin/ajustes/marca` y `pnpm db:reset && pnpm test:db supabase/tests/isolation/app-idor.db.test.ts`. Esperado: FAIL.
- [ ] **Paso 3: Implementar.** Mismo chequeo de permiso que `src/app/admin/ajustes/imagenes/actions.ts`. Validación con zod en el servidor (el cliente solo previsualiza). Sin `revalidatePath`/`revalidateTag`: las páginas ya son dinámicas. Copy es-AR: "Este color no se lee bien sobre el fondo. Te sugerimos este otro." con un botón "Usar sugerencia".
- [ ] **Paso 4: Correr.** `pnpm test` y `pnpm test:db`. Esperado: verde. Probar a mano en `the-green-god.localhost/admin/ajustes/marca`: subir un logo y cambiar un color, y ver el cambio en `/` al recargar.
- [ ] **Paso 5: Commit.** `git commit -m "feat(marca): editor de marca en Ajustes con contraste y logos"`

---

### Task 10: Marca MiONG en las superficies de plataforma

**Modelo:** sonnet · **Revisión:** grupo D (con la Task 9)

**Archivos:**
- Crear: `public/miong/isotipo.png`, `public/miong/logo-texto.png` (copias de `~/Desktop/MiONG-logo/MiONG-isotipo-transparente.png` y `MiONG-logo-texto-transparente.png`; se cambian por SVG cuando llegue P8)
- Modificar: `src/app/plataforma/login/page.tsx`, el layout de `src/app/plataforma/` (crearlo si no existe) y las páginas `/plataforma/mfa`, `/plataforma/recuperar`, `/plataforma/invitacion/[token]`: logo y colores de `MIONG_BRAND`; `metadata` con `title: "MiONG"` y `robots: { index: false }`
- Modificar: `src/app/acceso-denegado/page.tsx` y `src/app/not-found.tsx` (si existe): textos neutros sin nombre de ONG
- Test: `src/app/plataforma/login/page.test.tsx`

**Interfaces:**
- Consume: `MIONG_BRAND` (Task 2); `getBranding()` devuelve `MIONG_BRAND` en el host de plataforma (Task 3).
- Produce: nada para otras tareas.

- [ ] **Paso 1: Test que falla.** `/plataforma/login` renderiza `alt="MiONG"`, usa `/miong/logo-texto.png` y su metadata tiene `robots.index === false`; no renderiza ningún `displayName` de ONG.
- [ ] **Paso 2: Correr.** `pnpm test src/app/plataforma`. Esperado: FAIL.
- [ ] **Paso 3: Implementar.** Las páginas de plataforma no insertan `<BrandStyle />` de ONG: usan una clase con las variables de `MIONG_BRAND`.
- [ ] **Paso 4: Correr.** `pnpm test`. Esperado: verde.
- [ ] **Paso 5: Commit.** `git commit -m "feat(plataforma): marca MiONG en login, MFA, recuperación e invitación del superadmin"`

---

### Task 11: E2E A/B de marca y revisión visual con dos ONG

**Modelo:** sonnet · **Revisión:** sin review propia (la cubre la review final de rama)

**Archivos:**
- Modificar: `tests/e2e/global-setup.ts` (marca de A y B con paletas distintas, por ejemplo B con primary `#7a3db8` y night `#1b1030`, ambas válidas según `validatePalette`)
- Modificar: `tests/e2e/cache-ab.e2e.ts`
- Modificar: `docs/runbooks/e2e-fase-3.md` (sección "Fase 4")

**Interfaces:**
- Consume: todo lo anterior; el E2E corre con `pnpm e2e:f3` contra `next start`.

- [ ] **Paso 1: Tests que fallan.** En `cache-ab.e2e.ts`, `test("marca A/B/A/B sin mezcla")`: 8 pedidos alternados a `/`, `/login` y `/turnos` con Host de A y de B. Cada respuesta tiene su propio `<title>`, su propio valor de `--color-pub-night` en el `<style>` y su propio `href` de favicon, y nunca los de la otra ONG. En `routing.e2e.ts`: `GET /logo-thegreengod.png` con Host de B → 404.
- [ ] **Paso 2: Correr.** `pnpm e2e:f3`. Esperado: FAIL solo en los casos nuevos si falta el sembrado; con el sembrado listo, PASS. Correr en `TENANT_DB_MODE=jwt` y en `filter`.
- [ ] **Paso 3: Revisión visual (manual, con el usuario).** Con `next start`, abrir `/`, `/turnos`, `/asociarme`, `/login` y `/admin` en A y en B, en 1280 px y 375 px. Guardar las capturas en el scratchpad y pasarle las rutas al usuario. Abrir también `/ui-mobile` (dev) y `/acceso-denegado` con el host de una ONG: no muestran nombre de ONG (cierra el diferido de la F3). Anotar los hallazgos en el runbook.
- [ ] **Paso 4: Commit.** `git commit -m "test(e2e): marca por ONG sin mezcla en pedidos alternados"`

---

### Task 12: Salida de la Fase 4

**Modelo:** sonnet · **Revisión:** ninguna propia; después, **review final de rama con opus** (controlador)

**Archivos:**
- Crear: `docs/superpowers/spikes/FASE-4-INFORME.md` (mismo formato que el de la F3: migraciones, módulos, criterios de salida con evidencia, cifras, rulings, riesgos, diferidos por destino, qué no se probó, bloqueos de release)
- Modificar: `docs/superpowers/CHECKPOINT-miong.md`, `docs/runbooks/despliegue-fase-1.md` (sección "Fase 4": aplicar 0043–0045 en la misma ventana que el código; después del deploy, subir los logos de TGG desde `docs/brand/tgg/` en Ajustes → Marca), `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` §23 (estado)

- [ ] **Paso 1: Gates.** `pnpm db:reset && pnpm test:db`, `pnpm test`, `pnpm e2e:f3` (jwt y filter), `pnpm exec tsc --noEmit`, `pnpm lint`, `scripts/verify-cache-headers.sh`, `next build` real con `NEXT_DIST_DIR=.next-f4-build` (bundle del navegador sin secretos, igual que en la F3) y reversa `rehearsal --yes-local` de 0045 a 0026. Esperado: todo verde; anotar las cifras.
- [ ] **Paso 2: Informe y checkpoint**, con los criterios de salida de §13 F4: test de cero literales (Task 6), PDF, correos y caché sin mezcla (Tasks 8 y 11), revisión visual con dos ONG de paletas distintas (Task 11).
- [ ] **Paso 3: Commit.** `git commit -m "docs(miong): informe de salida de la Fase 4, checkpoint y runbook de despliegue"`

---

## Fuera de alcance de la F4 (explícito, con destino)

- **F5:** credenciales de Meta por ONG y el guard legacy en `sendReply`/`confirmacion`/cron; caso del cron con secret válido; caso del webhook firmado que depende de `META_APP_SECRET`.
- **F6:** creación automática de la fila de `tenant_branding` al dar de alta una ONG (hasta entonces `getBranding` usa `BASE_PALETTE` y `tenants.name`); todos los minors de dominios de la F3.
- **F7:** superadmin y MFA reales en el arnés; test de carrera de dominios posiblemente inestable; test de la lista blanca para `platform/tenants.ts`; tipar los helpers de asociación (`Pick<TenantDb,"from">`); regla de la auditoría de cachés para `revalidatePath`/`revalidateTag`; `allowed_mime_types`/`file_size_limit` a nivel bucket (la F4 valida tipo y tamaño en el código solo para los logos); rol más estrecho para el sitio público; el resto de los minors de la F7 del informe de la F3.
- **Despliegue (no es código):** verificar HS256 con `tenant_service` en el hospedado antes de `TENANT_DB_MODE=jwt`; se hace en la ventana de despliegue (`FASE-3-INFORME.md`, bloqueo 4).
- **Externos:** revisión legal de la plantilla de textos legales (P6); logos SVG de MiONG (P8); `manifest` web (hoy no existe); `lang` fijo `es-AR`.

## Autorrevisión

- **Cobertura de la spec (§9 y §13 F4):** `tenant_branding` → T3; variables CSS → T4; contraste, corrección y derivación → T2 + T9; cero literales → T6 (test) + T7/T8 (vacían la lista); bot, legales, guías → T7; PDF por ONG con test de dos ONG → T8; correos sin mezcla → T8; favicon/OG/metadata → T5; marca MiONG en plataforma → T10; editor en Ajustes → T9; caché sin mezcla y revisión visual → T11; "contenido por defecto sin datos de TGG" → `BASE_PALETTE` (T2) + default de site-copy (T7). Diferidos de la F3 que entran: 0043 y el arnés con rol (T1), `WITH CHECK`, `db["from"]` y el borrado de `:1267` (T1), `cacheControl` (T3), metadata del layout (T5), `/login` y `/ui-mobile` (T5 y T11).
- **Consistencia de nombres:** `BrandPalette`/`PaletteKey` (T2) los usan T3, T4, T8 y T9; `Branding` y `getBranding`/`getBrandingForTenant` (T3) los usan T4 a T10; `uploadBrandAsset` (T3) → T9; `NO_LITERAL_PENDING` (T6) → T7 y T8; `LATEST_GENERATED` y `--out` (T1) → T3.
- **Proporción:** 12 tareas, sin cuerpos de funciones salvo el mapa de tokens (una decisión que el implementador no puede tomar solo).

## Estimación

- **Tareas:** 12 (2 de aislamiento y migración con opus, 9 mecánicas con sonnet, 1 de documentación).
- **Complejidad relativa** (1 = una tarea mecánica media de la F3, como la T11 o la T12): T1 ≈ 3 (parecida a T8 + T19 de la F3: matriz, RPC y roles); T3 ≈ 2,5 (migración + storage + review completa); T9 ≈ 1,5; T2, T4, T5, T6, T7 y T8 ≈ 1 cada una; T10, T11 y T12 ≈ 0,5 cada una. Total ≈ 14 unidades, contra unas 30–32 de la F3 (26 tareas, varias con 1 o 2 rondas de fixes).
- **Horas de reloj:** la F3 llevó entre 1 y 2 días de sesión. Con la misma política de reviews, la F4 cuesta alrededor de **45–50 % de eso: entre 7 y 14 horas de reloj**, repartidas en una jornada larga o dos medias.
- **Qué mueve el rango:**
  - para arriba: T1, si alguna acción dependía de la RLS por rol sin chequeo en el código, o si alguna RPC no puede quedar en la lista de excepción; rondas de fixes en las reviews opus de T1 y T3; la revisión visual de T11, si el usuario pide ajustes de diseño (es la parte menos acotada); `db:reset` + `test:db` (alrededor de 1049 tests) en cada gate;
  - para abajo: si el usuario acepta las decisiones abiertas tal como están y la revisión visual no trae cambios.

## Decisiones abiertas para el usuario

1. **Logos de TGG:** se suben a mano desde Ajustes → Marca apenas se despliega (propuesto), en lugar de escribir un script de carga. Entre el deploy y la carga, TGG se ve unos minutos con el isotipo neutro.
2. **SVG para logos de ONG:** prohibido en la F4 (riesgo de XSS en un bucket público); solo PNG, WebP o JPEG de hasta 512 KB.
3. **Logos de MiONG:** si P8 (SVG) no llega antes de la T10, se usan los PNG de `~/Desktop/MiONG-logo/`.
