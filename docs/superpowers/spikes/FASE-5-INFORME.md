# Fase 5 — Informe de salida (2026-12-05)

Rama `feat/miong-fase-0` (la misma de las Fases 0 a 4: un solo PR final). Base de la fase: `39c5300` (plan de la F5, sobre la F4 cerrada). Implementación de `9cdac79` (Task 1) a `e8d2470` (fix del ensayo de reversa), más el commit de salida (Task 14). Rango: `git log 39c5300..HEAD`. Todo el código corrió contra Supabase local. **No se hizo push ni hay PR.** Las migraciones 0046 y 0047 **NO están aplicadas** al proyecto hospedado (estado: pendientes). El código en Vercel sigue siendo el viejo.

Este informe está pensado para bastarse solo: los ledgers de trabajo (`.superpowers/sdd/…`) están ignorados por git y se pierden con un `git clean`.

## En una línea

Cada ONG guarda **sus propias credenciales de Meta** cifradas (AES-256-GCM, atadas a la ONG y al proveedor) en `tenant_integrations`; el webhook es **por ONG** (`/api/webhooks/meta/<webhookKey>`, firma con el secreto de esa ONG, descarte de payloads de otra cuenta); el bot, el NLU y los envíos usan las credenciales y miden el consumo **por ONG** (`tenant_usage_daily`, topes en `tenant_limits`); los tres crons recorren **solo las ONG activas**, cada una aislada (falla o timeout de una no afecta a las demás); las variables de entorno de Meta por instalación desaparecen del código (quedan solo en Vercel hasta el final del cutover de TGG). Ajustes → Integraciones (solo Presidente) permite conectar, desconectar y rotar la URL del webhook sin mostrar nunca un secreto.

## Qué se hizo, por tarea y commit

| Tarea | Commit(s) | Qué quedó |
|---|---|---|
| T1 | `9cdac79` | `src/lib/crypto/integration-secrets.ts`: AES-256-GCM, formato `iv(12)\|tag(16)\|ciphertext`, AAD `<tenant_id>\|<provider>`, claves `INTEGRATIONS_KEK_<n>` con `INTEGRATIONS_KEK_CURRENT`, errores sin material |
| T2 | `2329f16` | Migración 0046 `tenant_integrations` (tabla de plataforma: RLS forzada, solo `service_role`), `webhook_key` de 48 hex, índices únicos parciales por `(provider, id)` para `phone_number_id`, `page_id` e `ig_user_id`; guardias (`PLATFORM_TABLES`, `NotTenantDb`), verify 10b y reversa |
| T3 | `e2f4720` | Servicio de integraciones (`getIntegration`, `getIntegrationSecrets`, `findByWebhookKey`, `saveIntegration`, `disconnectIntegration`, `rotateWebhookKey`, `listActiveMetaTenants`, marcas de estado), `MetaCreds`, `matchesIdentifiers`; caché de 15 s con copias |
| T4 | `53b76fc` | Migración 0047 (`tenant_usage_daily`, `tenant_limits`, `usage_bump` security definer solo `service_role`), `bumpUsage` con niveles soft/hard y falla abierta |
| T5 | `0710771` | Credenciales explícitas en `send`, `verify`, `ig-profile`, `instagram-poll`, `receive`; `send-for-tenant.ts` (límite duro, medición, estado de la integración); se borran `config.ts` y `tenant.ts`; test `no-env` (ninguna variable de Meta en `src/`) y guard de código legado |
| T6 | `4c52ed5` | Webhook por ONG (`handleMetaGet`/`handleMetaPost`): 404 idéntico para clave inexistente, ONG no activa o integración desconectada; firma con el secreto de esa ONG antes de parsear; payload de otra cuenta descartado con 200; ruta vieja `/api/webhooks/meta` como cuña solo para TGG |
| T7 | `89a1aab` | Bot y NLU por ONG: medición de `nlu_calls`, degradación al llegar al tope (NLU a `no_entendido`, chat a humano con `limit_reached`), nombre de la ONG en el prompt, `sendReply` y confirmación por ONG. Incluye por una edición concurrente el fix de la cuña (ONG legada no activa → 404) |
| T8 | `66e3625` | `runFanout` (aislamiento por ONG, timeout por ONG, presupuesto) y crons `limpiar-borradores` e `inactividad` por ONG activa; respuestas solo con conteos |
| T9 | `39729d8` | `instagram-sync` por ONG en lotes de 40, presupuesto de tiempo, `markPolled` en `finally`; `scripts/measure-igsync.ts` y `limite-ong-por-minuto.md` |
| T10 | `4627e7e` | Ajustes → Integraciones (permiso `integraciones`, solo Presidente): guardar, desconectar, rotar URL; secretos nunca renderizados (solo últimos 4) |
| T11 | `d48278d` | `getTenantSiteBase` con caché de 30 s y filtro de estado de la ONG; número de chat público por ONG (`getPublicChatNumber`) |
| T12 | `41f9944` | `scripts/migrate-tgg-integration.ts` y `scripts/rotate-integrations-kek.ts` (simulacro por defecto, `--yes-hosted` exige `--i-have-a-backup`), runbook `integraciones-meta.md` |
| Fixes de review | `c4d8610` (G2), `01806a9` (G4), `b7b2f35` (G5) | Ver "Revisiones" |
| T13 | `271190b` | Cierre de §12.7: `webhook-e2e.db.test.ts`, casos IDOR apretados, `listActiveMetaTenants` contra la base real, minors de cripto, mapeo compartido `credsFromIntegration`, E2E con secret válido y webhook firmado; 404 (no 500) ante credenciales ilegibles |
| T13b | `e8d2470` | Dos bugs que el ensayo de reversa completo destapó: el chequeo 10c del verify tenía un alias ambiguo en plpgsql, y la restauración del respaldo posterior no tenía `pgcrypto` en el esquema `extensions` |
| T14 | commit de salida | Gates, este informe, checkpoint con handoff a la Fase 6, sección final de la spec, runbooks y memoria |

