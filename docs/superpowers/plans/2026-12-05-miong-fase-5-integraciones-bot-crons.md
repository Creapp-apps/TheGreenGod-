# MiONG Fase 5 — Integraciones, bot y crons por ONG — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada ONG use sus propias credenciales de Meta (cifradas en `tenant_integrations`), con webhook por `webhookKey`, bot y NLU medidos por ONG, crons en fan-out aislado y límites de uso aplicados, y que el código ya no lea ninguna variable de entorno de Meta.

**Architecture:** Las credenciales viven en una tabla de plataforma (solo `service_role`, sin acceso de `tenant_service`) cifradas con AES-256-GCM en la aplicación; un módulo `src/lib/integrations/` las descifra solo al usarlas y las entrega como `MetaCreds`. Todo envío pasa por wrappers por ONG que resuelven credenciales, aplican límites y miden uso. El webhook y los crons reciben la ONG del servidor (`webhookKey` o lista de ONG activas), nunca del input. La ruta vieja `/api/webhooks/meta` queda como cuña que resuelve la integración de TGG desde la base, para que el cutover no corte mensajes.

**Tech Stack:** Next.js (versión con cambios de ruptura: leer `node_modules/next/dist/docs/` antes de tocar rutas), Supabase/Postgres local, `node:crypto`, Vitest, `ai` (AI Gateway), scripts `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§10, §11.2, §12.7, §13 Fase 5, §14 paso 9). Entradas: `docs/superpowers/CHECKPOINT-miong.md` y `docs/superpowers/spikes/FASE-4-INFORME.md` (diferidos de la F5), `docs/superpowers/spikes/S3.md` (cifrado).

## Decisiones del usuario que fijan este plan (2026-12-05)

- **App de Meta propia por ONG** (P4): cada ONG carga su `app_secret`, `verify_token`, token de Graph y sus identificadores. No hay app compartida de MiONG.
- **Cutover de TGG:** el código y el script de migración quedan en la F5; la conmutación real contra Meta la ejecuta el usuario al desplegar, con ambas URLs de webhook activas un tiempo. La F5 no aplica nada al hospedado.

## Global Constraints

- `tenant_id` nunca viene de body, query, header ni cookie: solo de la sesión (`requirePermission`), del `webhookKey` resuelto en el servidor o de `listActiveTenantIds`.
- Secretos: AES-256-GCM, AAD `"<tenant_id>|<provider>"`, formato `bytea` `iv(12) | tag(16) | ciphertext`, claves `INTEGRATIONS_KEK_<n>` y `key_version` por fila. Nunca al navegador, nunca a logs; la UI muestra solo conectado/desconectado y los últimos 4 caracteres.
- Webhook: firma `x-hub-signature-256` con el secreto de **esa** ONG (tiempo constante); `page_id`/`phone_number_id`/`ig_user_id` del payload deben coincidir con `public_identifiers`; si no, se descarta y se registra sin PII. Responde 200 salvo firma inválida (401); `webhookKey` inexistente, de ONG no activa o sin integración conectada → 404.
- Datos de ONG solo por `getTenantDb`/`getTenantStorage`. El cliente de plataforma solo en archivos de `PLATFORM_DB_ALLOWLIST` (`src/lib/platform/allowlist.ts`, verificado por AST); cada archivo nuevo que lo use se suma ahí con su motivo.
- Variables de plataforma que quedan: `INTEGRATIONS_KEK_<n>`, `INTEGRATIONS_KEK_CURRENT`, `AI_GATEWAY_API_KEY`, `CRON_SECRET`, `RATE_LIMIT_PEPPER`. Desaparecen `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `WHATSAPP_CHAT_NUMBER`, `IG_POLLING` del código.
- Migraciones desde `0046`, cada una con su bloque `rollback-00NN` en `docs/runbooks/tenancy-rollback.md`. La matriz de `tenant_service` solo se cambia regenerando con `scripts/gen-tenant-service-trim.ts` (no a mano). Esta fase no necesita permisos nuevos de `tenant_service`: las tablas nuevas son de plataforma.
- Textos de interfaz en es-AR. Documentos persistidos en prosa normal. Commits terminan con las líneas de atribución vigentes. No hay push ni PR en esta fase.
- Política de costo: opus con review completa en T1 (cifrado), T2 (migración y aislamiento) y T6 (webhook por ONG); sonnet con una review por grupo en el resto (grupos: A = T3+T4, B = T5+T7, C = T8+T9, D = T10+T11); T12 y T13 sin review propia; review final de rama con opus y una sola ola de fixes.

## Review Focus

Entradas o condiciones que la spec implica y ninguna tarea cubriría sola; cada línea tiene su test en la tarea indicada.

1. `webhookKey` de una ONG suspendida o cancelada: 404 idéntico al de una clave inexistente, sin 403 que revele que existe (T6).
2. Payload de WhatsApp con dos `entry`, uno de A y otro de B, enviado a la URL de A: se descarta entero, no se procesa el de A (T6).
3. Secreto cifrado de A copiado a la fila de B no descifra; versión de clave inexistente da un error claro que no incluye bytes ni claves (T1, T13).
4. Cron con una ONG que lanza, otra que cuelga, una suspendida y una sin integración conectada: las demás procesan y la respuesta no trae credenciales ni PII (T8, T9).
5. Guardar en Ajustes con un campo secreto vacío conserva el secreto guardado (no lo borra) y el valor viejo no se usa después de guardar aunque haya caché en proceso (T3, T10).
6. Tope duro de mensajes o de NLU alcanzado: el bot degrada (sin NLU, sin envío) en vez de fallar con 500 o reintentar sin fin (T4, T7).

---

## Estructura de archivos

