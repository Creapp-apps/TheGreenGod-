# MiONG — Fase 0 (preparación y spikes) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar listo el terreno para el multi-tenant: base local reproducible con las 25 migraciones aplicando limpias, tipos regenerados, guardia de aislamiento corriendo en CI, y los spikes que deciden el diseño de las fases siguientes, cada uno con conclusión escrita.

**Architecture:** Supabase local (CLI + Docker) como base de pruebas real. Un segundo proyecto de vitest (`test:db`) corre contra esa base y contiene la **guardia de completitud** (§12.2 de la spec) con una línea base de brechas conocidas que solo puede achicarse. Los spikes son scripts descartables en `spikes/` más un informe en `docs/superpowers/spikes/`. No se toca código de producto ni la base de producción.

**Tech Stack:** Next.js 16.4, pnpm, vitest, Supabase CLI + Postgres 17 local, `pg`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§12, §13 Fase 0, §6.3, §10.1, §8.6, §21). Esta es la Fase 0; las Fases 1–7 tendrán su propio plan, escrito cuando cierre la anterior.

## Global Constraints

- Una fase por vez; no se empieza la siguiente sin criterios de salida y suite de aislamiento en verde (spec §18.1).
- Nunca operar contra la base de producción; todo contra Supabase local (spec §18.4).
- Texto visible nuevo en español rioplatense (es-AR) (spec §18.6).
- Commits pequeños con la suite verde; mensajes terminan con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- `AGENTS.md`: este Next.js tiene cambios incompatibles; leer `node_modules/next/dist/docs/` antes de escribir código de `proxy`/rewrites.
- Gestor de paquetes: pnpm. Tests actuales: 1145 en 102 archivos, deben seguir verdes.
- Estado de partida: rama `feat/agenda-fluida`; hay trabajo móvil sin commitear.

## Review Focus

1. **Migraciones no aplican en base vacía** (orden, dependencias entre `0011_grants` y tablas posteriores, funciones definidas dos veces): el resultado esperado es un fallo con el nombre de la migración, no un error genérico (Task 2).
2. **La guardia no ve objetos fuera de `public`** (vistas, tablas particionadas, `storage.objects`): debe contarlos o declararlos explícitamente excluidos (Task 4).
3. **Falso verde de la guardia** por línea base desactualizada: una brecha ya cerrada que sigue en la línea base debe hacer fallar (Task 4).
4. **Docker apagado o puerto ocupado** en la máquina del desarrollador/CI: mensaje claro, no un timeout mudo (Task 2 y 5).
5. **Spike sin conclusión**: un informe sin la sección `Decisión` no cuenta como entregado (Task 6).

---

## File Structure

- `supabase/config.toml` (nuevo, generado por `supabase init`): configuración local.
- `vitest.db.config.ts` (nuevo): proyecto de pruebas de base, incluye `supabase/tests/**/*.db.test.ts`.
- `supabase/tests/isolation/db.ts` (nuevo): conexión `pg` a la base local.
- `supabase/tests/isolation/guard.ts` (nuevo): `collectIsolationGaps`.
- `supabase/tests/isolation/guard.db.test.ts` (nuevo): la guardia y su prueba de detección.
- `supabase/tests/isolation/gaps.baseline.json` (nuevo): brechas conocidas.
- `.github/workflows/ci.yml` (nuevo).
- `scripts/backup-local.sh` y `docs/runbooks/backup-restore.md` (nuevos): respaldo interino (plan Free).
- `spikes/*` y `docs/superpowers/spikes/*.md` (nuevos): spikes S1–S6 e informe final.
- `package.json`: scripts `db:start`, `db:reset`, `db:types`, `test:db`; devDependencies `supabase`, `pg`, `@types/pg`.

---

### Task 1: Punto de control del trabajo pendiente

**Files:**
- Modify: ninguno (solo git).

**Interfaces:**
- Produces: rama `feat/miong-fase-0` creada desde un commit limpio que contiene el trabajo móvil y la spec.

- [ ] **Step 1: Verificar que la suite actual está verde**