## Revisiones

- **G1** (T1+T2, opus): 0 Critical, 0 Important, 8 minors (M2–M6 arreglados en T13).
- **G2** (T3+T4, sonnet): 3 Important en `service.ts` (`getIntegration` rompía Ajustes con un ciphertext malo; `saveIntegration` no podía reemplazar credenciales ilegibles; las marcas invalidaban el caché) → corregidos en `c4d8610`, re-review sin pendientes.
- **G3** (T5+T6, opus): 0 Critical, 2 Important: la cuña legada no chequeaba que TGG estuviera activa (corregido; el re-review se hizo dentro de la review de G4) y las aserciones de `idor-cases.ts` estaban aflojadas sin correr (apretadas en T13).
- **G4** (T7+T8+T9, sonnet): 0 Critical, 3 Important: presupuesto más timeout por ONG podía pasar `maxDuration` (tope duro `hardDeadlineMs`), `markPolled` no estaba garantizado en `instagram-sync`, y faltaban tests de ONG colgada y de `listActiveMetaTenants` → corregidos en `01806a9`.
- **G5** (T10+T11+T12, sonnet): 0 Critical, 3 Important: UI engañosa si falta la URL con integración existente, filtro de estado en `getTenantSiteBase` sin test real, y el script de migración pisaba filas existentes sin avisar (ahora mergea y exige `--force`) → corregidos en `b7b2f35`.
- T13 y T14 sin review propia (política de costo). Falta la **review final de rama con opus** (una sola ola de fixes, solo Critical e Important).

## Migraciones nuevas (0046–0047)