| Archivo | Responsabilidad |
|---|---|
| `src/lib/crypto/integration-secrets.ts` | Cifrado/descifrado AES-256-GCM, versiones de clave, re-cifrado |
| `supabase/migrations/0046_tenant_integrations.sql` | Tabla de plataforma `tenant_integrations` |
| `supabase/migrations/0047_usage_and_limits.sql` | `tenant_usage_daily`, `tenant_limits`, RPC `usage_bump` |
| `src/lib/integrations/service.ts` | Alta, lectura, baja, rotación de `webhookKey`, estado, caché de proceso |
| `src/lib/integrations/meta.ts` | `MetaCreds`, `getMetaCreds(tenantId)`, `matchesIdentifiers(payload, publicIds)` |
| `src/lib/usage/usage.ts` | `bumpUsage`, `getUsageSummary`, `getLimits`; niveles `ok`/`soft`/`hard` |
| `src/lib/meta/send-for-tenant.ts` | `sendTextForTenant`, `sendMessageForTenant` (credenciales + límite + medición + estado) |
| `src/lib/meta/{send,verify,ig-profile,instagram-poll,receive}.ts` | Reciben `MetaCreds` explícitas; `config.ts` y `tenant.ts` se borran |
| `src/lib/meta/webhook.ts` | `handleMetaGet`, `handleMetaPost` compartidos por la ruta nueva y la cuña |
| `src/app/api/webhooks/meta/[webhookKey]/route.ts` | Webhook por ONG |
| `src/app/api/webhooks/meta/route.ts` | Cuña legada de TGG (única que nombra `LEGACY_INTEGRATION_TENANT_ID`) |
| `src/lib/cron/fanout.ts` | `runFanout`: ONG activas, aislamiento, presupuesto de tiempo |
| `src/app/api/cron/{limpiar-borradores,inactividad,instagram-sync}/route.ts` | Crons en fan-out |
| `src/app/admin/ajustes/integraciones/*`, `src/components/admin/ajustes/integraciones-form.tsx` | Ajustes → Integraciones |
| `scripts/migrate-tgg-integration.ts`, `scripts/rotate-integrations-kek.ts` | Cutover de TGG y rotación de clave |
| `docs/runbooks/integraciones-meta.md`, `docs/runbooks/limite-ong-por-minuto.md` | Operación, cutover, límite de ONG por minuto |

---

### Task 1: Cifrado de credenciales (opus, review completa)

**Files:**
- Create: `src/lib/crypto/integration-secrets.ts`, `src/lib/crypto/integration-secrets.test.ts`

**Interfaces:**
- Produces:
  - `type IntegrationProvider = "meta" | "mercadopago" | "whatsapp" | "instagram"`
  - `type SecretPayload = Record<string, string>`
  - `currentKeyVersion(): number` — lee `INTEGRATIONS_KEK_CURRENT`; si falta, la mayor `INTEGRATIONS_KEK_<n>` definida; sin ninguna lanza `Error("integrations_kek_missing")`.
  - `encryptSecrets(tenantId: string, provider: IntegrationProvider, secrets: SecretPayload): { bytes: Buffer; keyVersion: number }`
  - `decryptSecrets(tenantId: string, provider: IntegrationProvider, bytes: Buffer, keyVersion: number): SecretPayload`
  - `reencryptSecrets(tenantId, provider, bytes, fromVersion): { bytes: Buffer; keyVersion: number }`
  - `last4(value: string): string`
  - `toPgBytea(b: Buffer): string` (`\x…` hex) y `fromPgBytea(v: string): Buffer` para el transporte por PostgREST.

- [ ] **Step 1: Tests (fallan).** `integration-secrets.test.ts` con `vi.stubEnv` de `INTEGRATIONS_KEK_1` y `_2` (32 bytes en base64):
  - `roundtrip: decryptSecrets devuelve el mismo objeto` y `bytes.length >= 28` con layout `iv(12)|tag(16)|ct`.
  - `AAD: descifrar con el tenantId de otra ONG lanza` y `con otro provider lanza`.
  - `un bit alterado lanza` (en `ct`, en `tag`, en `iv`).
  - `dos cifrados del mismo valor dan bytes distintos` (iv aleatorio).
  - `rotación: reencryptSecrets pasa de versión 1 a 2 y el resultado descifra con versión 2`.
  - `versión inexistente lanza integrations_kek_missing_<n>` y `el mensaje no contiene la clave ni el texto plano`.
  - `KEK de largo distinto de 32 bytes lanza integrations_kek_invalid`.
  - `last4("abcdef1234") === "1234"` y `last4("ab") === "ab"`.
  - `toPgBytea/fromPgBytea roundtrip`.