Run: `pnpm exec tsc --noEmit -p . && pnpm lint && pnpm test`
Expected: sin errores de tipos, `0 errors` en lint, `Tests 1145 passed`.

- [ ] **Step 2: Commitear el trabajo móvil y la spec en dos commits separados**

Commit 1 `feat(mobile): kit UI móvil, rueda selectora (admin y sitio público), formularios y tablas como tarjetas` con todo lo de `src/` y `next.config.ts`. Commit 2 `docs(miong): spec multi-tenant y plan de la Fase 0` con `docs/superpowers/`. No incluir `.env*`.

- [ ] **Step 3: Crear la rama de trabajo**

Run: `git switch -c feat/miong-fase-0`
Expected: `git status --short` vacío.

---

### Task 2: Supabase local con las 25 migraciones aplicando limpias

**Files:**
- Create: `supabase/config.toml` (vía CLI)
- Modify: `package.json` (scripts y devDependency `supabase`)
- Modify (solo si hace falta): migraciones `supabase/migrations/00NN_*.sql` que fallen en base vacía

**Interfaces:**
- Produces: `pnpm db:start`, `pnpm db:reset` (aplica todas las migraciones desde cero), base en `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

- [ ] **Step 1: Confirmar que Docker responde**

Run: `docker info --format '{{.ServerVersion}}'`
Expected: imprime una versión en menos de 10 s. Si no, abrir Docker Desktop y reintentar; sin esto no se sigue.

- [ ] **Step 2: Agregar la CLI y los scripts**

Instalar `supabase` como devDependency con pnpm. Scripts: `db:start` = `supabase start`, `db:reset` = `supabase db reset`, `db:stop` = `supabase stop`. Correr `pnpm exec supabase init` (sin generar archivos de VS Code).

- [ ] **Step 3: Aplicar las migraciones desde cero**

Run: `pnpm db:start && pnpm db:reset`
Expected: termina sin error y lista `Applying migration 0001…0025`. Si falla una, anotar cuál y el error exacto.

- [ ] **Step 4: Corregir solo lo necesario**

Para cada migración que falle en base vacía, el arreglo mínimo (orden, `if not exists`, dependencia) en una migración **nueva** `0026_fix_<tema>.sql` si la original ya corre en producción; editar la original solo si nunca se aplicó. Dejar constancia en el informe de la Task 7 de qué migraciones se tocaron y por qué.

- [ ] **Step 5: Verificar esquema**

Run: `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -Atc "select count(*) from pg_tables where schemaname='public'"`
Expected: `29` (las tablas listadas en la spec §3.2); si el número difiere, listar la diferencia.

- [ ] **Step 6: Commit**

`git add supabase package.json pnpm-lock.yaml` y commit `chore(db): supabase local y migraciones validadas en base vacía`.

---

### Task 3: Tipos de la base regenerados

**Files:**
- Modify: `src/types/database.types.ts`
- Modify: `package.json` (script `db:types`)

**Interfaces:**
- Produces: `pnpm db:types` reescribe `src/types/database.types.ts` desde la base local.

- [ ] **Step 1: Script**

`db:types` = `supabase gen types typescript --local > src/types/database.types.ts`.

- [ ] **Step 2: Regenerar y comparar**

Run: `pnpm db:types && git diff --stat src/types/database.types.ts`
Expected: diff acotado. Si el diff toca tablas o columnas que el código usa, listar cada una en el informe: significa que los tipos viejos estaban desfasados de las migraciones.

- [ ] **Step 3: Verificar que el código sigue compilando y los tests pasan**

Run: `pnpm exec tsc --noEmit -p . && pnpm test`
Expected: verde. Arreglar los errores de tipos que aparezcan (son hallazgos reales) en el mismo commit.

- [ ] **Step 4: Commit** `chore(db): regenerar database.types desde la base local`.

---

### Task 4: Guardia de completitud de aislamiento (§12.2) con línea base

**Files:**
- Create: `vitest.db.config.ts`, `supabase/tests/isolation/db.ts`, `supabase/tests/isolation/guard.ts`, `supabase/tests/isolation/guard.db.test.ts`, `supabase/tests/isolation/gaps.baseline.json`
- Modify: `package.json` (script `test:db`; devDependencies `pg`, `@types/pg`)

**Interfaces:**
- Produces (en `guard.ts`):
  - `type GapKind = "no_tenant_id" | "rls_not_enabled" | "rls_not_forced" | "no_isolation_policy" | "permissive_open_policy" | "definer_no_search_path" | "definer_takes_tenant_param" | "bucket_no_prefix_policy" | "anon_privilege"`
  - `type Gap = { kind: GapKind; object: string }`
  - `function gapKey(g: Gap): string` → `"<kind>:<object>"`
  - `function collectIsolationGaps(db: import("pg").Client): Promise<Gap[]>`
- Produces: `getDb(): Promise<import("pg").Client>` en `db.ts`, lee `TEST_DATABASE_URL` o usa la URL local por defecto.
- Spec: tablas de plataforma exceptuadas = las de §5.1 que no llevan `tenant_id` (`tenants`, `platform_admins`, `plans`, `platform_audit_log`); lista explícita en `guard.ts` como `PLATFORM_TABLES`, vacía por ahora porque aún no existen.

- [ ] **Step 1: Configurar el proyecto de pruebas de base**

`vitest.db.config.ts`: `include: ["supabase/tests/**/*.db.test.ts"]`, `environment: "node"`, `testTimeout: 30000`, mismo alias `@`. Script `test:db` = `vitest run -c vitest.db.config.ts`.

- [ ] **Step 2: Escribir el test que prueba la detección**

En `guard.db.test.ts`, test `detecta una tabla nueva sin tenant_id ni RLS`: dentro de una transacción crear `public.zz_guard_probe(id uuid)`, llamar `collectIsolationGaps`, esperar que contenga `{kind:"no_tenant_id", object:"public.zz_guard_probe"}` y `{kind:"rls_not_enabled", object:"public.zz_guard_probe"}`, y hacer `rollback`. Otro test `detecta una política permisiva abierta`: tabla probe con RLS activada y `create policy p on public.zz_guard_probe using (true)`; esperar `permissive_open_policy`. Otro `no reporta una tabla correcta`: probe con `tenant_id uuid`, RLS enabled+forced y política `tenant_isolation` restrictiva; esperar cero brechas para ese objeto.

- [ ] **Step 3: Verlo fallar**

Run: `pnpm test:db`
Expected: FAIL con "collectIsolationGaps is not a function" (o módulo inexistente).

- [ ] **Step 4: Implementar `collectIsolationGaps`**

Consultar el catálogo: tablas `relkind in ('r','p')` de `public` (excluye `PLATFORM_TABLES`); columna `tenant_id`; `relrowsecurity`/`relforcerowsecurity`; en `pg_policies` una política llamada `tenant_isolation` con `permissive = 'RESTRICTIVE'`; políticas permisivas cuya `qual` sea `true` o nula sobre tabla de tenant; funciones `prosecdef` de `public` sin `search_path` en `proconfig` o con un argumento llamado `tenant_id`; buckets de `storage.buckets` sin ninguna política en `storage.objects` que mencione `foldername`; privilegios de `anon` o `PUBLIC` en `information_schema.role_table_grants` y `routine_privileges` sobre `public`. Cada hallazgo es un `Gap`.

- [ ] **Step 5: Verlo pasar y registrar la línea base**

Run: `pnpm test:db`
Expected: los tests de detección pasan. Luego generar `gaps.baseline.json` con las claves `gapKey` de la base real (un arreglo ordenado de strings) mediante un script de una vez; se espera una lista larga (todas las tablas sin `tenant_id`).

- [ ] **Step 6: Test "la línea base solo se achica"**

`guard.db.test.ts` suma `no aparecen brechas nuevas` (brechas actuales ⊆ línea base; el mensaje de fallo lista las nuevas) y `la línea base no tiene brechas ya cerradas` (línea base ⊆ brechas actuales; el mensaje lista las que hay que borrar). Correr `pnpm test:db` → PASS.

- [ ] **Step 7: Commit** `test(aislamiento): guardia de completitud con línea base de brechas`.

---

### Task 5: CI con Supabase local y la suite de aislamiento

**Files:**
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: jobs `app` (tsc, lint, vitest) y `db` (supabase start, db reset, `test:db`); ambos obligatorios en PR.

- [ ] **Step 1: Escribir el workflow**

Disparadores: `pull_request` y `push` a `main`. Job `app`: checkout, pnpm (versión del `packageManager`), Node LTS con caché de pnpm, `pnpm install --frozen-lockfile`, `pnpm exec tsc --noEmit -p .`, `pnpm lint`, `pnpm test`. Job `db`: checkout, pnpm, install, `supabase/setup-cli`, `supabase start`, `pnpm db:reset`, `pnpm test:db`; en `always()` hacer `supabase stop`. Sin secretos.

- [ ] **Step 2: Validar la sintaxis**

Run: `pnpm dlx actionlint .github/workflows/ci.yml`
Expected: sin salida (sin errores).

- [ ] **Step 3: Documentar la protección de rama**

Agregar al informe de la Task 7 la instrucción para el responsable: marcar `app` y `db` como checks requeridos en GitHub (no se puede hacer desde el repo).

- [ ] **Step 4: Commit** `ci: tsc, lint, vitest y guardia de aislamiento contra supabase local`.

---

### Task 6: Spikes S1–S6 con conclusión escrita

**Files:**
- Create: `spikes/s1-tenant-service-jwt/`, `spikes/s2-access-token-hook/`, `spikes/s3-cifrado/`, `spikes/s4-dominios-vercel/`, `spikes/s5-proxy-subdominios/` (scripts descartables)
- Create: `docs/superpowers/spikes/S1.md` … `S6.md`

**Interfaces:**
- Cada informe tiene exactamente las secciones `## Pregunta`, `## Cómo se probó`, `## Resultado` y `## Decisión`. La sección `Decisión` nombra la opción elegida y qué cambia en la spec.
- Los scripts de `spikes/` no se importan desde `src/` ni se despliegan.