| Migración | Qué hace | Reversa | Estado en hospedado |
|---|---|---|---|
| 0046 `tenant_integrations` | Tabla por `(tenant_id, provider)` con `public_identifiers` jsonb, `secrets_encrypted` bytea y `key_version`, `webhook_key` único (usa `extensions.gen_random_bytes`), estado y marcas de último ok, error y sondeo; índices únicos parciales de identificadores públicos; RLS forzada y solo `service_role`; triggers `forbid_tenant_change` y `touch_updated_at` | `rollback-0046` (borra la tabla; primero el código) | **PENDIENTE de aplicar** |
| 0047 `usage_and_limits` | `tenant_usage_daily` (por ONG, día y métrica: `messages_in`, `messages_out`, `nlu_calls`), `tenant_limits` (por ONG: `messages_month`, `nlu_month` y `hard_block`; el tope blando avisa al 80 % y el duro bloquea solo con `hard_block`) y `usage_bump` (security definer, `search_path` fijo, solo `service_role`, atómica) | `rollback-0047` (borra función y tablas; primero el código) | **PENDIENTE de aplicar** |

Orden y cuidados: las dos solo suman, así que el código anterior sigue andando con ellas aplicadas. **Antes del `db push` hay que verificar que `pgcrypto` esté en el esquema `extensions`** del hospedado (la 0046 usa `extensions.gen_random_bytes`; si está en otro esquema la migración falla limpia). El paso a paso, con respaldo previo, está en `docs/runbooks/integraciones-meta.md`; el estado en `docs/runbooks/estado-hospedado.md`.

## Cifras de los gates (reales, 2026-12-05, después de `pnpm db:reset`)

| Gate | Resultado |
|---|---|
| `pnpm test:db` | **32 archivos / 1192 tests**, todos verdes (incluido `performance.db`, sin flake) |
| `pnpm test` | **202 archivos / 2386 tests**, todos verdes |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores, 15 warnings (los de siempre) |
| `pnpm e2e:f3` | **52/52 en `jwt` y 52/52 en `filter`** (6 archivos) |
| `next build` (`NEXT_DIST_DIR=.next-f5-build`, `INTEGRATIONS_KEK_1` centinela) | Verde: 3 rutas estáticas, 56 dinámicas |
| Bundle del navegador (84 archivos en `static/`) | `INTEGRATIONS_KEK`: 0 archivos; `tenant_integrations`: 0; `secrets_encrypted`: 0; el valor centinela de la KEK: 0; `appSecret`: 1 (ver nota) |
| `scripts/verify-cache-headers.sh` | 30/30 OK, 0 FAIL |
| `rollback-tenancy-rehearsal.sh rehearsal --yes-local` | PASS: migra 0026→0047 con datos (`verify` 0 FAIL), reversa 0047→0026 con esquema **idéntico a 0025**, reaplica idéntico a la primera migración, restaura los dos respaldos con conteos y md5 idénticos (30 tablas antes, 39 después) |

Nota sobre `appSecret`: el brief esperaba 0 archivos. Hay 1, y es el **nombre del campo** del formulario de Ajustes → Integraciones (`{key:"appSecret",label:"App Secret"…}` y el estado inicial con strings vacíos). No contiene ningún valor ni ninguna clave; el centinela de la KEK, `tenant_integrations` y `secrets_encrypted` dan 0. Se aceptó como falso positivo: renombrar el campo para esquivar el grep habría debilitado la intención del chequeo sin mejorar nada.

Al terminar, `pnpm db:reset` dejó la base local limpia; `tsconfig.json` restaurado, `.next-f5-build` borrado y sin procesos de `next` ni `vitest` colgados.

### Hallazgos de los gates (corregidos)

1. **El ensayo de reversa completo nunca se había corrido con 0046–0047** y falló dos veces: el chequeo 10c de `verify-tenant-migration.sql` usaba `r` como alias de `unnest` y choca con la variable `r record` de plpgsql ("column reference r is ambiguous"), y la restauración del respaldo posterior creaba `pgcrypto` en `public` en vez de `extensions` (la 0046 llama a `extensions.gen_random_bytes`). Ambos son del script de verificación y ensayo, no de la migración (commit `e8d2470`).
2. **Webhook con credenciales ilegibles respondía 500** (el `decrypt` lanzaba dentro de la ruta). Ahora `findByWebhookKey` y la cuña devuelven `null` ante `integrations_decrypt_failed` o una KEK ausente → **404 idéntico** al de una clave inexistente, con un log estructurado sin secretos. Un error de la base sigue siendo 500 (Meta reintenta). Lo fija `webhook-e2e.db.test.ts`.
3. Las aserciones de `idor-cases.ts` quedaron apretadas: 401 exacto sin firma o con firma mala, 200 con firma correcta y `phone_number_id` ajeno (descartado), caso de la ruta por clave (clave inexistente 404, mala firma 401), `instagram-sync` con respuesta exacta `{"polled":0,"failed":0,"skipped":1}` (el brief decía `{"skipped":true}`: esa era la forma vieja) e `inactividad` con la forma `{nudged, closed, failed, skipped}`.