- [ ] **Step 2: Correr y ver el fallo.** `pnpm exec vitest run src/lib/crypto/integration-secrets.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3: Implementar** con `node:crypto` (`aes-256-gcm`, iv de 12 bytes, tag de 16, `setAAD(Buffer.from(`${tenantId}|${provider}`))`, payload serializado como JSON UTF-8). Archivo con `import "server-only"`. Los errores nunca interpolan claves ni datos.
- [ ] **Step 4: Correr.** Mismo comando → PASS; `pnpm exec tsc --noEmit` → 0 errores.
- [ ] **Step 5: Commit** `feat(integraciones): cifrado AES-256-GCM de credenciales por ONG`.

---

### Task 2: Migración 0046 `tenant_integrations` y guardias de aislamiento (opus, review completa)

**Files:**
- Create: `supabase/migrations/0046_tenant_integrations.sql`, `supabase/tests/isolation/integrations.db.test.ts`
- Modify: `src/lib/tenant/db.ts` (agregar `"tenant_integrations"` a `NotTenantDb`), tipos generados de Supabase (regenerar con el comando del repo), `docs/runbooks/tenancy-rollback.md` (bloque `rollback-0046`), `supabase/tests/isolation/app-inventory.ts` y el guardián de completitud si lista tablas, `scripts/verify-tenant-migration.sql` (la tabla existe, RLS forzada y sin acceso de `tenant_service`/`authenticated`/`anon`).

**Interfaces:**
- Produces: tabla `public.tenant_integrations(id uuid pk default gen_random_uuid(), tenant_id uuid not null references tenants(id), provider text not null check in ('meta','mercadopago','whatsapp','instagram'), webhook_key text not null unique default encode(gen_random_bytes(24),'hex'), public_identifiers jsonb not null default '{}', secrets_encrypted bytea, key_version int, status text not null default 'disconnected' check in ('connected','disconnected','error'), last_ok_at, last_error_at, last_polled_at timestamptz, created_at, updated_at timestamptz)` con `unique (tenant_id, provider)` e índices únicos parciales globales sobre `(provider, public_identifiers->>'phone_number_id')`, `(provider, public_identifiers->>'page_id')`, `(provider, public_identifiers->>'ig_user_id')` donde no sean nulos.

- [ ] **Step 1: Tests de base (fallan)** en `integrations.db.test.ts`, con el arnés de aislamiento existente:
  - `anon, authenticated y tenant_service no pueden select/insert/update/delete` (permission denied o 0 filas según el patrón de `tenant_domains`).
  - `service_role inserta y lee`.
  - `dos ONG no pueden registrar el mismo phone_number_id` (violación de unicidad) y `la misma ONG sí puede cambiarlo`.
  - `unique (tenant_id, provider)`: segundo insert falla.
  - `forbid_tenant_change`: cambiar `tenant_id` falla.
  - `webhook_key` por defecto tiene 48 caracteres hex y es único.
  - `RLS está activada y forzada` (consulta a `pg_class`).
  - El test de completitud de tablas falla si `tenant_integrations` no está clasificada (se suma a la lista de tablas de plataforma).
- [ ] **Step 2: Correr `pnpm db:reset && pnpm exec vitest run --config <el de test:db> supabase/tests/isolation/integrations.db.test.ts`** → FAIL.
- [ ] **Step 3: Escribir la migración** con el patrón de `tenant_domains` (0038): RLS `enable` y `force`, sin políticas para roles de ONG, `revoke all … from anon, authenticated, tenant_service, public`, `grant all … to service_role`, triggers `forbid_tenant_change` y `touch_updated_at`. Agregar `rollback-0046` (drop de la tabla) al runbook y al script `scripts/rollback-tenancy-rehearsal.sh`.
- [ ] **Step 4: Regenerar tipos, sumar a `NotTenantDb`, correr** `pnpm db:reset && pnpm test:db` (los archivos tocados), `pnpm exec tsc --noEmit` → PASS.
- [ ] **Step 5: Commit** `feat(integraciones): migración 0046 tenant_integrations (tabla de plataforma)`.

---

### Task 3: Servicio de integraciones y credenciales de Meta (grupo A)

**Files:**
- Create: `src/lib/integrations/service.ts`, `src/lib/integrations/meta.ts`, `src/lib/integrations/service.test.ts`, `src/lib/integrations/meta.test.ts`, `supabase/tests/isolation/integrations-service.db.test.ts`
- Modify: `src/lib/platform/allowlist.ts` (entrada para `src/lib/integrations/service.ts`: "tenant_integrations es tabla de plataforma; cada operación filtra por el tenantId recibido; devuelve secretos descifrados solo a módulos de servidor; no exporta el cliente crudo")

**Interfaces:**
- Consumes: Task 1 (`encryptSecrets`, `decryptSecrets`, `toPgBytea`, `fromPgBytea`), Task 2 (tabla), `createPlatformClient()` de `src/lib/platform/db.ts`.
- Produces (`service.ts`):
  - `type IntegrationRow = { id: string; tenantId: string; provider: IntegrationProvider; webhookKey: string; publicIdentifiers: Record<string, string>; status: "connected"|"disconnected"|"error"; hasSecrets: boolean; secretHints: Record<string, string>; lastOkAt: string|null; lastErrorAt: string|null; lastPolledAt: string|null }` (`secretHints` = últimos 4 de cada secreto; sin secretos).
  - `getIntegration(tenantId: string, provider: IntegrationProvider): Promise<IntegrationRow | null>`
  - `getIntegrationSecrets(tenantId: string, provider: IntegrationProvider): Promise<{ row: IntegrationRow; secrets: SecretPayload } | null>` — descifra; caché de proceso de 15 s por `(tenantId, provider)`.
  - `findByWebhookKey(webhookKey: string): Promise<{ row: IntegrationRow; secrets: SecretPayload } | null>` — devuelve `null` si la ONG no está `active` o la integración no está `connected` (mismo resultado que clave inexistente).
  - `saveIntegration(tenantId, provider, input: { publicIdentifiers: Record<string,string>; secrets: Partial<SecretPayload> }): Promise<IntegrationRow>` — secretos ausentes o `""` conservan el valor guardado (mezcla con el descifrado actual); crea la fila con `webhook_key` por defecto; deja `status = 'connected'` solo si están todos los secretos requeridos del proveedor (`meta`: `appSecret`, `verifyToken`, `graphToken`).
  - `disconnectIntegration(tenantId, provider): Promise<void>` — borra `secrets_encrypted`, `status = 'disconnected'`, conserva `webhook_key`.
  - `rotateWebhookKey(tenantId, provider): Promise<string>`
  - `markIntegrationOk(tenantId, provider)`, `markIntegrationError(tenantId, provider)`, `markPolled(tenantId, provider)`.
  - `invalidateIntegrationCache(tenantId?: string): void`
  - `listActiveMetaTenants(opts: { requireIg?: boolean; limit?: number }): Promise<Array<{ tenantId: string; publicIdentifiers: Record<string,string> }>>` — ONG `active` con integración `meta` `connected`, ordenadas por `last_polled_at` nulos primero.
- Produces (`meta.ts`):
  - `type MetaCreds = { appSecret: string; verifyToken: string; graphToken: string; phoneNumberId?: string; igUserId?: string; pageId?: string; wabaId?: string }`
  - `getMetaCreds(tenantId: string): Promise<MetaCreds | null>`
  - `matchesIdentifiers(payload: unknown, ids: Record<string,string>): boolean` — WhatsApp: **todos** los `metadata.phone_number_id` iguales a `ids.phone_number_id`; Instagram/Page: **todos** los `entry[].id` en `{ig_user_id, page_id}`; otro objeto o sin identificadores configurados → `false`.

- [ ] **Step 1: Tests unitarios (fallan).** `meta.test.ts` (migra los 8 casos de `src/lib/meta/tenant.test.ts` a `matchesIdentifiers` y suma `payload con dos entry, uno ajeno → false` y `sin phone_number_id configurado → false`). `service.test.ts` con cliente de plataforma mockeado: `saveIntegration con secreto vacío conserva el guardado`, `saveIntegration incompleta deja status disconnected`, `secretHints solo trae los últimos 4`, `el caché se invalida al guardar` (segunda lectura ve el valor nuevo), `findByWebhookKey devuelve null para ONG suspendida`.
- [ ] **Step 2: Test de base `integrations-service.db.test.ts`:** guardar para A y B; `getIntegrationSecrets(A)` no devuelve nada de B; copiar `secrets_encrypted` de A a la fila de B por SQL y comprobar que `getIntegrationSecrets(B)` lanza (AAD); `findByWebhookKey` con la clave de A devuelve A.
- [ ] **Step 3: Correr** `pnpm exec vitest run src/lib/integrations` → FAIL.
- [ ] **Step 4: Implementar** ambos módulos (`import "server-only"`); el cliente de plataforma se obtiene solo de `createPlatformClient()`. Los errores de descifrado propagan sin datos.
- [ ] **Step 5: Correr** unitarios, `pnpm test:db` del archivo nuevo, `pnpm exec vitest run src/lib/platform/allowlist.test.ts` (el AST exige la entrada) y `tsc` → PASS.
- [ ] **Step 6: Commit** `feat(integraciones): servicio de integraciones y credenciales de Meta por ONG`.

---

### Task 4: Uso y límites por ONG (grupo A)

**Files:**
- Create: `supabase/migrations/0047_usage_and_limits.sql`, `src/lib/usage/usage.ts`, `src/lib/usage/usage.test.ts`, `supabase/tests/isolation/usage.db.test.ts`
- Modify: `src/lib/tenant/db.ts` (`NotTenantDb` suma `tenant_usage_daily` y `tenant_limits`), `src/lib/platform/allowlist.ts`, tipos generados, `docs/runbooks/tenancy-rollback.md` (`rollback-0047`), `scripts/verify-tenant-migration.sql`

**Interfaces:**
- Produces (SQL): `tenant_usage_daily(tenant_id uuid references tenants, day date, metric text check in ('messages_in','messages_out','nlu_calls'), value bigint not null default 0, primary key (tenant_id, day, metric))`; `tenant_limits(tenant_id uuid primary key references tenants, messages_month bigint, nlu_month bigint, hard_block boolean not null default false, updated_at)` (nulos = sin tope); función `usage_bump(p_tenant uuid, p_metric text, p_n bigint default 1) returns table(month_total bigint, month_limit bigint, hard_block boolean)` `security definer`, ejecutable solo por `service_role`, que hace `insert … on conflict do update set value = value + p_n` sobre el día en `America/Argentina/Buenos_Aires` y devuelve el total del mes calendario, el tope de la métrica y `hard_block`. `messages_month` se compara contra `messages_out`; `nlu_month` contra `nlu_calls`; `messages_in` no tiene tope.
- Produces (TS): `type UsageMetric = "messages_in"|"messages_out"|"nlu_calls"`, `type UsageLevel = "ok"|"soft"|"hard"`, `bumpUsage(tenantId: string, metric: UsageMetric, n?: number): Promise<{ level: UsageLevel; monthTotal: number; limit: number | null }>` (`soft` desde 80 % del tope con aviso `console.warn` JSON `{event:"usage_soft_limit", tenant_id, metric}`; `hard` cuando `monthTotal > limit` **y** `hard_block`; sin tope o error de lectura → `ok`, fallando abierto con `console.error`), `getUsageSummary(tenantId): Promise<Array<{ metric: UsageMetric; monthTotal: number; limit: number | null }>>`.

- [ ] **Step 1: Tests de base (fallan):** `usage_bump` incrementa y es atómico (20 llamadas concurrentes suman 20); el total mensual no mezcla meses ni ONG; `tenant_service`, `authenticated` y `anon` no pueden ejecutar `usage_bump` ni leer las tablas; sin fila en `tenant_limits` no hay tope.
- [ ] **Step 2: Tests unitarios:** nivel `ok` bajo 80 %, `soft` a 80–100 %, `soft` sobre el tope con `hard_block=false`, `hard` sobre el tope con `hard_block=true`; fallo del RPC → `ok` con `console.error`.
- [ ] **Step 3: Correr** → FAIL. **Step 4: Implementar** migración (con `rollback-0047`) y `usage.ts`; el archivo entra a `PLATFORM_DB_ALLOWLIST` con su motivo.
- [ ] **Step 5: Correr** `pnpm db:reset && pnpm test:db` (archivos tocados), unitarios, allowlist y `tsc` → PASS.
- [ ] **Step 6: Commit** `feat(uso): medición y límites por ONG (migración 0047)`.

---

### Task 5: Capa de Meta con credenciales explícitas (grupo B)

**Files:**
- Modify: `src/lib/meta/send.ts`, `src/lib/meta/verify.ts`, `src/lib/meta/ig-profile.ts`, `src/lib/meta/instagram-poll.ts`, `src/lib/meta/receive.ts` y sus `*.test.ts`
- Create: `src/lib/meta/send-for-tenant.ts`, `src/lib/meta/send-for-tenant.test.ts`
- Delete: `src/lib/meta/config.ts`, `src/lib/meta/tenant.ts`, `src/lib/meta/tenant.test.ts` (sus casos ya viven en `integrations/meta.test.ts`)

**Interfaces:**
- Consumes: `MetaCreds`, `getMetaCreds` (Task 3), `bumpUsage` (Task 4), `markIntegrationOk/Error`.
- Produces:
  - `send.ts`: `GRAPH_VERSION`, `GRAPH_BASE` (constantes públicas movidas desde `config.ts`), `sendText(creds: MetaCreds, channel: Channel, recipientExternalId: string, text: string, signal?: AbortSignal): Promise<SendResult>`, `sendMessage(creds, channel, recipientExternalId, m: OutMessage, signal?): Promise<SendResult>`.
  - `verify.ts`: `verifySignature(raw: string, header: string | null, appSecret: string): boolean` (falla cerrado con secreto vacío).
  - `ig-profile.ts`: `fetchIgProfile(creds: MetaCreds, igsid: string): Promise<IgProfile | null>`.
  - `instagram-poll.ts`: `pollInstagram(tenantId: string, creds: MetaCreds, now?: number, signal?: AbortSignal): Promise<number>` (devuelve 0 sin `igUserId`).
  - `receive.ts`: `handleEvent(tenantId: string, creds: MetaCreds, payload: any): Promise<void>`; cuando `recordInbound` informa un mensaje nuevo suma `bumpUsage(tenantId, "messages_in")`.
  - `send-for-tenant.ts`: `type TenantSendResult = SendResult | { ok: false; error: "integration_missing" | "limit_reached" }`; `sendTextForTenant(tenantId: string, channel: Channel, recipient: string, text: string): Promise<TenantSendResult>` y `sendMessageForTenant(tenantId, channel, recipient, m: OutMessage): Promise<TenantSendResult>`: resuelven `getMetaCreds` (sin integración → `integration_missing`, sin llamar a Meta), llaman `bumpUsage(…,"messages_out")` (si `hard` → `limit_reached`, sin enviar), envían, y según el resultado llaman `markIntegrationOk`/`markIntegrationError`.

- [ ] **Step 1: Adaptar y ampliar los tests existentes (fallan):** `send-message.test.ts` pasa `creds` en vez de mockear `./config` y comprueba que la URL usa `creds.phoneNumberId` y el `Authorization` usa `creds.graphToken`; `verify.test.ts` firma con el secreto recibido y `con otro secreto → false`; `instagram-poll.test.ts` y `receive.test.ts` reciben `creds`. En `send-for-tenant.test.ts` (mocks de `getMetaCreds`, `bumpUsage`, `send`): `sin integración devuelve integration_missing y no llama a fetch`, `nivel hard devuelve limit_reached y no envía`, `envío ok marca ok`, `envío fallido marca error`, `dos ONG usan cada una su token` (dos llamadas con tenants distintos usan `Authorization` distintos).
- [ ] **Step 2: Test de guardia** `src/lib/meta/no-env.test.ts`: escanea `src/` y falla si aparece `process.env.META_`, `process.env.WHATSAPP_`, `process.env.IG_USER_ID`, `process.env.PAGE_ID` o `process.env.IG_POLLING`.
- [ ] **Step 3: Correr** `pnpm exec vitest run src/lib/meta` → FAIL.
- [ ] **Step 4: Implementar** el cambio de firmas, el wrapper por ONG y borrar `config.ts`/`tenant.ts`. Los callers de `sendMessage`/`sendText` que aún no migran (runner, confirmacion, inactividad, admin) se arreglan en T7 y T8: en esta tarea `tsc` puede fallar solo en esos archivos; dejar la lista en el reporte para que T7 y T8 la cierren, o migrarlos con el wrapper si el cambio es de una línea.
- [ ] **Step 5: Correr** los tests de `src/lib/meta` → PASS.
- [ ] **Step 6: Commit** `refactor(meta): credenciales por ONG explícitas y envío por ONG con límite y medición`.

---

### Task 6: Webhook por `webhookKey` y cuña legada (opus, review completa)

**Files:**
- Create: `src/lib/meta/webhook.ts`, `src/lib/meta/webhook.test.ts`, `src/app/api/webhooks/meta/[webhookKey]/route.ts`, `src/app/api/webhooks/meta/[webhookKey]/route.test.ts`
- Modify: `src/app/api/webhooks/meta/route.ts` (pasa a cuña) y su `route.test.ts`; `src/proxy.ts` solo si `proxy.test.ts` falla para la ruta con parámetro (el prefijo `/api/webhooks` ya está exento)

**Interfaces:**
- Consumes: `findByWebhookKey`, `getIntegrationSecrets`, `matchesIdentifiers`, `verifySignature(raw, header, appSecret)`, `handleEvent(tenantId, creds, payload)`.
- Produces: `handleMetaGet(request: Request, integration: ResolvedIntegration | null): Response` y `handleMetaPost(request: Request, integration: ResolvedIntegration | null): Promise<Response>` con `ResolvedIntegration = { tenantId: string; creds: MetaCreds; publicIdentifiers: Record<string,string> }`.
  - GET: `integration` nulo → 404; `hub.mode=subscribe` y `hub.verify_token` igual (tiempo constante) al de la ONG → 200 con el `hub.challenge`; si no 403.
  - POST: `integration` nulo → 404; firma inválida → 401 `Invalid signature` (se valida **antes** de parsear); JSON inválido → 400; `matchesIdentifiers` falso → 200 `{received:true}` sin procesar y `console.error` JSON `{event:"webhook_identifier_mismatch", tenant_id, object}` (sin payload ni PII); si coincide, `handleEvent` en try/catch y 200 siempre.
  - La ruta nueva resuelve `findByWebhookKey(params.webhookKey)`. La cuña `/api/webhooks/meta` resuelve la integración de `LEGACY_INTEGRATION_TENANT_ID` desde la base (`getIntegrationSecrets(LEGACY, "meta")`), no desde variables de entorno.

- [ ] **Step 1: Tests (fallan)** en `webhook.test.ts` y los `route.test.ts` (mocks de servicio y de `handleEvent`; secretos aleatorios por ONG):
  - `GET con verify_token de la ONG → 200 y challenge`; `GET con el verify_token de otra ONG → 403`.
  - `webhookKey inexistente → 404 (GET y POST)`; `ONG suspendida → 404 idéntico` (Review Focus 1).
  - `firma de A sobre la URL de B → 401`; `sin cabecera → 401`; `la firma se valida antes del parseo: cuerpo inválido con firma inválida → 401, no 400`.
  - `payload con phone_number_id de B enviado a la URL de A, con firma válida de A → 200, handleEvent no se llama, console.error con webhook_identifier_mismatch` (y el log no contiene el texto del mensaje).
  - `payload de WhatsApp con dos entry (uno de A, otro de B) → descartado entero` (Review Focus 2).
  - `payload válido de A → handleEvent(A.tenantId, credsA, payload)` una vez.
  - `handleEvent lanza → igualmente 200`.
  - `cuña: usa el secreto de la integración de TGG leída de la base y 404 si TGG no tiene integración conectada`.
  - Test de guardia: `LEGACY_INTEGRATION_TENANT_ID` solo aparece en `src/app/api/webhooks/meta/route.ts` (y en tests) fuera de `src/lib/tenant/constants.ts`.
- [ ] **Step 2: Correr** `pnpm exec vitest run src/lib/meta/webhook.test.ts src/app/api/webhooks` → FAIL.
- [ ] **Step 3: Implementar** `webhook.ts` y las dos rutas (`export const runtime = "nodejs"`). Antes de escribir la ruta con segmento dinámico, leer en `node_modules/next/dist/docs/` la forma vigente de `params` en route handlers.
- [ ] **Step 4: Correr** los tests, `proxy.test.ts` y `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(webhook): webhook de Meta por ONG con firma e identificadores propios`.

---

### Task 7: Bot, NLU, confirmación y envío humano por ONG (grupo B)

**Files:**
- Modify: `src/lib/bot/runner.ts` (+`runner.test.ts`), `src/lib/bot/nlu.ts` (+`nlu.test.ts`), `src/lib/asociacion/confirmacion.ts` (+test), `src/app/admin/actions.ts` (`sendReply`, +`actions.test.ts`), `src/lib/meta/inbox.ts` (`recordOutbound` ya recibe `tenantId`; sin cambio de firma)

**Interfaces:**
- Consumes: `sendMessageForTenant`, `sendTextForTenant`, `bumpUsage`.
- Produces:
  - `classifyReply(input: { text: string; options: ...; tenantId: string; ongName: string }): Promise<NluResult>` — el `system` del prompt incluye `ongName`; antes de llamar al modelo hace `bumpUsage(tenantId, "nlu_calls")`; si el nivel es `hard` devuelve `NO_ENTENDIDO` sin llamar al Gateway. Las capas deterministas no miden.
  - `confirmacion.realDeps(tenantId)` usa `sendMessageForTenant(tenantId, …)`.
  - `sendReply` usa `sendTextForTenant(me.tenantId, …)` y, si el resultado es `integration_missing` o `limit_reached`, devuelve un error con mensaje es-AR (`"Esta organización no tiene Meta conectado. Conectalo en Ajustes → Integraciones."` / `"Se alcanzó el tope mensual de mensajes de tu plan."`).

- [ ] **Step 1: Tests (fallan):**
  - `nlu.test.ts`: `capa determinista no llama a bumpUsage`; `llamada al modelo suma 1 nlu_calls para el tenantId recibido`; `nivel hard → NO_ENTENDIDO sin llamar a generateText` (Review Focus 6); `el system prompt contiene el nombre de la ONG y ningún texto de otra`.
  - `runner.test.ts`: `el envío usa sendMessageForTenant con el tenantId de la conversación` (dos ONG, dos llamadas distintas); `integration_missing no rompe el turno ni reintenta` y el estado de la conversación no avanza como si hubiera enviado; `limit_reached deja la conversación derivada a humano sin bucle` (el contrato exacto de "derivada" sale de `state-machine.ts`: usar el estado existente de derivación a humano).
  - `confirmacion.test.ts`: `realDeps(tenantId).send` pasa el tenantId.
  - `actions.test.ts`: los dos mensajes de error de `sendReply`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** `runner.ts` pasa `ongName` desde `getOngTextVars(tenantId)` que ya existe.
- [ ] **Step 4: Correr** `pnpm exec vitest run src/lib/bot src/lib/asociacion src/app/admin/actions.test.ts` y `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(bot): envío, NLU y confirmación por ONG con medición y degradación por límites`.

---

### Task 8: Fan-out de crons y migración de `limpiar-borradores` e `inactividad` (grupo C)

**Files:**
- Create: `src/lib/cron/fanout.ts`, `src/lib/cron/fanout.test.ts`
- Modify: `src/app/api/cron/limpiar-borradores/route.ts` (+test), `src/app/api/cron/inactividad/route.ts` (+`route.test.ts`)

**Interfaces:**
- Consumes: `listActiveTenantIds` (`src/lib/platform/tenants.ts`), `listActiveMetaTenants` (Task 3), `getTenantDb`, `sendMessageForTenant`.
- Produces: `runFanout<T>(opts: { tenantIds: string[]; budgetMs: number; perTenantMs: number; concurrency?: number; now?: () => number }, fn: (tenantId: string, signal: AbortSignal) => Promise<T>): Promise<{ results: Array<{ tenantId: string; ok: true; value: T } | { tenantId: string; ok: false; error: string; timedOut: boolean }>; skipped: string[] }>` — cada ONG con su `try/catch` y su `AbortController` (timeout `perTenantMs`); concurrencia por defecto 4; al agotarse `budgetMs` las ONG sin arrancar van a `skipped`; los mensajes de error no incluyen datos de la ONG.
  - `inactividad`: la lista sale de `listActiveMetaTenants({})`; por ONG usa `getTenantDb(tenantId)` y `sendMessageForTenant(tenantId, …)`; el reclamo por `UPDATE` condicional se conserva; responde `{ nudged, closed, failed, skipped }` (conteos, sin ids de ONG ni credenciales); 500 solo si todas fallan o falla el listado.
  - `limpiar-borradores`: conserva su contrato pero usa `runFanout`.

- [ ] **Step 1: Tests (fallan).** `fanout.test.ts`: `una ONG que lanza no frena a las demás`; `una ONG que cuelga se corta a perTenantMs y las demás siguen` (timers falsos); `al agotarse budgetMs el resto queda en skipped`; `concurrency limita las ejecuciones simultáneas`; `el error no contiene el tenantId ni el mensaje original más allá de un código` (Review Focus 4). `inactividad/route.test.ts`: se migra el test que hoy exige operar solo `LEGACY` para exigir `solo procesa ONG de listActiveMetaTenants`, `una ONG suspendida o sin integración no se procesa`, `si la ONG A falla, B se procesa`, `la respuesta no contiene tokens ni ids`, `doble ejecución simultánea de la misma ONG no duplica avisos` (el mock de `getTenantDb` simula el `UPDATE` condicional: la segunda ejecución no reclama).
- [ ] **Step 2: Test de base `supabase/tests/isolation/cron-claim.db.test.ts`:** dos ejecuciones concurrentes de la rutina de reclamo de una ONG sobre la base real reclaman cada conversación una sola vez, y el reclamo de A no toca conversaciones de B.
- [ ] **Step 3: Correr** → FAIL. **Step 4: Implementar** `fanout.ts` y las dos rutas. La constante `LEGACY_INTEGRATION_TENANT_ID` sale de `inactividad`.
- [ ] **Step 5: Correr** unitarios, el test de base y `tsc` → PASS.
- [ ] **Step 6: Commit** `feat(crons): fan-out aislado por ONG para limpieza e inactividad`.

---

### Task 9: `instagram-sync` por ONG y límite de ONG por minuto (grupo C)

**Files:**
- Modify: `src/app/api/cron/instagram-sync/route.ts`, `src/lib/meta/instagram-poll.ts` (consumo ya migrado en T5)
- Create: `src/app/api/cron/instagram-sync/route.test.ts`, `scripts/measure-igsync.ts`, `docs/runbooks/limite-ong-por-minuto.md`

**Interfaces:**
- Consumes: `runFanout`, `listActiveMetaTenants({ requireIg: true })`, `getMetaCreds`, `markPolled`, `markIntegrationOk/Error`, `pollInstagram(tenantId, creds, now, signal)`.
- Produces: la ruta toma hasta `IG_SYNC_BATCH` (constante, 40) ONG por corrida ordenadas por `last_polled_at` nulos primero, con `budgetMs = 50_000`, `perTenantMs = 12_000`, concurrencia 4; marca `markPolled` aun si falla (evita que una ONG rota acapare el turno); responde `{ polled, failed, skipped }`. El `IG_POLLING=off` se reemplaza por el estado de la integración (una ONG sin IG conectado no se consulta).

- [ ] **Step 1: Tests (fallan)** en `route.test.ts` (hoy no existe): `401 sin secret` y `401 con secret erróneo`; `procesa solo ONG de listActiveMetaTenants con ig`; `una ONG que lanza no frena a las demás`; `ONG sin ig_user_id no se consulta`; `las ONG sin pollear van primero` (orden por `lastPolledAt`); `usa las credenciales de cada ONG` (dos ONG, dos tokens); `la respuesta no incluye ids ni tokens`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** la ruta.
- [ ] **Step 4: Medición.** `scripts/measure-igsync.ts` simula Graph con latencias fijas (200 ms, 800 ms y 2 s) y N ONG (10, 40, 100, 200), corre `runFanout` con los parámetros de la ruta y imprime ONG/minuto sostenibles. Ejecutarlo y copiar la tabla a `docs/runbooks/limite-ong-por-minuto.md` indicando que es una simulación (no hay Graph real) y qué hacer al superar el límite (pasar a cola o bajar la frecuencia a cada 2–5 minutos por ONG).
- [ ] **Step 5: Correr** tests y `tsc` → PASS.
- [ ] **Step 6: Commit** `feat(crons): instagram-sync por ONG con lotes, presupuesto de tiempo y límite medido`.

---

### Task 10: Permiso y pantalla Ajustes → Integraciones (grupo D)

**Files:**
- Modify: `src/lib/auth/permissions.ts` (permiso `integraciones`, solo Presidente) y su test, `src/components/admin/ajustes/ajustes-nav.tsx` (grupo "Organización": "Integraciones"), `src/lib/platform/allowlist.ts` si hace falta, `supabase/tests/isolation/app-idor.db.test.ts`
- Create: `src/app/admin/ajustes/integraciones/{page.tsx,actions.ts,messages.ts,actions.test.ts}`, `src/components/admin/ajustes/integraciones-form.tsx` (+test)

**Interfaces:**
- Consumes: `requirePermission("integraciones")`, `getIntegration`, `saveIntegration`, `disconnectIntegration`, `rotateWebhookKey`, `getUsageSummary`, `rethrowTenantDenial`.
- Produces (`actions.ts`, `"use server"`, mismo patrón que Marca: `const { tenantId } = await requirePermission("integraciones")` primero en cada acción, esquema `zod`, unión `{ ok: true } | { ok: false; error: string }`, `tenantId` nunca del input): `saveMetaIntegration(input: { appSecret?: string; verifyToken?: string; graphToken?: string; phoneNumberId?: string; igUserId?: string; pageId?: string; wabaId?: string; chatNumber?: string })`, `disconnectMeta()`, `rotateMetaWebhookKey()`. La página muestra: estado (conectado/desconectado/error con `lastOkAt` y `lastErrorAt`), campos con `secretHints` ("••••1234"), la URL de webhook `https://<host de la ONG>/api/webhooks/meta/<webhookKey>` y el `verify_token` a pegar en Meta, y el consumo del mes con `getUsageSummary`. Ningún valor secreto se renderiza ni viaja al cliente.