Cada spike se hace en un commit propio `spike(sN): <tema>`.

- [ ] **S1 — JWT con rol `tenant_service` (spec §6.3).** Pregunta: ¿se puede emitir desde el servidor un JWT de ≤ 60 s con `role = tenant_service` y claim `tenant_id`, y que PostgREST lo aplique contra una política `tenant_isolation`? Prueba: crear el rol `tenant_service` (sin `bypassrls`), una tabla con RLS restrictiva, firmar el JWT con el secreto local, consultar por PostgREST como ONG A y ONG B. Resultado esperado a registrar: ¿el rol se aplica?, ¿qué secreto de firma exige (el legado o claves asimétricas)?, ¿disponible en plan Free? **Decisión ya fijada por el responsable:** si no es viable, se usa el plan B obligatorio (envoltorio que inyecta el filtro de ONG, spec §20 Q-B); el informe elige A o B y detalla el diseño de `getTenantDb`.
- [ ] **S2 — Custom Access Token Hook.** Pregunta: ¿se puede copiar `app_metadata.tenant_id` al JWT con el hook, en local y en el plan Free? Prueba: función SQL de hook habilitada en `supabase/config.toml`, iniciar sesión con un usuario con `app_metadata`, decodificar el token y verificar el claim; verificar que el cliente no puede modificarlo (`updateUser` con `data`). Decisión: hook o alternativa.
- [ ] **S3 — Cifrado de credenciales (spec §10.1).** Pregunta: AES-256-GCM en la aplicación vs. Supabase Vault. Prueba: cifrar y descifrar un secreto con `node:crypto` y rotación por `key_version`; probar Vault en local y anotar disponibilidad en Free y cómo se auditan los accesos. Decisión: el más simple de auditar.
- [ ] **S4 — Dominios en Vercel (spec §8.6, §21 P7).** Pregunta: ¿se puede agregar y verificar un dominio de cliente por API, y cubrir `*.miong.com.ar` con un certificado comodín? Prueba: leer la documentación vigente y usar las herramientas de Vercel disponibles en modo solo lectura; **no** modificar el DNS ni agregar dominios reales (el cambio de DNS de The Green God está fuera de esta jornada). Decisión: flujo de alta/verificación y requisitos de DNS comodín.
- [ ] **S5 — `proxy` y subdominios en Next 16.** Pregunta: ¿cómo resolver la ONG por `Host` en `proxy.ts` y pasarla firmada al resto del request? Primero leer `node_modules/next/dist/docs/` sobre `proxy`, rewrites y headers. Prueba: app mínima en `spikes/s5-proxy-subdominios/` que resuelve `a.localhost:3111` y `b.localhost:3111` a distintos contenidos, descarta cualquier `x-tenant-*` entrante, firma el header con HMAC y lo verifica en un Server Component; probar también que la caché de React por request no mezcla ONG. Decisión: estructura de carpetas de `app/` para la ONG.
- [ ] **S6 — Supabase Free: límites y respaldos (spec §21 P9).** Pregunta: qué incluye hoy el plan Free (copias de seguridad, pausa por inactividad, tope de base y storage, conexiones) y qué falta para datos de salud. Prueba: consultar la documentación vigente de Supabase y el panel del proyecto (el responsable debe compartir la captura de la página de plan/backups, no credenciales). Decisión: el momento exacto de pasar a Pro y si hace falta el respaldo interino de la Task 8 desde ya.