## Rulings de la fase (ledger)

- Implementadores por **grupo** de tareas, una review por grupo, commits por tarea; opus solo para G1 (cifrado y migración) y G3 (webhook y envío); revisión final de rama con opus y una sola ola de fixes.
- El guard "código legado solo en la cuña" excluye `platform/tenants.ts` y `constants.ts` (el fallback de `SITE_URL` de TGG es intencional).
- T5 migra los callers de envío con el cambio mínimo para dejar `tsc` verde entre grupos; T7 y T8 agregan comportamiento y tests.
- `plans` (cobro y asignación de plan) queda para la F6; en la F5 `tenant_limits` se carga a mano.
- `verify_token` solo se muestra con sus últimos 4: la ONG lo elige y lo conoce; mostrarlo exigiría descifrarlo y mandarlo al navegador.
- `getTenantSiteBase` devuelve `string | null` (falla cerrado; todos los llamadores manejan `null`).
- **El orden del cutover difiere del plan original:** la cuña vieja del código nuevo lee la fila de TGG de la base, no de las variables; por eso la fila se carga **antes** de desplegar (si no, el webhook de TGG da 404 y el bot deja de recibir).
- El fix de la cuña (ONG legada no activa → 404) quedó dentro del commit `89a1aab` por una edición concurrente del mismo árbol; la lección: no paralelizar implementadores de fixes con otro implementador en el mismo árbol.
- Las aserciones aflojadas de `idor-cases.ts` se apretaron en T13 (no antes), con el costo conocido de un hueco de cobertura de unas horas.

## Riesgos aceptados

- **Caché de 15 s de credenciales** por instancia: tras desconectar o rotar, otra instancia puede servir el secreto viejo hasta 15 s.
- Carrera de una lectura en vuelo contra un `save` (repuebla el caché con el valor viejo por ≤ 15 s) y `saveIntegration` lee-mezcla-escribe sin lock (dos Presidentes simultáneos pueden perder un secreto): baja probabilidad.
- Una ONG que excede su tiempo en un cron **sigue corriendo en segundo plano** (JavaScript no cancela); `inactividad` mira la señal entre conversaciones y no justo antes de enviar.
- `instagram-sync` tiene un techo de **40 ONG por minuto** (el lote); con más, la rotación por `last_polled_at` reparte el turno.
- La medición **falla abierta**: si `usage_bump` falla, el servicio sigue sin contar ni limitar (con `console.error`).
- `verify_token` visible solo por sus últimos 4.
- TGG suspendida cae a `SITE_URL` y lo cachea 30 s (como antes de la fase).
- `usage_bump` acepta `p_n` sin validar (solo lo llama `service_role`).

## Diferidos, por destino

**Fase 6 (plataforma)**
- `plans`, cobro y asignación de plan; UI de límites; alertas persistentes de plataforma (hoy son `console.error`/`console.warn` estructurados).
- Rotación en `inactividad` cuando haya más de ~30 ONG (hoy las ONG del final de la lista pueden quedar sin turno si se agota el presupuesto).
- `limpiar-borradores` no informa `skipped` en la respuesta; `inactividad` reintenta cada minuto `limit_reached` e `integration_missing`.
- `p_n` sin validar y `console.warn` por cada `bump` ≥ 80 % en `usage_bump`.
- Botón "Generar token" de verificación en Ajustes → Integraciones (mejora de UX de la review de G5).
- Los de fases anteriores que ya estaban en F6 (creación de la fila de `tenant_branding`, `getCaja`, etc.).