- [ ] **Step 1: Tests (fallan).** `actions.test.ts`: `un rol que no es Presidente es rechazado antes de tocar la base` (los 3 actions); `el tenantId sale de la sesión y un tenantId en el input se ignora`; `campo secreto vacío conserva el guardado` (Review Focus 5); `appSecret con espacios o largo fuera de rango → error es-AR`; `phoneNumberId ya registrado por otra ONG → error es-AR sin revelar cuál ONG`; `disconnect deja status disconnected`. `integraciones-form.test.tsx`: `no renderiza ningún secreto, solo últimos 4`; `muestra la URL de webhook con la clave`. `app-idor.db.test.ts`: caso nuevo `staff no Presidente no accede` y `ONG suspendida`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** Textos en es-AR, rioplatense, siguiendo la skill `brand-guidelines`. Al guardar o desconectar, `invalidateIntegrationCache(tenantId)`.
- [ ] **Step 4: Correr** unitarios, `pnpm test:db` de los archivos tocados, `lint` y `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(ajustes): pantalla de Integraciones con credenciales de Meta cifradas`.

---

### Task 11: Diferidos de la F5 en enlaces, caché del sitio y número de chat (grupo D)

**Files:**
- Modify: `src/lib/platform/tenants.ts` (`getTenantSiteBase`) y su test, `src/app/(public)/asociarme/firmar/[token]/page.tsx`, `src/app/api/cron/inactividad/route.ts` (enlaces), `.env.example`

