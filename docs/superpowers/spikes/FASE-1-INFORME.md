# Fase 1 — Informe de salida (2026-12-03)

Rama `feat/miong-fase-0` (la misma de la Fase 0: un solo PR final). Commits de la fase: del `47828e5` (primer commit de T1; antes está `2fb0b96`, el commit del plan) al último commit de T10. Todo corrió contra Supabase local. **No se tocó el proyecto hospedado ni se hizo push.**

## En una línea

La base ya separa los datos por ONG: cada tabla tiene `tenant_id`, la RLS restrictiva impide ver o escribir datos de otra ONG, las claves foráneas no pueden cruzar de ONG y The Green God es la ONG n.º 1. La app sigue funcionando igual. La reversa y los respaldos se ensayaron con datos.

Migraciones nuevas:

| Migración | Qué hace |
|---|---|
| 0026 | Tablas `tenants`, `tenant_domains`, `tenant_counters`; `current_tenant_id()`; TGG como ONG n.º 1 |
| 0027 | `tenant_id` en las 29 tablas (relleno con TGG, `NOT NULL`, FK, índice, triggers) y alta de perfil por `app_metadata` |
| 0028 | Unicidades por ONG, 47 FK compuestas, `business_settings` con PK `(tenant_id, key)`, tickets por ONG |
| 0029 | RLS forzada + política restrictiva `tenant_isolation`, rol `tenant_service`, `anon` sin privilegios |
| 0030 | Funciones de rol, RPC y triggers que exigen la ONG del token |
| 0031 | Storage por carpeta de ONG (`<tenant_id>/…`) |
| 0032 | `app_metadata.tenant_id` en los usuarios existentes; alta de perfil estricta |
| 0033 | La clave de contador `'ticket'` queda reservada para el trigger de dispensas |

## Criterios de salida (spec §13, Fase 1)

| Criterio | Estado | Evidencia |
|---|---|---|
| `tenants` / `tenant_domains` / `tenant_counters` | ✔ | 0026; `tenancy-core.db.test.ts` |
| `tenant_id` en todas las tablas (expandir/contraer, §14) | ✔ | 0027; verify: "tenant_id NOT NULL en las 29 tablas" |
| FK compuestas | ✔ | 0028; verify: "47 de 47 FK entre tablas de negocio son compuestas", "0 huérfanas y 0 referencias a otra ONG" |
| Unicidades por ONG | ✔ | 0028; verify: "todas las unicidades de negocio son por ONG"; `keys.db.test.ts` |
| `current_tenant_id()` y políticas restrictivas | ✔ | 0026/0029; verify: "RLS activada y forzada + tenant_isolation en todas" |
| Funciones de rol y RPC reescritas | ✔ | 0030; `functions.db.test.ts`, `medico-guards.db.test.ts` |
| Storage por prefijo | ✔ | 0031; `storage.db.test.ts`; verify: "0 objetos sin prefijo" |
| `anon` revocado | ✔ | 0029; verify: "anon sin privilegios"; guardia con línea base `[]` |
| TGG = ONG n.º 1 con `tenant_id` rellenado | ✔ | 0026/0027; ensayo con datos (abajo) |
| **Suite §12.1–12.4 completa y verde** | ✔ | `pnpm test:db`: 14 archivos, **267 tests** verdes |
| **App actual funcionando sin cambios visibles** | ◐ | `pnpm test` **1190** verdes, `tsc` y `lint` sin errores. **No** se hizo prueba manual en el navegador. Hay una diferencia visible conocida: las sesiones abiertas antes de 0032 ven "Acceso denegado" hasta volver a entrar (ver bloqueos). |
| **Backups y plan de reversa probados** | ✔ | `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` (abajo) y `docs/runbooks/tenancy-rollback.md` |

### Evidencia (salidas recortadas)

Tests y chequeos (después de `pnpm db:reset`):

```text
$ pnpm test:db
 Test Files  14 passed (14)
      Tests  267 passed (267)
$ pnpm test
 Test Files  104 passed (104)
      Tests  1190 passed (1190)
$ npx tsc --noEmit          -> sin salida (exit 0)
$ pnpm lint                 -> 13 problems (0 errors, 13 warnings)   (ninguno en archivos de esta tarea)
$ cat supabase/tests/isolation/gaps.baseline.json
[]                          (la Fase 0 arrancó con 309 brechas)
```

Verificación de integridad sobre la base local (`scripts/verify-tenant-migration.sql`, solo lectura):