**Fase 7 (endurecimiento)**
- Marcar la integración como error solo ante fallos de autenticación o configuración (401/403, códigos Graph 190/10/200), no por destinatario inválido o ventana de 24 h cerrada (`send-for-tenant.ts`).
- `no-env.test.ts` solo detecta cadenas literales (`process.env["META_X"]` o la desestructuración pasan); reforzar con regex.
- Huecos del guard "no-env" y quitar la exclusión de `WHATSAPP_CHAT_NUMBER`.
- Guardado de `publicIdentifiers` no atómico; errores de los scripts de migración poco diagnósticos; `rotate` mezcla error de base con conflicto de versión; confirmar el host destino antes de `--yes-hosted`.
- Si `listActiveTenantIds` lanza, la cuña responde 500 en vez de 404 (Meta reintenta; probablemente deseable).
- Tests de scripts solo sobre funciones puras.

**Después del cutover de TGG**
- Retirar la cuña `/api/webhooks/meta` y las variables de Meta de Vercel (paso 9 del runbook).
- Quitar del guard legado las entradas de la cuña y de `platform/tenants.ts` que dejen de hacer falta.
- Medir `instagram-sync` con Graph real y ajustar `IG_SYNC_BATCH` o la frecuencia.

## Qué NO se probó

- **Meta real:** ningún mensaje real de WhatsApp o Instagram, ni verificación del webhook contra una app de Meta, ni envío con un token real. Todo el tráfico a Graph está simulado.
- **Cutover de TGG:** el script `migrate-tgg-integration.ts` se probó solo en simulacro contra la base local, nunca contra el hospedado ni con las credenciales reales de TGG.
- **Medición de `instagram-sync` con Graph real:** la tabla de `limite-ong-por-minuto.md` es una **simulación** de `runFanout` con latencia fija (tiempo escalado 1/20); no mide Graph, ni el costo de `handleEvent`, ni `backfillIgNames`.
- **Claves reales en Vercel:** `INTEGRATIONS_KEK_1` y `INTEGRATIONS_KEK_CURRENT` no están cargadas ni se generó ninguna clave real; el build usó un centinela.
- 0046 y 0047 contra el hospedado (incluida la verificación de `pgcrypto` en `extensions`).
- Revisión visual de Ajustes → Integraciones en un navegador real (no hay E2E de navegador nuevo; se cubre con pruebas unitarias, de base y E2E HTTP).
- Rotación de KEK con el script contra una base con datos reales.

## Criterios de salida (spec §13, Fase 5)

| Criterio | Estado | Evidencia |
|---|---|---|
| Credenciales de Meta por ONG, cifradas, solo conectado y últimos 4 | ✔ | T1, T2, T10; `integration-secrets.test.ts`, `integrations.db.test.ts` |
| Webhook por ONG con firma propia e identificadores propios, 404 uniforme | ✔ | T6, T13; `webhook.test.ts`, `webhook-e2e.db.test.ts`, `security.e2e.ts` |
| Bot y NLU con medición y topes por ONG | ✔ | T4, T7; `usage.db.test.ts`, `nlu` y `runner` tests |
| Crons en fan-out aislados por ONG, solo ONG activas, doble ejecución idempotente | ✔ | T8, T9; `fanout.test.ts`, `cron-claim.db.test.ts`, casos de ONG colgada |
| §12.7 webhooks y crons (key inexistente, payload cruzado, firma cruzada, replay, ONG que falla o suspendida) | ✔ | T13: `webhook-e2e.db.test.ts`, `app-idor.db.test.ts`, E2E con secret válido |
| Variables de Meta por instalación fuera del código | ✔ | T5 (`no-env.test.ts`); `.env.example` sin ellas |
| Límite de ONG por minuto documentado | ✔ | `limite-ong-por-minuto.md` (simulación) |
| TGG migrada a su integración sin cortar mensajes | **Pendiente (del usuario)** | Script y runbook listos; la conmutación real es del usuario |