**Interfaces:**
- Produces: `getTenantSiteBase(tenantId: string): Promise<string>` con caché de proceso de 30 s por `tenantId` y con la rama de dominio verificado filtrando `tenants.status = 'active'`; `getPublicChatNumber(tenantId: string): Promise<string | null>` en `src/lib/integrations/service.ts` (lee `public_identifiers.chat_number`); la página de firma deja de leer `WHATSAPP_CHAT_NUMBER`.

- [ ] **Step 1: Tests (fallan):** `dos llamadas seguidas hacen las consultas una sola vez` y `pasados 30 s vuelve a consultar` (timers falsos); `ONG suspendida con dominio verificado no devuelve ese dominio`; `la caché no mezcla ONG` (A/B/A/B); `getPublicChatNumber devuelve el de la ONG y null sin integración`; `el cron de inactividad arma enlaces con getTenantSiteBase de cada ONG`.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar.** Quitar `WHATSAPP_CHAT_NUMBER` de `.env.example` y de `no-env.test.ts` (sumar a la lista de prohibidas).
- [ ] **Step 4: Correr** tests y `tsc` → PASS.
- [ ] **Step 5: Commit** `fix(enlaces): caché y estado de ONG en getTenantSiteBase; número de chat por ONG`.

---

### Task 12: Scripts de cutover y rotación, y runbook (sin review propia)