---

### Task 7: Informe de salida de la Fase 0

**Files:**
- Create: `docs/superpowers/spikes/FASE-0-INFORME.md`

**Interfaces:**
- Consumes: informes S1–S6, resultados de las Tasks 2–5.
- Produces: criterios de salida de la spec §13 Fase 0 marcados uno por uno.

- [ ] **Step 1: Redactar el informe** con: migraciones que se tocaron y por qué (Task 2); diferencias de tipos (Task 3); cantidad de brechas en la línea base por tipo (Task 4); instrucción de checks requeridos (Task 5); decisión de cada spike en una línea; plan A/B de §6.3; riesgos nuevos hallados.
- [ ] **Step 2: Checklist de salida**, cada ítem con evidencia (comando y salida): migraciones limpias; guardia corriendo en CI; spikes con decisión; informe revisado por el responsable.
- [ ] **Step 3: Commit** `docs(miong): informe de salida de la fase 0`.

---

### Task 8: Respaldo interino y restauración ensayada (plan Free)

**Files:**
- Create: `scripts/backup-local.sh`, `docs/runbooks/backup-restore.md`

**Interfaces:**
- Produces: `scripts/backup-local.sh <DATABASE_URL> <DEST_DIR>` genera `pg_dump` en formato personalizado con fecha y un `.sha256`; el runbook describe la restauración a una base vacía y su verificación por conteo de filas por tabla.