```text
$ psql "$DB_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql
PASS  ONG The Green God existe y está activa
PASS  tenant_id NOT NULL en las 29 tablas de negocio
PASS  ninguna fila con tenant_id nulo o de una ONG inexistente
PASS  todas las FK de public están validadas
PASS  ninguna FK simple entre tablas de negocio
PASS  47 de 47 FK entre tablas de negocio son compuestas (tenant_id, col)
PASS  0 filas huérfanas y 0 referencias a otra ONG en las 47 FK compuestas
PASS  todas las unicidades de negocio son por ONG (empiezan por tenant_id)
PASS  business_settings: clave primaria (tenant_id, key)
PASS  0 duplicados por ONG en las unicidades
PASS  todo usuario con perfil tiene app_metadata.tenant_id = tenant del perfil
PASS  RLS activada y forzada + política restrictiva tenant_isolation en todas las tablas de negocio
PASS  tablas de plataforma con RLS forzada
PASS  anon sin privilegios sobre tablas, vistas ni secuencias de public
PASS  0 objetos de storage sin prefijo de ONG (todos los buckets)
PASS  política restrictiva storage_tenant_prefix en storage.objects
PASS  5 CHECK de rutas guardadas en la carpeta de la ONG (validados)
PASS  contador 'ticket' de cada ONG >= su máximo ticket_number
RESULTADO: PASS (0 FAIL)
```

Ensayo de reversa y respaldo (`scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`, con 50 filas de prueba de TGG en las 29 tablas y en `auth.users`):

```text
== 3. migración hacia adelante con datos (0026..0033)
  RESULTADO: PASS (0 FAIL)
== 4. reversa 0033..0026
  migración más nueva registrada: 0025
  esquema después de la reversa vs 0025: idéntico
  huella C distinta de A en:
    doctors: solo cambia updated_at (las demás columnas son idénticas)
    strains: solo cambia updated_at (las demás columnas son idénticas)
== 5. de nuevo hacia adelante
  RESULTADO: PASS (0 FAIL)
  esquema al reaplicar vs primera migración: idéntico
== 6. restaurar los respaldos en bases aparte y comparar
  pre:  conteos y md5 idénticos a la base de origen (30 tablas)
  post: conteos y md5 idénticos a la base de origen (30 tablas)
```

Además, sin datos, cada bloque de reversa se aplicó por separado y su esquema se comparó con el de la migración anterior (`supabase db reset --version 00NN`): **0 diferencias en los 8 bloques**.

### Qué se ensayó y qué solo está escrito

| Ensayado de verdad | Solo documentado |
|---|---|
| Reversa por SQL 0033→0026 con datos de TGG: datos idénticos salvo `updated_at` de 2 filas (lo explica el runbook) | Mover los **archivos** de storage de vuelta (en local no hay archivos) |
| Esquema idéntico al de 0025 tras la reversa, y cada bloque contra su migración anterior | Restaurar el respaldo **sobre el mismo proyecto** hospedado (se restauró en una base nueva del mismo servidor local) |
| Volver a migrar sobre los datos revertidos (verify en PASS, mismo esquema) | Reversa con datos de una segunda ONG: no es posible, los bloques 0028/0027 cortan y el runbook manda a restaurar el respaldo |
| `backup-local.sh` antes y después de migrar, restaurado y comparado (conteos y md5) | Cualquier cosa en el proyecto hospedado |

### La guardia "solo local" del script

- `rollback` y `rehearsal` modifican la base, así que piden `--yes-local`. Sin ese flag no hacen nada.
- Sin `DATABASE_URL`, el script usa la base de `supabase start`. Con `DATABASE_URL`, acepta solo `postgresql://usuario[:clave]@HOST:puerto/base`, donde HOST es `127.0.0.1`, `localhost` o `[::1]`, en minúsculas y sin nada después del nombre de la base.
- Rechaza parámetros (`?host=`, `?hostaddr=`), listas de hosts, otro esquema, mayúsculas, hosts parecidos y una `@` de más. Antes de conectar borra `PGHOST`, `PGHOSTADDR`, `PGSERVICE` y `PGSERVICEFILE`.
- `bash scripts/test-rollback-guard.sh` prueba 20 casos (4 aceptados, 16 rechazados): 0 fallas.
- **Límite:** la guardia mira el texto de la URL, no adónde llega la conexión. Un túnel SSH o un port-forward en `127.0.0.1` hacia producción la engaña.

## Bloqueos de release (no desplegar sin esto)