**Files:**
- Create: `scripts/migrate-tgg-integration.ts`, `scripts/rotate-integrations-kek.ts`, `docs/runbooks/integraciones-meta.md`
- Modify: `docs/runbooks/despliegue-fase-1.md` (sección Fase 5), `docs/runbooks/estado-hospedado.md` (0046–0047 **pendientes**), `docs/runbooks/e2e-fase-3.md`

**Interfaces:**
- Produces:
  - `migrate-tgg-integration.ts`: lee `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `WHATSAPP_CHAT_NUMBER` del entorno **del script** y guarda la integración `meta` de TGG con `saveIntegration`; por defecto es simulacro (imprime qué escribiría, con últimos 4); `--yes` ejecuta contra local; `--yes-hosted` exige además `--i-have-a-backup`; imprime la URL nueva de webhook. No importa `server-only` (como `create-platform-admin.ts`) y se suma a la lista de `PLATFORM_DB_ALLOWLIST` con su motivo.
  - `rotate-integrations-kek.ts`: recorre `tenant_integrations` con `key_version` menor que `currentKeyVersion()`, re-cifra con `reencryptSecrets`, y reporta cantidad; simulacro por defecto, misma regla de `--yes`/`--yes-hosted`.
  - Runbook: orden del cutover (cargar claves `INTEGRATIONS_KEK_*` en Vercel, aplicar 0046–0047 con respaldo, desplegar, correr `migrate-tgg-integration`, comprobar el webhook por la cuña vieja, registrar la URL nueva en Meta con la cuña vieja aún viva, observar tráfico, retirar la cuña y las variables de Meta), rotación de claves y qué hacer ante una integración en `error`.

- [ ] **Step 1: Tests (fallan):** `scripts/migrate-tgg-integration.test.ts` y `scripts/rotate-integrations-kek.test.ts` (si el repo ya prueba scripts; si no, probar las funciones puras exportadas): simulacro no escribe; sin `--i-have-a-backup` contra hospedado aborta; la salida nunca contiene un secreto completo; `rotate` deja las filas en la versión nueva y descifrables.
- [ ] **Step 2: Correr** → FAIL. **Step 3: Implementar** scripts y documentos.
- [ ] **Step 4: Correr** los tests, `allowlist.test.ts` y `tsc` → PASS.
- [ ] **Step 5: Commit** `feat(integraciones): scripts de cutover y rotación y runbook de Meta por ONG`.

---

### Task 13: Cierre de §12.7 en pruebas de aislamiento y E2E (sin review propia)

**Files:**
- Modify: `supabase/tests/isolation/idor-cases.ts` (los casos `fixed-tenant` de webhook, inactividad e instagram-sync pasan a `webhookKey` y fan-out; borrar la razón "hasta la Fase 5"), `supabase/tests/isolation/app-inventory.ts`, `scripts/e2e-f3.sh` y `tests/e2e/security.e2e.ts`, `docs/runbooks/e2e-fase-3.md`
- Create: `supabase/tests/isolation/webhook-e2e.db.test.ts`

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: cobertura §12.7 verificable: webhook (key inexistente → 404; payload de B a la URL de A → descartado y alertado; firma de A no valida sobre B; replay idempotente) y crons (ONG que falla, lenta o suspendida no afecta a las demás; doble ejecución no duplica envíos).

- [ ] **Step 1: Tests (fallan):**
  - `webhook-e2e.db.test.ts` contra la base local con `handleEvent` real y `fetch` de Graph mockeado: ONG A y B con integraciones propias; mensaje de WhatsApp de A firmado con el secreto de A crea conversación solo en A; **replay del mismo `external_id` no duplica mensajes ni vuelve a correr el bot**; payload de B a la URL de A no crea nada en ninguna; el bot de A envía con el token de A y el de B con el de B (inspección de los `Authorization` del `fetch` mockeado).
  - Segundo caso de Review Focus 3 a nivel base: `secrets_encrypted` de A pegado en la fila de B → `getMetaCreds(B)` lanza y el webhook de B responde 200 sin procesar ni filtrar detalle (los errores del `handleEvent` ya se tragan; la firma de B falla antes si el descifrado falla: debe ser 404 o 401, nunca 500; fijar en el test cuál y mantenerlo).
  - E2E (`security.e2e.ts`): caso del cron **con secret válido** corriendo contra la base local de prueba (el script ya exporta `CRON_SECRET` aleatorio) y comprueba el 200 y el JSON sin ids; el script se niega a correr si `NEXT_PUBLIC_SUPABASE_URL` no es local. Caso del webhook firmado con el secreto guardado de una ONG de prueba sembrada por el script. Se eliminan de `e2e-f3.sh` las variables de Meta y se siembra la integración de prueba por `saveIntegration` o SQL con la clave `INTEGRATIONS_KEK_1` aleatoria del script.
- [ ] **Step 2: Correr** `pnpm test:db` (archivos tocados) y `pnpm e2e:f3` → FAIL donde falta.
- [ ] **Step 3: Ajustar** `idor-cases.ts`, `app-inventory.ts` y el script hasta que el test de completitud conozca todas las rutas nuevas (`[webhookKey]`, Ajustes → Integraciones).
- [ ] **Step 4: Correr** `pnpm test:db` completo, `pnpm test`, `pnpm e2e:f3` (48+ en `jwt` y en `filter`) → PASS.
- [ ] **Step 5: Commit** `test(f5): aislamiento de webhook y crons por ONG (§12.7) y E2E con secret válido`.

---

### Task 14: Salida de la fase (sin review propia; después, review final con opus)

**Files:**
- Modify: `.env.example` (quita las variables de Meta y suma `INTEGRATIONS_KEK_1`, `INTEGRATIONS_KEK_CURRENT`), `scripts/e2e-f3.sh`, spec (sección final "Decisiones y estado tras la Fase 5"), `docs/superpowers/CHECKPOINT-miong.md`, `docs/runbooks/{tenancy-rollback,despliegue-fase-1,estado-hospedado}.md`
- Create: `docs/superpowers/spikes/FASE-5-INFORME.md`
- Memoria: actualizar `miong-multitenant.md` en `~/.claude/projects/…/memory/` (estado de la F5)

- [ ] **Step 1: Gates** (en este orden, cada uno en primer plano): `pnpm db:reset`, `pnpm test:db` (si falla solo `performance.db` "agenda del día", repetir ese archivo), `pnpm test`, `pnpm exec tsc --noEmit` (0 errores), `pnpm lint` (0 errores), `pnpm e2e:f3` (jwt y filter), `NEXT_DIST_DIR=.next-f5-build next build` con variables mínimas (incluir `INTEGRATIONS_KEK_1` centinela) y `grep -rlF` del bundle del navegador para `INTEGRATIONS_KEK`, `tenant_integrations`, `secrets_encrypted`, `appSecret` (0 archivos), `bash scripts/verify-cache-headers.sh`, y `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` (reversa 0047→0026 con esquema idéntico a 0025). Anotar cifras reales; no estimar.
- [ ] **Step 2: Limpieza:** restaurar `tsconfig.json` si Next lo tocó, borrar `.next-f5-build`, comprobar que no queden procesos de `next` o `vitest`.
- [ ] **Step 3: Documentar:** informe de la F5 (tareas y commits, migraciones 0046–0047 con su reversa y su estado en el hospedado: **pendientes de aplicar**, cifras de gates, rulings, riesgos aceptados, diferidos por destino, qué no se probó: Meta real, cutover de TGG, medición con Graph real, claves reales en Vercel), actualizar checkpoint con handoff a la Fase 6, sección final de la spec y memoria.
- [ ] **Step 4: Commit** `docs(miong): informe de salida de la Fase 5, checkpoint con handoff a la Fase 6 y runbooks`.
- [ ] **Step 5: Review final de rama con opus** (una sola ola de fixes, solo de lo Critical/Important), y commit de la ola.

---

## Auto-revisión contra la spec

- §10.1 credenciales cifradas, AAD, formato, `key_version`, solo conectado/últimos 4: T1, T2, T3, T10.
- §10.2 webhook por ONG, firma y `public_identifiers`, 200 salvo firma inválida, idempotencia: T3 (`matchesIdentifiers`), T6, T13. `webhookKey` inexistente → 404: T6.
- §10.3 bot y NLU con medición por ONG, prompt con nombre de la ONG, variables de Meta fuera: T4, T5, T7, T14.
- §10.4 crons en fan-out, aislados, solo ONG activas, doble ejecución idempotente, límite de ONG por minuto documentado: T8, T9, T13.
- §11.2 límites aplicados (suave y duro) con test: T4 y T7. `plans` queda para la F6 (sin cobro ni asignación de plan: `tenant_limits` se carga a mano o por la plataforma de la F6).
- §12.7 webhooks y crons: T6, T8, T9, T13. Storage y cachés de §12.7 ya están cerrados en F3 y F4.
- §14 paso 9 cutover: T6 (cuña), T12 (script y runbook); la conmutación real queda al usuario.
- Diferidos de la F4 que entran: guard legado de envío (T5, T7, T8), webhook y crons atados a TGG (T6, T8, T9), caso del cron con secret válido y del webhook firmado (T13), `meta/tenant.ts` y `config.ts` (T5), `getTenantSiteBase` sin caché y sin filtro de estado (T11), enlaces del cron y del webhook (T11), medición de `instagram-sync` (T9).
- Consistencia de tipos: `MetaCreds`, `ResolvedIntegration`, `UsageLevel`, `sendMessageForTenant` y `runFanout` se definen una vez (T3, T6, T4, T5, T8) y los consumen las tareas posteriores con el mismo nombre.
- Fuera de alcance, a propósito: Mercado Pago (solo queda reservado el valor `mercadopago` del esquema), UI de límites y planes (F6), alertas de plataforma persistentes (F6; en F5 son `console.error`/`console.warn` estructurados), retiro de la cuña legada (después del cutover, runbook T12).