- [ ] **Step 1: Escribir el script** (falla con mensaje claro si falta `pg_dump` o el destino; no imprime la contraseña de la URL).
- [ ] **Step 2: Ensayar contra la base local de la Task 2**: respaldar, restaurar en una base nueva y comparar conteos por tabla. Expected: conteos idénticos en las 29 tablas.
- [ ] **Step 3: Runbook** con los pasos, dónde guardar el respaldo cifrado (el destino lo define el responsable) y la regla: sin respaldo automático de Supabase, no hay datos reales de salud.
- [ ] **Step 4: Commit** `chore(ops): respaldo interino y restauración ensayada`.

---

## Self-review

- **Cobertura de §13 Fase 0:** (1) commit del trabajo móvil → Task 1; (2) `supabase init`, migraciones limpias, tipos → Tasks 2–3; (3) guardia en ejecución → Task 4, CI → Task 5; (4) spikes (JWT, hook, cifrado, dominios Vercel, proxy y rewrites; cookies por ONG quedaron fuera porque P7 descartó el modo ruta) → Task 6; salida con informe → Task 7. Respaldo interino de P9 → Task 8.
- **Consistencia de tipos:** `Gap`, `GapKind`, `gapKey`, `collectIsolationGaps`, `getDb` definidos en Task 4 y no usados con otro nombre.
- **Proporción:** el plan es más corto que la spec; los pasos de spike definen pregunta, prueba y forma del informe sin escribir el código.