1. **No desplegar 0029 sin 0030 y 0032.** Con 0029 sola, las RPC `security definer` viejas (`advance_case`, `create_case`, `requeue_reminders`, `finance_register_member_payment`) aceptan ids de otra ONG. Y sin 0032, los usuarios no tienen `tenant_id` en el token y no ven nada.
2. **Mover los archivos de storage antes de 0031**, con `docs/runbooks/storage-prefijo-ong.md` y subidas congeladas. Si quedan archivos sin carpeta de ONG, 0031 se frena.
3. **Ensayar el relleno sobre una copia de la base real** antes de producción. Hoy solo se ensayó con datos de prueba.
4. **Sesiones abiertas:** después de 0032 los tokens viejos no traen `tenant_id`. Esos usuarios ven **"Acceso denegado"** hasta volver a iniciar sesión (o hasta que se renueve el token, ~1 h). Hay que forzar el re-login y avisar.
5. **Sin verificar en el proyecto hospedado:**
   - que acepte tokens HS256 con rol `tenant_service` (spike S1, solo probado en local);
   - que `postgres` tenga `bypassrls` (las funciones `security definer` dependen de eso);
   - que se pueda mover `btree_gist` al esquema `extensions`.
6. **Supabase Free no tiene backups automáticos.** Antes del primer dato real: plan Pro con backups, o respaldo propio programado y probado (`backup-restore.md`). El respaldo actual no incluye los archivos de storage.

## Rulings de la fase (decisiones tomadas sin consultar)

| Tarea | Decisión | Costo si está mal |
|---|---|---|
| Plan | `handle_new_user` mínimo pasa a T3 (tenant de `app_metadata`); T8 lo vuelve estricto | T3 un poco más grande |
| Plan | Tickets con trigger `assign_ticket_number()` (definer, sin parámetros, usa `NEW.tenant_id`); `next_tenant_counter(p_key)` queda para la ONG del token | Dos caminos para el contador |
| Plan | Sin worktree: la rama `feat/miong-fase-0` lleva Fase 0 y 1 para un único PR | PR grande |
| T1 | Las cuentas de finanzas para A/B/C se siembran recién al final de T4 (antes `finance_accounts` tenía `UNIQUE(kind)` global) | T3 con menos cobertura de siembra |
| T2 | `DEFINER_TENANT_PARAM_ALLOWED = [tenant_is_active]` en la guardia (definer con `p_tenant`, solo lee el estado) | Una excepción puntual explícita |
| T2 | `vitest.db` con `fileParallelism: false` (las siembras usan ids fijos) | Suite más lenta |
| T2 | 0026 se editó en lugar (no estaba aplicada fuera de local) en vez de crear 0026b | Ninguno mientras la rama no se publique |
| T2 | `next_tenant_counter` pasa a definer **sin** parámetro de tenant (toma `current_tenant_id()`) | — (cumple §6.2) |
| T2 | `tenant_default_fallback` también definer (sin parámetros, `search_path` fijo) para que anon/authenticated lo ejecuten | Revisarlo si cambia cómo se lee el JWT |
| T3 | GoTrue inserta sin `app_metadata` y lo escribe después: perfil creado por el trigger `on_auth_user_tenant_set`; sin tenant conocido no hay perfil | Usuario sin perfil = sin acceso (falla cerrada) |
| T3 | `handle_new_user` sin fallback: perfil solo con `app_metadata` válido. En T3 `valid_app_tenant` aceptaba una ONG en cualquier estado; desde T8 (0032) solo `active` o `provisioning` | Ídem; una ONG `suspended`/`cancelled` no recibe perfiles nuevos |
| T4 | Sin `next_tenant_counter_for(tenant)`: el trigger hace el upsert con `NEW.tenant_id` | — (evita definer con parámetro de tenant) |
| T4 | No hay funciones SQL que lean `business_settings` por clave; el riesgo está en `src/` (ver "Huecos de la app") | Lecturas con varias filas cuando haya 2+ ONG |
| T5 | Restrictiva `TO public`; `tenant_service` con grants reales y permisiva acotada al tenant del token; sin `TRUNCATE`; `current_tenant_id` lee los claims directo; `btree_gist` a `extensions` | Revisar en el hospedado (bloqueo 5) |
| T5 | La fuga por las 4 RPC definer se arregló en T6, no en T5 | Ventana de fuga solo en local; mitigada por el bloqueo 1 |
| T5 | `tenant_service_all` `FOR ALL` en 29 tablas (acotada a la ONG) se recorta en la Fase 3 al implementar `getTenantDb` | Hoy firmar ese token exige el secreto JWT |
| T7 | 0031 no renombra `storage.objects`: aborta si hay objetos sin prefijo; las rutas guardadas en la base sí se reescriben | Hay que mover archivos antes (bloqueo 2) |
| T7 | `tenant_service` no tiene privilegios en el esquema `storage`: con ese token la API de Storage no opera; el servidor usa `service_role` o URL firmadas | Si un flujo de servidor necesita storage con `tenant_service`, hay que otorgarlo en una migración nueva |
| T7 | 0031 se editó en lugar en la ronda de correcciones (no estaba publicada). Nombre final: `0031_tenant_storage.sql` | Ninguno mientras la rama no se publique |
| T7 | Las acciones de subida siguen con cliente admin (`service_role`); el aislamiento real de storage del servidor depende de la Fase 3 | Hasta la Fase 3, el servidor podría escribir en otra carpeta si un bug arma mal la ruta |
| T8 | Fixture C: se siembra en `provisioning` (para poder crearle usuarios) y después se suspende | Los tests de C prueban una ONG suspendida, no una en `provisioning` |
| T8 | Sesiones previas a 0032 → "Acceso denegado" hasta re-login; la mitigación (`refreshSession` en el proxy) va a la Fase 2/3 | Usuarios de TGG ven acceso denegado hasta volver a entrar |
| T10 | Reversa por SQL solo con TGG; con 2+ ONG, restaurar el respaldo. Los bloques de reversa viven en el runbook y el script los lee de ahí | Si alguien edita el runbook, cambia la reversa (es a propósito: una sola fuente) |
| T10 | La reversa de 0029 devuelve a `anon` sus privilegios de antes (los default de Supabase) | Reabre lo que 0029 cerró; solo tiene sentido al volver hasta 0025 |

## Menores diferidos

- **Tests:** `fixtures.db.test.ts:70` borra `finance_accounts` en una transacción frágil con datos reales; `rest.ts` usa `2>/dev/null` y oculta por qué falla `supabase status`; test "(d)" de T3 acepta filas de cualquier ONG; "TGG continúa desde el máximo" no ejercita datos reales (0 = 0); el upsert REST de T4 suspende A/B (depende de `fileParallelism: false`); el insert de B como paciente cae por política de rol y no por la restrictiva; el caso "sin ONG en el token" solo cubre `advance_case`; `requeue_reminders` sin eventos no compara el mismo error; en `full-matrix` y `rls-matrix` los inserts rechazados usan `return=representation` (usar `insertMinimal`); roles sin permiso fallan por política de rol; la comparación de RPC solo discrimina con presidente/administración; `loadSchemaInfo` ignora índices únicos por expresión; los tests de rendimiento dependen del plan del planificador; expiración de URL firmada sin test (§12.7).
- **Base:** caché por transacción de `tenant_is_active` (§6.1) no implementada; `current_tenant_id` podría exigir además `current_user = 'tenant_service'` para el claim de primer nivel; falta trigger de `updated_at` en `tenants`/`tenant_domains`; `next_tenant_counter` acepta cualquier clave de un usuario autenticado (salvo `'ticket'`); `sole_active_tenant` y `tenant_is_active` exponen el UUID/estado de la ONG; `current_tenant_id` da error 500 con claims que no son JSON (igual cierra); `ticket_number` se puede cambiar con `UPDATE`; `SET NULL (col)` exige PG ≥ 15; los default privileges de `supabase_admin` siguen dando permisos a `anon` en objetos nuevos (la guardia lo detecta); id mal formado da error de conversión a uuid; `create_case` acepta cualquier `created_by` de la misma ONG (ya era así); regex/cast a uuid sin `CASE` en `handle_user_tenant_set` y en el relleno (igual falla cerrado); un `app_metadata` que no es objeto se reemplaza; un perfil inactivo lee su propia fila.
- **Storage:** el `CHECK` de rutas solo mira el primer segmento (`TGG/../B/x` pasa el CHECK; lo frena `isTenantPath` en la app); `listLandingImages`: `tenantPath(f.name)` lanza con un nombre raro y podría tirar la lista entera; buckets públicos legibles por ruta (decisión consciente).
- **App y UI:** errores `account/supplier/supply_not_found` muestran un mensaje genérico; la guardia no lee el cuerpo de las funciones (se revisó a mano).
- **Usuarios:** los de una ONG en `provisioning` tienen perfil pero no ven nada hasta activarla (documentarlo en el alta); email único global (Fase 2, alias §7.1); signup público activo en `config.jsonc`.

## Huecos de la app que quedan para otras fases

Hoy funcionan porque hay **una sola ONG activa**. Con dos, fallan (cerrado, no cruzan):

- **Lecturas de `business_settings` por clave con cliente admin** (`.eq("key").maybeSingle()`; con 2+ ONG devuelven varias filas). Fases 3/4 (`getTenantDb`):
  - `src/app/admin/dispensario/[id]/ticket/route.ts:41`
  - `src/lib/site-copy/public.ts:10`
  - `src/lib/turnos/public-booking.ts:52`
  - `src/lib/bot/runner.ts:99`
  - `src/lib/asociacion/submit.ts:13`
  - `src/lib/time/zone.ts:52`
  - `src/lib/org/public-contact.ts:14` y `:37`
  - `src/lib/landing/public-media.ts:12`
- **`recordInbound`** (`src/lib/meta/inbox.ts:22`) inserta con cliente admin y depende del fallback `sole_active_tenant()`: con dos ONG activas el insert falla. Fase 5 (webhook por `webhookKey`).
- **Acciones de subida con cliente admin** (`service_role`, saltean la RLS de storage): `src/app/admin/ajustes/documentos/actions.ts`, `src/app/admin/ajustes/imagenes/actions.ts`, `src/app/admin/finanzas/insumos/actions.ts`, `src/app/admin/medicos/actions.ts`, `src/app/admin/catalogo/actions.ts`. Fase 3.
- **Fallback temporal** `tenant_default_fallback` + `sole_active_tenant`: se retira en la Fase 3.

## Políticas que sobran (borrar)

- `profiles: staff lee directorio` (la spec §6.2 pide quitarla).
- `public_read_published_strains` (`TO anon`: muerta, `anon` ya no tiene privilegios).
- `tenant_service_all` `FOR ALL` en las 29 tablas: recortar a lo que necesita cada flujo (§6.3), en la Fase 3.

## Arrastres por fase

- **Fase 2 (identidad):** decidir el signup público (`enable_signup: true` en `config.jsonc`; falla cerrado pero junta usuarios sin perfil); email único global → alias (§7.1); `refreshSession` en el proxy cuando el JWT no trae tenant.
- **Fase 3 (ruteo y `getTenantDb`):** `getTenantDb` con planes A y B tras la misma interfaz; PostgREST acepta tokens hasta 30 s después de vencidos (definir el TTL con ese margen); recortar `tenant_service_all`; reemplazar el cliente admin en las lecturas y subidas de arriba; retirar el fallback.
- **Fase 6 (plataforma):** `asPlatform` / `platform_admin` en los tests (hoy no existe rol de plataforma). El ledger de T9 decía Fase 5, pero en la spec §13 la Fase 5 es integraciones, bot y crons, y el panel de plataforma es la Fase 6. **Excepción:** el "superadmin base con MFA" es de la Fase 2.
- **Fase 6 (aprovisionamiento, misma fase):** sembrar las categorías de sistema `'Cuotas de socios'` e `'Insumos'` (sin ellas `finance_register_member_payment` falla con `finance_movements_category_ck`) y las cuentas de finanzas por defecto (efectivo, banco, mercadopago).
- **Fase 7 (endurecimiento):** índices compuestos `(tenant_id, …)` en los hijos de FK compuestas; borrar `dispensation_ticket_seq`; chequeo en CI de que la línea base de brechas no crece; respaldo de los archivos de storage.

## Riesgos nuevos

- **El secreto JWT firma todo.** Para `tenant_service` hay que firmar con el secreto del proyecto, el mismo que permite fabricar un token `service_role`. Debe vivir solo en el servidor. Ver si el hospedado permite una clave dedicada.
- **Estados intermedios peligrosos.** Las migraciones se despliegan y se revierten en bloque (0026–0033). Por ejemplo, 0029 sin 0030 cruza de ONG.
- **`updated_at` no es reversible** para filas con rutas de storage (0031 lo pisa).
- **La reversa por SQL deja de servir** apenas haya datos de una segunda ONG: desde ese momento, solo restaurar el respaldo.

## Acciones del responsable

1. Revisar este informe y los rulings.
2. Antes de desplegar: confirmar en el hospedado los tres puntos del bloqueo 5 y el plan con backups (bloqueo 6).
3. Programar la ventana del despliegue: mover archivos, migrar, forzar re-login y avisar a los usuarios.
