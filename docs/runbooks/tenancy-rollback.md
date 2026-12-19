# Reversa de la migración multi-ONG (0026–0043)

Este documento explica cómo deshacer las migraciones de la Fase 1 (0026 a 0034) y de la Fase 2 (0035 a 0037, identidad por ONG), y qué partes **no** se pueden deshacer.

Hay dos caminos:

| Camino | Cuándo usarlo |
|---|---|
| **A. Restaurar el respaldo** tomado justo antes de migrar | Es el camino por defecto en producción, y el **único** si ya hay datos de una segunda ONG. Ojo: se pierde todo lo cargado después de migrar. |
| **B. Reversa por SQL** (los bloques de abajo, de 0043 a 0026) | Solo si en la base hay **únicamente** filas de The Green God. Sirve cuando no se quiere perder lo cargado después de migrar. |

Las dos se ensayaron en local el 2026-12-03 (ver "Ensayo"). Los bloques de la Fase 2 se ensayaron el 2026-12-04 (ver "Ensayo de la Fase 2").

## Antes de empezar (los dos caminos)

1. **Ventana de mantenimiento.** Pausá el proyecto en Vercel o publicá una página de mantenimiento. Nadie escribe durante la reversa.
2. **El código va junto con la base.** Publicá el código que corresponde al punto al que volvés:
   - **Reversa completa (hasta 0025):** el código **anterior a la Fase 1** (el que no usa `tenantPath` ni pone `app_metadata.tenant_id` al crear usuarios).
   - **Reversa solo de la Fase 2 (hasta 0034):** el código **anterior a la Fase 2**, es decir, el de la Fase 1 (ver "Fase 2: antes de revertir 0035").

   Código nuevo con base vieja, o al revés, no funciona.
3. **Respaldo nuevo** de la base y del storage justo antes de revertir (`docs/runbooks/backup-restore.md`). Si la reversa sale mal, se vuelve a este respaldo.
4. Corré `scripts/verify-tenant-migration.sql` y guardá la salida (conteos por tabla).

## Camino A: restaurar el respaldo

1. Restaurá el respaldo tomado **antes** de aplicar 0026 (en Supabase Pro: restauración del panel; en local o en un proyecto nuevo: `pg_restore` como dice `backup-restore.md`).
2. Lo que se cargó **después** de migrar se pierde. Si hay que conservarlo, exportalo antes por tabla y volvé a cargarlo a mano sin la columna `tenant_id`.
3. Los archivos de storage: si ya se movieron a `<TGG>/…`, hay que devolverlos a la ruta vieja (ver "Qué no se revierte con SQL").
4. Compará los conteos por tabla con los guardados antes de migrar.

## Camino B: reversa por SQL

**Condición:** solo filas de The Green God (`00000000-0000-4000-8000-000000000001`). Los bloques 0028 y 0027 lo comprueban y cortan si hay otra ONG.

**Orden:** de la más nueva a la más vieja: 0043, 0042, 0041, 0040, 0039, 0038, 0037, 0036, 0035, 0034, 0033, 0032, 0031, 0030, 0029, 0028, 0027, 0026. Cada bloque es una transacción: si algo falla, ese bloque no deja nada a medias. Cada bloque borra su fila de `supabase_migrations.schema_migrations`, así que después `supabase migration up` puede volver a aplicarla.

**Los estados intermedios no son para usar.** Solo hay tres estados seguros: todo aplicado (0043), solo la Fase 1 (0034, con el código de la Fase 1) o nada aplicado (0025). En el medio hay combinaciones peligrosas, por ejemplo 0029 sin 0030 (las funciones viejas cruzan de ONG) o 0030 revertida con la RLS de 0029 todavía puesta.

En local, el script hace todo. Las dos acciones modifican la base, así que piden confirmar con `--yes-local`:

```bash
scripts/rollback-tenancy-rehearsal.sh rollback --yes-local     # aplica los 18 bloques (0043..0026) sobre la base local
scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local    # ensayo completo con datos (ver "Ensayo")
bash scripts/test-rollback-guard.sh                            # prueba la guardia "solo local" (no se conecta)
```

**Qué hace la guardia "solo local":**

- Sin `DATABASE_URL`, usa la base de `supabase start`.
- Con `DATABASE_URL`, acepta solo esta forma exacta, en minúsculas y sin nada después del nombre de la base: `postgresql://usuario[:clave]@HOST:puerto/base`, donde HOST es `127.0.0.1`, `localhost` o `[::1]`.
- Rechaza todo lo demás: parámetros como `?host=` o `?hostaddr=` (libpq los usaría como host real), listas de hosts (`127.0.0.1,otro`), otro esquema, mayúsculas, hosts parecidos (`localhost.evil.com`) y una `@` de más.
- Antes de conectar borra `PGHOST`, `PGHOSTADDR`, `PGSERVICE` y `PGSERVICEFILE`, para que ninguna variable de entorno cambie el host.
- **Límite:** la guardia mira el texto de la URL, no adónde llega la conexión. Si `127.0.0.1` o `localhost` llevan a otra máquina (túnel SSH, port-forward, `/etc/hosts`), el script no se da cuenta. No lo uses con túneles abiertos hacia producción.

En un entorno real, cada bloque se corre a mano con `psql -v ON_ERROR_STOP=1`, revisando la salida antes de seguir con el siguiente.

### Qué no se revierte con SQL

| Qué | Por qué | Qué hacer |
|---|---|---|
| **Archivos de storage** movidos a `<TGG>/…` | Cambiar la fila de `storage.objects` con SQL no mueve el archivo físico: el archivo quedaría roto. | Antes del bloque 0031, mover los archivos de vuelta con la API de Storage: el mismo script de `storage-prefijo-ong.md`, con origen y destino al revés. El bloque 0031 corta si encuentra archivos con carpeta de ONG. |
| **`updated_at`** de médicos con foto y de genéticas con imagen | 0031 reescribe `doctors.avatar_url` y `strains.image_url` con los triggers activos, y el trigger de `updated_at` pone la hora de la migración. La hora vieja no queda guardada en ningún lado. | Nada: es un dato informativo. Si importa, sale del respaldo. |
| **Sello `app_metadata.tenant_id`** en los usuarios | El bloque 0032 lo quita. Pero los JWT ya emitidos lo siguen trayendo hasta que vencen (~1 h). | No hace falta hacer nada: con el código viejo el sello no se usa. Dejarlo también es inofensivo. |
| **Valor de la secuencia de tickets** | Después de 0028 los tickets salen del contador por ONG, no de la secuencia. | El bloque 0028 deja la secuencia en el máximo ticket emitido, así el próximo no choca. |
| **Datos de otra ONG** | Sin `tenant_id` no se sabe de quién es cada fila, y las unicidades globales pueden chocar. | No hay reversa por SQL. Camino A. |
| **Privilegios de `anon`** | El bloque 0029 los devuelve tal como estaban (los de Supabase por defecto). Eso **reabre** lo que 0029 había cerrado. | Es el estado de antes. Solo tiene sentido si se vuelve hasta 0025. |
| **Default privileges de `supabase_admin`** | 0029 no los pudo cambiar (sin permiso), así que la reversa tampoco los toca. | Nada. |

### Después de revertir

1. Comprobá que la base quedó en 0025 (o en 0034 si solo revertiste la Fase 2): `select version from supabase_migrations.schema_migrations order by 1 desc limit 1` debe dar `0025` (o `0034`).
2. Compará los conteos por tabla con los guardados en el paso 4 de "Antes de empezar".
3. Probá a mano: entrar como presidente, ver socios, registrar una dispensa, ver una foto de médico.
4. Volvé a habilitar el sitio.

### Volver a aplicar hacia adelante

`supabase migration up` (en local) aplica de nuevo 0026 a 0037 sobre los datos existentes (0035 vuelve a pasar a todos los usuarios a alias, sin tocar la contraseña). Antes, como en la primera vez, hay que mover los archivos de storage (`storage-prefijo-ong.md`). Después: `scripts/verify-tenant-migration.sql` tiene que dar `RESULTADO: PASS`, y quienes tenían sesión de antes de 0032 tienen que volver a iniciar sesión (sin eso ven "Acceso denegado" hasta que se renueva el token). Las sesiones no se cortan por 0035: el usuario y la ONG del token no cambian.

## Ensayo (2026-12-03, Supabase local)

Se ensayaron las dos cosas en Supabase local (PostgreSQL 17.12), con datos de prueba de The Green God en todas las tablas: 30 conjuntos (29 tablas de `public` y `auth.users`), 50 filas. Hay socios, turnos, expedientes, dispensas con ticket, una foto de médico, una genética con imagen, la portada con imágenes, un documento, una compra con comprobante y un cobro de cuota. Los datos están en `scripts/tenancy-rehearsal-dataset.sql`.

Comando: `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`. Resultado (recortado):

```text
== 1. base en 0025 + datos de TGG            -> huella A: filas y md5 por tabla
== 2. respaldo antes de migrar               -> OK: db-….dump (440K) sha256=…
== 3. migración hacia adelante con datos (0026..0033)
  versión: 0033
  RESULTADO: PASS (0 FAIL)                    (verify, con los conteos de A como esperados)
  tablas que cambiaron con la migración (sin contar tenant_id):
    auth.users business_settings doctors org_documents purchases strains   (sello y rutas con <TGG>/)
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

Qué quedó probado:

- **Reversa por SQL (camino B), con datos:** los datos de TGG quedan idénticos a los de antes de migrar. La única diferencia es `updated_at` en las filas de `doctors` y `strains` cuyas URL reescribió 0031 (ver la tabla de arriba). El esquema queda idéntico al de 0025.
- **Cada bloque por separado, sin datos:** se aplicó cada bloque sobre la base migrada y se comparó el esquema (pg_dump de `public`, `auth` y `storage`, más extensiones, el rol `tenant_service` y los default privileges) con el de la migración anterior (`supabase db reset --version 00NN`). Los 8 bloques dan 0 diferencias. Para comparar, se ordenaron las líneas: pg_dump lista los permisos en otro orden después de volver a otorgarlos.
- **Volver a aplicar:** `supabase migration up` sobre los datos ya revertidos vuelve a migrar bien (verify en PASS) y deja el mismo esquema que la primera vez.
- **Respaldo y restauración (camino A):** `scripts/backup-local.sh` antes y después de migrar. Cada respaldo se restauró en una base aparte del mismo servidor. Conteos y md5 de las 30 tablas iguales a los de la base de origen. Hubo un solo error de `pg_restore`, esperado e inofensivo: `schema "public" already exists`.

Qué **no** quedó probado:

- **Archivos de storage:** en local no hay archivos (el bloque 0031 solo comprueba que no queden archivos con prefijo).
- **Restauración sobre el mismo proyecto:** el camino A se ensayó restaurando en una base nueva, no pisando la base del proyecto. En Supabase hospedado eso se hace desde el panel (plan Pro) o en un proyecto nuevo.
- **Proyecto hospedado:** no se tocó. Tampoco se probó la reversa con datos de una segunda ONG, porque no es posible: los bloques 0028 y 0027 cortan.

## Ensayo de la Fase 2 (2026-12-04, Supabase local; repetido después de los ajustes finales de 0035)

**1. Cada bloque por separado, con un usuario real de TGG.** Base en 0034 y un usuario creado por GoTrue con su email real y contraseña (como los de producción). Después, `supabase migration up` (0035–0037) y los bloques 0037, 0036 y 0035 uno por uno. El esquema se compara con `supabase db reset --version 00NN`, igual que en la Fase 1.

```text
antes:      presi-legacy@example.com  provider_id = id del usuario  hash=738bca98…
            login con el email real: 200
con 0035:   u_cd652d82-…@t-000000000000.id.miong.invalid  (uuid aleatorio: no contiene el id del usuario)
            provider_id = id del usuario (sin cambios)  hash=738bca98… (el mismo)
            login con el alias: 200   login con el email real: 400
reversa 0037: esquema idéntico a 0036
reversa 0036: esquema idéntico a 0035
reversa 0035: esquema idéntico a 0034
después:    presi-legacy@example.com  meta.email e identities con el email real, provider_id = id  hash=738bca98…
            login con el email real: 200   login con el alias: 400
reaplicar:  supabase migration up → 0037; el usuario recibe un alias nuevo (otro uuid aleatorio) y entra con él (200)
```

**2. Ensayo completo con datos** (`scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`, ahora de 0037 a 0026). Con 0035–0037 aplicadas, `verify` da `RESULTADO: PASS (0 FAIL)` y la reversa 0037..0026 deja el esquema idéntico a 0025. La huella de datos de TGG queda igual a la de antes de migrar, incluido `auth.users` (id, email y `app_metadata`). Como en la Fase 1, la única diferencia es `updated_at` en `doctors` y `strains`. Los respaldos pre y post se restauran con conteos y md5 idénticos (30 y 34 tablas).

`scripts/verify-tenant-migration.sql` ahora conoce las tablas de plataforma de 0035 (`platform_admins`, `password_resets`, `login_throttle`) y acepta la unicidad global de `tenant_users.alias_email`.

## Ensayo de la Fase 3: 0040 y 0041 (2026-12-04, Supabase local)

- **Cada bloque por separado:** base en 0039 y en 0040 (`supabase db reset --version 00NN`), después `supabase migration up` hasta 0041. `rollback-0041` deja el esquema idéntico a 0040 y `rollback-0040` lo deja idéntico a 0039 (mismo `pg_dump` ordenado que usa el script).
- **Ensayo completo con datos** (`scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`, ahora de 0041 a 0026): `verify` da `RESULTADO: PASS (0 FAIL)` al migrar y al reaplicar; la reversa deja el esquema idéntico a 0025 y al reaplicar es idéntico a la primera migración. Datos de TGG iguales a antes de migrar (solo cambia `updated_at` en `doctors` y `strains`, como siempre). Respaldos pre y post restaurados con conteos y md5 idénticos (30 y 35 tablas).
- `scripts/verify-tenant-migration.sql` suma los controles de 0040 (ninguna política FOR ALL para `tenant_service`; sin privilegios en plataforma, `tenant_users` ni vistas) y de 0041 (sin funciones ni triggers del fallback).

## Ensayo de la Fase 3: 0042 y ensayo completo de 0042 a 0026 (2026-12-04, Supabase local)

- `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` ahora empieza la reversa por 0042 (17 bloques, 0042..0026). Resultado: `verify` da `RESULTADO: PASS (0 FAIL)` al migrar y al reaplicar (el control nuevo confirma que `mfa_throttle_hit` y `mfa_throttle_locked_until` solo las ejecuta `service_role`); la reversa deja el esquema idéntico a 0025 y al reaplicar es idéntico a la primera migración; datos de TGG iguales a antes de migrar salvo `updated_at` en `doctors` y `strains`; respaldos pre y post restaurados con conteos y md5 idénticos (30 y 35 tablas). El script informa 1 error de `pg_restore` por respaldo (preexistente, sin efecto sobre conteos ni md5).
- El ensayo recorre los bloques 0038, 0039, 0040 y 0041 (los cuatro existen en este archivo) y el nuevo 0042.

## Ensayo de la Fase 4: 0044 y 0045, ensayo completo de 0045 a 0026 (2026-12-04, Supabase local)

- `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` ahora empieza por 0045 y 0044 (20 bloques). `verify` da `RESULTADO: PASS (0 FAIL)` al migrar y al reaplicar; la reversa deja el esquema idéntico a 0025 y al reaplicar es idéntico a la primera migración. Los dos respaldos se restauran con 1 error de `pg_restore` cada uno (ya pasaba antes y no cambia conteos ni md5).
- `rollback-0045` lo genera `scripts/gen-tenant-service-trim.ts` desde `tenant-service-grants.0043.json` (`usage-scan.test.ts` lo compara). `rollback-0044` borra la tabla `tenant_branding`.

## Ensayo de la Fase 5: 0047 (ensayo completo de 0047 a 0026)

- `scripts/rollback-tenancy-rehearsal.sh` ahora empieza por 0047 (22 bloques). `rollback-0046` borra la tabla `tenant_integrations`; `rollback-0047` borra `usage_bump`, `tenant_usage_daily` y `tenant_limits`. **Ensayo completo corrido el 2026-12-05 (Supabase local):** `verify` PASS (0 FAIL) al migrar y al reaplicar, la reversa 0047→0026 deja el esquema idéntico a 0025, y los dos respaldos se restauran con conteos y md5 idénticos (30 y 39 tablas). El ensayo destapó dos bugs del propio script de verificación (alias ambiguo en el chequeo 10c y `pgcrypto` creado fuera del esquema `extensions` al restaurar), ya corregidos. Detalle en `FASE-5-INFORME.md`.

## Ensayo de la Fase 6: 0048 (ensayo completo de 0048 a 0026)

- `scripts/rollback-tenancy-rehearsal.sh` ahora empieza por 0048 (23 bloques). `rollback-0048` devuelve `guard_last_presidente` y `finance_movements_immutable` a su definición anterior, borra `set_tenant_status`, `purge_tenant_rows`, las cinco tablas nuevas, las columnas nuevas de `tenants` y el bucket `platform-exports`. Pendiente de correr el ensayo completo (lo corre la última tarea de la Fase 6).

## Ensayo de la Fase 7: 0050 (ensayo completo de 0050 a 0026)

- `scripts/rollback-tenancy-rehearsal.sh` ahora empieza por 0050 (25 bloques). `rollback-0050` borra `finance_account_balances()`; `rollback-0049` borra `quota_usage`, `raise_platform_alert` y las columnas de cupos de `plans` y `tenant_limits`. Desde la Fase 7 el script empieza por 0050.

## Bloques de reversa

Cada bloque está copiado del esquema real de la migración anterior (por ejemplo, las funciones del bloque 0030 son las que había en la base con 0029 aplicada). El script `scripts/rollback-tenancy-rehearsal.sh` lee los bloques directamente de este archivo: si se cambia un bloque, se cambia acá.

Desde la Fase 2, el script empieza por 0037, 0036 y 0035 (identidad por ONG) y sigue con los de la Fase 1. Para volver **solo** a la Fase 1 (base en 0034), se corren únicamente los bloques 0037, 0036 y 0035. Desde la Fase 3, el script empieza por 0042, 0041, 0040, 0039 y 0038 (y los bloques de la Fase 3 van antes que los de la Fase 2). Desde la Fase 4 empieza por 0045, 0044 y 0043. Desde la Fase 5 empieza por 0046. Desde la Fase 6 empieza por 0048.

### 0054: ficha profesional del médico (Fase 8)

**Antes de correr este bloque:** primero revertí el código (Configuración del médico). Recién después corré el bloque.

Qué **se pierde**: los datos personales, de matrícula y la lista `documents` de cada médico. **Hacé un respaldo antes** (`select id, dni, cuit, email, phone, birth_date, address, city, province, matricula_jurisdiction, university, degree_title, graduation_year, reprocann_prescriber, bio, documents from public.doctors`). Los archivos de `org-documents/<ONG>/doctor-docs/` no se borran solos.

```sql rollback-0054
-- Reversa 0054: doctors vuelve a sus columnas de 0051.
begin;
alter table public.doctors
  drop column if exists dni,
  drop column if exists cuit,
  drop column if exists email,
  drop column if exists phone,
  drop column if exists birth_date,
  drop column if exists address,
  drop column if exists city,
  drop column if exists province,
  drop column if exists matricula_jurisdiction,
  drop column if exists university,
  drop column if exists degree_title,
  drop column if exists graduation_year,
  drop column if exists reprocann_prescriber,
  drop column if exists bio,
  drop column if exists documents;
delete from supabase_migrations.schema_migrations where version = '0054';
commit;
```

### 0053: integración del módulo clínico (Fase 8)

**Antes de correr este bloque:** primero revertí el código del módulo clínico. Corré este bloque **antes** de `rollback-0052` y `rollback-0051`.

Qué se revierte: la purga vuelve a su definición de 0048 (sin las tablas clínicas), se quitan los índices `*_tenant_id_idx` y los privilegios de `authenticated`. No se pierden datos.

```sql rollback-0053
-- Reversa 0053: purge_tenant_rows vuelve a 0048; sin los índices ni los privilegios de authenticated de las tablas clínicas.
begin;
create or replace function public.purge_tenant_rows(p_tenant uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.tenants%rowtype;
  -- hijos antes que padres (FK); platform_audit_log y platform_alerts no están: se conservan a propósito
  ordered constant text[] := array[
    'messages', 'asociacion_borradores', 'case_events', 'consents', 'lead_events', 'doctor_availability', 'doctor_time_off',
    'purchase_items', 'stock_movements', 'member_payments', 'dispensations', 'reprocann_cases', 'appointments',
    'conversations', 'purchases', 'finance_movements', 'finance_accounts', 'finance_categories', 'supplies', 'suppliers',
    'strains', 'leads', 'members', 'contacts', 'doctors', 'org_documents', 'public_submissions', 'business_settings',
    'profiles', 'password_resets', 'tenant_users', 'login_throttle', 'tenant_branding', 'tenant_counters', 'tenant_domains',
    'tenant_integrations', 'tenant_limits', 'tenant_slug_redirects', 'tenant_usage_daily', 'support_access_grants',
    'support_access_settings'
  ];
  tbl text;
  n bigint;
  uids uuid[];
  result jsonb := '{}'::jsonb;
begin
  select * into t from public.tenants where id = p_tenant for update;
  if not found then
    raise exception 'tenant_not_found' using errcode = 'P0002';
  end if;
  if t.id = '00000000-0000-4000-8000-0000000000ff' or t.slug = '_platform'
     or t.status <> 'cancelled' or t.purged_at is not null or t.purge_after is null or t.purge_after > now() then
    raise exception 'not_purgeable' using detail = 'la ONG tiene que estar cancelada, con el plazo vencido y sin purgar';
  end if;

  -- usuarios de Auth de la ONG (se anotan antes de borrar tenant_users y profiles)
  select coalesce(array_agg(distinct u), '{}') into uids from (
    select auth_user_id as u from public.tenant_users where tenant_id = p_tenant
    union
    select id from public.profiles where tenant_id = p_tenant
  ) x;

  -- un administrador de plataforma que también figura en la ONG no se borra nunca: se aborta (no se saltea en silencio)
  if exists (select 1 from public.platform_admins pa where pa.auth_user_id = any(uids)) then
    raise exception 'purge_admin_user' using detail = 'un administrador de plataforma figura como usuario de la ONG';
  end if;

  perform set_config('app.tenant_purge', 'on', true);
  foreach tbl in array ordered loop
    execute format('delete from public.%I where tenant_id = $1', tbl) using p_tenant;
    get diagnostics n = row_count;
    result := result || jsonb_build_object(tbl, n);
  end loop;
  perform set_config('app.tenant_purge', 'off', true);

  -- filas escritas por otra sesión mientras corría la purga (por ejemplo un mensaje entrante): se vuelven a contar y,
  -- si queda alguna, se aborta SIN marcar purged_at (revierte lo borrado) para poder reintentar
  foreach tbl in array ordered loop
    execute format('select count(*) from public.%I where tenant_id = $1', tbl) into n using p_tenant;
    if n > 0 then
      raise exception 'purge_incomplete' using detail = format('quedaron %s filas en %s: se reintenta', n, tbl);
    end if;
  end loop;

  -- Auth: borrar el usuario no pasa por la guarda del último Presidente porque su perfil ya no existe; así la baja de Auth
  -- queda en la misma transacción (si falla, no se marca purged_at y se reintenta). Los datos propios de Auth
  -- (sesiones, identidades, factores) caen por sus claves foráneas.
  delete from auth.users where id = any(uids);
  get diagnostics n = row_count;
  result := result || jsonb_build_object('auth_users', n);

  update public.tenants set purged_at = now(), updated_at = now() where id = p_tenant;
  return result;
end;
$$;

revoke execute on function public.purge_tenant_rows(uuid) from public, anon, authenticated, tenant_service;
grant execute on function public.purge_tenant_rows(uuid) to service_role;
revoke all on public.clinical_admissions, public.clinical_templates, public.clinical_evolutions, public.clinical_documents from authenticated;
drop index if exists public.clinical_admissions_tenant_id_idx;
drop index if exists public.clinical_templates_tenant_id_idx;
drop index if exists public.clinical_evolutions_tenant_id_idx;
drop index if exists public.clinical_documents_tenant_id_idx;
delete from supabase_migrations.schema_migrations where version = '0053';
commit;
```

### 0052: `tenant_service` para el módulo clínico (Fase 8)

**Antes de correr este bloque:** primero revertí el código (el módulo clínico del médico). Recién después corré este bloque y después `rollback-0051`.

**Si lo hacés al revés**, las pantallas clínicas fallan con "permission denied". No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0045.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0052
-- Reversa 0052: tenant_service vuelve a los permisos de 0045 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0052';
commit;
```

### 0051: módulo clínico del médico (Fase 8)

**Antes de correr este bloque:** primero revertí el código y corré `rollback-0052`. Publicá el código **anterior** al commit del módulo clínico.

Qué **se pierde**: todas las historias clínicas, evoluciones, plantillas y documentos emitidos, y la ruta de firma de cada médico. **Hacé un respaldo antes** (`scripts/backup-local.sh` o `pg_dump` de `clinical_*` y `doctors.signature_path`). Los archivos de `org-documents/<ONG>/clinical/` y `signatures/` no se borran solos.

```sql rollback-0051
-- Reversa 0051: sin el módulo clínico.
begin;
drop table if exists public.clinical_documents;
drop table if exists public.clinical_evolutions;
drop table if exists public.clinical_templates;
drop table if exists public.clinical_admissions;
alter table public.doctors drop constraint if exists doctors_signature_path_tenant;
alter table public.doctors drop column if exists signature_path;
delete from supabase_migrations.schema_migrations where version = '0051';
commit;
```

### 0050: saldos de finanzas por SQL (Fase 7)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Fase 7 que llama a `finance_account_balances()` (saldos por caja). Recién después corré el bloque.

**Si lo hacés al revés**, la pantalla de finanzas falla al pedir los saldos. No hay fuga de datos. Nada se pierde: la función solo calcula.

```sql rollback-0050
-- Reversa 0050: sin la función de saldos (la vista finance_account_balances de 0021 no se toca).
begin;
drop function if exists public.finance_account_balances();
drop index if exists public.tenant_integrations_waba_id_key;
delete from supabase_migrations.schema_migrations where version = '0050';
commit;
```

### 0049: cupos de ONG y alerta atómica (Fase 7)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Fase 7 que usa `quota_usage` y `raise_platform_alert` (cupos de usuarios, socios y almacenamiento, y alertas de plataforma). Recién después corré el bloque.

**Si lo hacés al revés**, los chequeos de cupo y las alertas fallan. No hay fuga de datos.

Qué **se pierde**: los topes `staff_max`, `members_max` y `storage_mb` cargados en `plans` y `tenant_limits`. Si querés conservarlos, guardá antes `select id, staff_max, members_max, storage_mb from public.plans` y lo mismo de `tenant_limits`.

```sql rollback-0049
-- Reversa 0049: sin cupos ni funciones de la Fase 7.
begin;
drop function if exists public.raise_platform_alert(text, text, uuid, text, jsonb);
drop function if exists public.quota_usage(uuid);
alter table public.tenant_limits drop column if exists staff_max, drop column if exists members_max, drop column if exists storage_mb;
alter table public.plans drop column if exists staff_max, drop column if exists members_max, drop column if exists storage_mb;
delete from supabase_migrations.schema_migrations where version = '0049';
commit;
```

### 0048: núcleo de plataforma (Fase 6)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Fase 6 que usa el panel de superadmin (planes, auditoría, alertas, acceso de soporte, cambio de estado y purga de ONG). Recién después corré el bloque.

**Si lo hacés al revés** (código nuevo con 0048 revertida), el panel de plataforma falla porque las tablas y funciones no existen. No hay fuga de datos.

Qué **se pierde**: los planes, **el registro de auditoría completo** (es de solo agregado: no se puede reconstruir), las alertas, los permisos de acceso de soporte y los objetos del bucket `platform-exports`. Las columnas `plan_id`, `purge_after`, `purged_at` y `status_reason` de `tenants` se borran. Si querés conservarlos, exportá antes `select * from public.platform_audit_log`, `platform_alerts`, `plans`, `support_access_settings`, `support_access_grants` y esas columnas de `tenants`. **Una purga ya hecha no se deshace**: las filas de una ONG purgada solo vuelven desde un respaldo.

```sql rollback-0048
-- Reversa 0048: sin el núcleo de plataforma. Las dos guardas vuelven a su definición de antes (las dos de 0030).
begin;
create or replace function public.guard_last_presidente()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'presidente' and old.active
     and (tg_op = 'DELETE' or new.role <> 'presidente' or not new.active) then
    -- un candado por ONG: dos bajas simultáneas en la misma ONG no pueden dejarla sin presidente
    perform pg_advisory_xact_lock(hashtext('guard_last_presidente:' || old.tenant_id::text));
    if not exists (
      select 1 from public.profiles
      where tenant_id = old.tenant_id and role = 'presidente' and active and id <> old.id
    ) then
      raise exception 'ultimo_presidente';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create or replace function public.finance_movements_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Los movimientos de caja no se editan ni se borran: cargá un ajuste.'
    using errcode = '42501';
end;
$$;
drop function if exists public.set_tenant_status(uuid, text, text, int);
drop function if exists public.purge_tenant_rows(uuid);
alter table public.tenants drop column if exists plan_id, drop column if exists purge_after, drop column if exists purged_at, drop column if exists status_reason;
alter table public.tenant_integrations drop column if exists last_inactivity_run_at;
drop table if exists public.support_access_grants;
drop table if exists public.support_access_settings;
drop table if exists public.platform_alerts;
drop table if exists public.platform_audit_log;
drop function if exists public.platform_audit_log_append_only();
drop table if exists public.plans;
-- storage protege el borrado directo: el flag es local a esta transacción
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects where bucket_id = 'platform-exports';
delete from storage.buckets where id = 'platform-exports';
delete from supabase_migrations.schema_migrations where version = '0048';
commit;
```

### 0057: portal de ingreso con cupo

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al portal de ingreso (la compuerta del `proxy`, `/portal` y Ajustes → Ingreso al sitio). Recién después corré el bloque.

**Si lo hacés al revés** (código nuevo con 0057 revertida), la compuerta falla abierto (el sitio queda abierto, con `console.error`) y `/portal` no carga. No hay fuga de datos.

Qué **se pierde**: la configuración del portal y la lista de ingresos gastados (nombre, apellido y hashes). Si querés conservarlos, guardá antes `select * from public.access_entries` y `select * from public.access_portal_config`.

```sql rollback-0057
-- Reversa 0057: sin la función de reclamo ni las tablas del portal (triggers, índices y grants se van con ellas).
begin;
drop function if exists public.claim_access(uuid, text, text, text, text);
drop function if exists public.claim_access(uuid, text, text, text, text, text, text);
drop table if exists public.access_entries;
drop table if exists public.access_portal_config;
delete from supabase_migrations.schema_migrations where version = '0057';
commit;
```

### 0061: código de vinculación en el portal de ingreso

**Antes de correr este bloque:** revertí el código (el formulario del portal manda el código a `claim_access`). Después hay que volver a crear `claim_access` de 5 parámetros con el cuerpo de `0057_access_portal.sql`. Se pierden los hashes de código de los ingresos ya gastados.

```sql rollback-0061
begin;
drop function if exists public.claim_access(uuid, text, text, text, text, text, text);
drop index if exists public.access_entries_link_code_uq;
alter table public.access_entries drop column if exists link_code_hash, drop column if exists link_code_last4;
-- Recrear claim_access(uuid, text, text, text, text) copiando la función de 0057_access_portal.sql, más su revoke/grant.
delete from supabase_migrations.schema_migrations where version = '0061';
commit;
```

### 0058: incorporación de socios

**Antes de correr este bloque:** primero revertí el código (publicá el anterior al commit de la incorporación). Los socios `en_alta` pasan a `activo`; los movimientos de caja con categoría «Alta de socio» se conservan (son inmutables) y la categoría queda.

```sql rollback-0058
-- Reversa 0058: sin onboarding, sin estado en_alta y con el RPC de pagos de 0030.
begin;
drop trigger if exists leads_open_onboarding_trg on public.leads;
drop function if exists public.leads_open_onboarding();
drop function if exists public.finance_register_member_alta(uuid, uuid, numeric, date, text);
drop table if exists public.member_onboarding;
drop function if exists public.onboarding_days(uuid, text);
update public.members set status = 'activo' where status = 'en_alta';
alter table public.members drop constraint members_status_check;
alter table public.members add constraint members_status_check check (status in ('activo', 'inactivo'));

create or replace function public.finance_register_member_payment(
  p_member_id uuid, p_period text, p_account uuid, p_amount numeric, p_paid_on date, p_note text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;
  select next_due_date into v_due from public.members
   where id = p_member_id and tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;
  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'ingreso' and name = 'Cuotas de socios';
  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (v_tenant, p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;
  insert into public.member_payments (tenant_id, member_id, period, amount, movement_id, paid_on, created_by)
  values (v_tenant, p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);
  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end
   where id = p_member_id and tenant_id = v_tenant;
  return v_mov;
end;
$$;

create or replace function public.quota_usage(p_tenant uuid)
returns table (staff bigint, members bigint, storage_bytes bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select count(*) from public.profiles p where p.tenant_id = p_tenant and p.active and p.role <> 'paciente'),
    (select count(*) from public.members m where m.tenant_id = p_tenant and m.status = 'activo'),
    (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
       from storage.objects o where o.bucket_id <> 'platform-exports' and starts_with(o.name, p_tenant::text || '/'));
$$;

delete from supabase_migrations.schema_migrations where version = '0058';
commit;
```

### 0102: `tenant_service` para el módulo contable

**Antes de correr este bloque:** primero revertí el código del módulo contable (cobro de pedidos a la caja, donaciones, conciliación, cuentas). Recién después corré este bloque.

**Si lo hacés al revés**, el cambio de estado de un pedido a «pago verificado», las donaciones, la conciliación y las pantallas de `/admin/contable` fallan con "permission denied". No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0100.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0102
-- Reversa 0102: tenant_service vuelve a los permisos de 0100 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_firmas: select, insert
grant select, insert on public.lead_firmas to tenant_service;
create policy tenant_service_select on public.lead_firmas as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_firmas as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- mcp_audit: select, insert
grant select, insert on public.mcp_audit to tenant_service;
create policy tenant_service_select on public.mcp_audit as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_audit as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_connections: select, insert, update
grant select, insert, update on public.mcp_connections to tenant_service;
create policy tenant_service_select on public.mcp_connections as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_connections as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_connections as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_proposals: select, insert, update
grant select, insert, update on public.mcp_proposals to tenant_service;
create policy tenant_service_select on public.mcp_proposals as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_proposals as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_proposals as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_settings: select, insert, update
grant select, insert, update on public.mcp_settings to tenant_service;
create policy tenant_service_select on public.mcp_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- panel_activity: select, insert, update, delete
grant select, insert, update, delete on public.panel_activity to tenant_service;
create policy tenant_service_select on public.panel_activity as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.panel_activity as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.panel_activity as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.panel_activity as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- patient_login_codes: select, insert, update
grant select, insert, update on public.patient_login_codes to tenant_service;
create policy tenant_service_select on public.patient_login_codes as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_login_codes as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_login_codes as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_order_items: select, insert
grant select, insert on public.patient_order_items to tenant_service;
create policy tenant_service_select on public.patient_order_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_order_items as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_orders: select, insert, update, delete
grant select, insert, update, delete on public.patient_orders to tenant_service;
create policy tenant_service_select on public.patient_orders as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_orders as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_orders as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.patient_orders as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0102';
commit;
```

### 0100: `tenant_service` para las firmas de documentos (`lead_firmas`)

**Antes de correr este bloque:** primero revertí el código (firma de la nota de solicitud de membresía). Recién después corré este bloque y después `rollback-0099` (borrar la tabla).

**Si lo hacés al revés**, el envío de la solicitud de asociación y el detalle del lead fallan con "permission denied". No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0091.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0100
-- Reversa 0100: tenant_service vuelve a los permisos de 0091 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- mcp_audit: select, insert
grant select, insert on public.mcp_audit to tenant_service;
create policy tenant_service_select on public.mcp_audit as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_audit as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_connections: select, insert, update
grant select, insert, update on public.mcp_connections to tenant_service;
create policy tenant_service_select on public.mcp_connections as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_connections as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_connections as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_proposals: select, insert, update
grant select, insert, update on public.mcp_proposals to tenant_service;
create policy tenant_service_select on public.mcp_proposals as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_proposals as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_proposals as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_settings: select, insert, update
grant select, insert, update on public.mcp_settings to tenant_service;
create policy tenant_service_select on public.mcp_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- panel_activity: select, insert, update, delete
grant select, insert, update, delete on public.panel_activity to tenant_service;
create policy tenant_service_select on public.panel_activity as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.panel_activity as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.panel_activity as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.panel_activity as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- patient_login_codes: select, insert, update
grant select, insert, update on public.patient_login_codes to tenant_service;
create policy tenant_service_select on public.patient_login_codes as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_login_codes as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_login_codes as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_order_items: select, insert
grant select, insert on public.patient_order_items to tenant_service;
create policy tenant_service_select on public.patient_order_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_order_items as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- patient_orders: select, insert, update, delete
grant select, insert, update, delete on public.patient_orders to tenant_service;
create policy tenant_service_select on public.patient_orders as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.patient_orders as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.patient_orders as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.patient_orders as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0100';
commit;
```

### 0101: libro contable (cajas, imputación, donaciones, extractos, conciliación)

**Antes de correr este bloque:** revertí el código del módulo contable y corré `rollback-0102`. **Pierde datos:** donaciones y recibos, extractos importados, conciliaciones, plan de cuentas y los datos contables de cada movimiento (origen, medio de pago, canal, provincia, imputación). Los movimientos de caja en sí **se conservan**. Exportalos antes si hace falta.

**Ojo:** el bloque restaura la restricción `unique (kind)` de `finance_accounts`. Si ya hay dos cajas del mismo tipo (por ejemplo dos bancos) falla: en ese caso dejá la restricción sin restaurar o dá de baja una de las cajas antes.

```sql rollback-0101
begin;
drop table if exists public.reconciliations;
drop table if exists public.statement_lines;
drop table if exists public.statement_imports;
drop table if exists public.donations;
drop index if exists public.finance_movements_source_uidx;
drop index if exists public.finance_movements_tenant_date_idx;
alter table public.finance_movements
  drop column if exists source_type, drop column if exists source_id, drop column if exists payment_method,
  drop column if exists delivery_mode, drop column if exists received_by, drop column if exists channel,
  drop column if exists province, drop column if exists locality, drop column if exists accounting_account_id;
alter table public.finance_categories drop column if exists accounting_account_id;
drop table if exists public.accounting_accounts;
alter table public.finance_accounts drop column if exists channel, drop column if exists institution, drop column if exists active;
alter table public.finance_accounts add constraint finance_accounts_kind_key unique (kind);
delete from supabase_migrations.schema_migrations where version = '0101';
commit;
```

### 0099: tabla `lead_firmas`

**Antes de correr este bloque:** revertí el código y corré `rollback-0100`. **Pierde datos:** las notas de solicitud de membresía firmadas (texto, firma y hash). Exportalas antes si hace falta como evidencia.

```sql rollback-0099
begin;
drop table if exists public.lead_firmas;
delete from supabase_migrations.schema_migrations where version = '0099';
commit;
```

### 0091: `tenant_service` para el portal del paciente

**Antes de correr este bloque:** primero revertí el código (portal `/paciente` y sección Pedidos). Recién después corré este bloque y después `rollback-0090` (borrar las tablas y la columna).

**Si lo hacés al revés**, el portal y Pedidos fallan con "permission denied". No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0087.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0091
-- Reversa 0091: tenant_service vuelve a los permisos de 0087 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- mcp_audit: select, insert
grant select, insert on public.mcp_audit to tenant_service;
create policy tenant_service_select on public.mcp_audit as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_audit as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_connections: select, insert, update
grant select, insert, update on public.mcp_connections to tenant_service;
create policy tenant_service_select on public.mcp_connections as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_connections as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_connections as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_proposals: select, insert, update
grant select, insert, update on public.mcp_proposals to tenant_service;
create policy tenant_service_select on public.mcp_proposals as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_proposals as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_proposals as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_settings: select, insert, update
grant select, insert, update on public.mcp_settings to tenant_service;
create policy tenant_service_select on public.mcp_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- panel_activity: select, insert, update, delete
grant select, insert, update, delete on public.panel_activity to tenant_service;
create policy tenant_service_select on public.panel_activity as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.panel_activity as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.panel_activity as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.panel_activity as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0091';
commit;
```

### 0090: portal del paciente (tablas y precio por gramo)

**Antes de correr este bloque:** revertí el código y corré `rollback-0091`. **Pierde datos:** los pedidos de los pacientes y los códigos de ingreso. Exportalos antes si hacen falta.

```sql rollback-0090
begin;
drop table if exists public.patient_order_items;
drop table if exists public.patient_orders;
drop table if exists public.patient_login_codes;
alter table public.strains drop column if exists price_per_gram;
delete from supabase_migrations.schema_migrations where version = '0090';
commit;
```

### 0087: `tenant_service` para las propuestas del asistente MCP

**Antes de correr este bloque:** primero revertí el código (las escrituras con aprobación del MCP). Recién después corré este bloque y después `rollback-0086` (borrar la tabla `mcp_proposals`).

**Si lo hacés al revés**, el panel falla con "permission denied" al listar las propuestas. No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0085.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0087
-- Reversa 0087: tenant_service vuelve a los permisos de 0085 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- mcp_audit: select, insert
grant select, insert on public.mcp_audit to tenant_service;
create policy tenant_service_select on public.mcp_audit as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_audit as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_connections: select, insert, update
grant select, insert, update on public.mcp_connections to tenant_service;
create policy tenant_service_select on public.mcp_connections as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_connections as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_connections as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- mcp_settings: select, insert, update
grant select, insert, update on public.mcp_settings to tenant_service;
create policy tenant_service_select on public.mcp_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.mcp_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.mcp_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- panel_activity: select, insert, update, delete
grant select, insert, update, delete on public.panel_activity to tenant_service;
create policy tenant_service_select on public.panel_activity as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.panel_activity as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.panel_activity as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.panel_activity as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0087';
commit;
```

### 0085: `tenant_service` para la conexión MCP

**Antes de correr este bloque:** primero revertí el código (la conexión MCP y el latido de actividad del panel). Recién después corré este bloque y después `rollback-0084` (borrar las cuatro tablas `mcp_*` y `panel_activity`).

**Si lo hacés al revés**, el panel falla con "permission denied" al registrar actividad. No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0059.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0085
-- Reversa 0085: tenant_service vuelve a los permisos de 0059 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- member_onboarding: select, insert, update
grant select, insert, update on public.member_onboarding to tenant_service;
create policy tenant_service_select on public.member_onboarding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.member_onboarding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.member_onboarding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0085';
commit;
```

### 0059: `tenant_service` para la incorporación de socios

**Antes de correr este bloque:** primero revertí el código (la incorporación de socios). Recién después corré este bloque y después `rollback-0058`.

**Si lo hacés al revés**, el tablero de incorporación falla con "permission denied". No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0052.json` (`usage-scan.test.ts` lo compara).

```sql rollback-0059
-- Reversa 0059: tenant_service vuelve a los permisos de 0052 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_admissions: select, insert, update
grant select, insert, update on public.clinical_admissions to tenant_service;
create policy tenant_service_select on public.clinical_admissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_admissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_admissions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_documents: select, insert
grant select, insert on public.clinical_documents to tenant_service;
create policy tenant_service_select on public.clinical_documents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_documents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_evolutions: select, insert, update
grant select, insert, update on public.clinical_evolutions to tenant_service;
create policy tenant_service_select on public.clinical_evolutions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_evolutions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_evolutions as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- clinical_templates: select, insert, update
grant select, insert, update on public.clinical_templates to tenant_service;
create policy tenant_service_select on public.clinical_templates as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.clinical_templates as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.clinical_templates as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- tenant_branding: select, insert, update
grant select, insert, update on public.tenant_branding to tenant_service;
create policy tenant_service_select on public.tenant_branding as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.tenant_branding as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.tenant_branding as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0059';
commit;
```

### 0047: uso y límites por ONG (Fase 5)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Fase 5 que usa `usage_bump` (medición de mensajes y llamadas de NLU por ONG). Recién después corré el bloque.

**Si lo hacés al revés** (código nuevo con 0047 revertida), la medición falla: el código la trata como "sin tope" (falla abierto, con `console.error`), así que el servicio sigue andando sin contar ni limitar. No hay fuga de datos.

Qué **se pierde**: los contadores diarios y los topes por ONG. Si querés conservarlos, guardá antes `select * from public.tenant_usage_daily` y `select * from public.tenant_limits`.

```sql rollback-0047
-- Reversa 0047: sin la función de medición ni las tablas de uso y topes (triggers y grants se van con ellas).
begin;
drop function if exists public.usage_bump(uuid, text, bigint);
drop table if exists public.tenant_usage_daily;
drop table if exists public.tenant_limits;
delete from supabase_migrations.schema_migrations where version = '0047';
commit;
```

### 0046: tabla `tenant_integrations` (Fase 5)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Fase 5 que usa `tenant_integrations` (conexión de Meta por ONG, webhooks y crons por ONG). Recién después corré este bloque.

**Si lo hacés al revés** (código nuevo con 0046 revertida), la pantalla de integraciones, los webhooks de Meta y los crons por ONG fallan porque la tabla no existe. No hay fuga de datos.

Qué **se pierde**: las credenciales cifradas y los identificadores públicos (page_id, phone_number_id, ig_user_id) de cada ONG; hay que volver a conectar las cuentas. Si querés conservarlos, guardá antes `select * from public.tenant_integrations`. Las claves `INTEGRATIONS_KEK_<n>` de las variables de entorno no se tocan.

```sql rollback-0046
-- Reversa 0046: sin la tabla de integraciones (sus índices, triggers y grants se van con ella).
begin;
drop table if exists public.tenant_integrations;
delete from supabase_migrations.schema_migrations where version = '0046';
commit;
```

### 0045: `tenant_service` para la marca (Fase 4)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit de la Task 3 de la Fase 4 (`feat(marca): tenant_branding (0044-0045)…`). Recién después corré este bloque.

**Si lo hacés al revés** (código nuevo con 0045 revertida), la lectura de la marca falla con "permission denied" y el sitio muestra la marca base (nombre de la ONG y paleta neutra); guardar la marca falla. No hay fuga de datos.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0043.json`, y `usage-scan.test.ts` verifica que este texto sea igual al generado: no se edita a mano.

```sql rollback-0045
-- Reversa 0045: tenant_service vuelve a los permisos de 0043 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: select, insert
grant select, insert on public.case_events to tenant_service;
create policy tenant_service_select on public.case_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select, insert, update
grant select, insert, update on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.dispensations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.dispensations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_categories: select
grant select on public.finance_categories to tenant_service;
create policy tenant_service_select on public.finance_categories as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select, insert
grant select, insert on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.finance_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0045';
commit;
```

### 0044: tabla `tenant_branding` (Fase 4)

**Antes de correr este bloque:** corré `rollback-0045` y revertí el código (igual que arriba).

Qué **no** se revierte: los logos subidos quedan en Storage, en `landing-media/<tenant_id>/brand/`. No molestan (nadie los enlaza). Si hace falta, se borran a mano desde el panel de Supabase. **Se pierden** los colores, nombres y frases cargados en Ajustes → Marca: si querés conservarlos, guardá antes `select * from public.tenant_branding`.

```sql rollback-0044
-- Reversa 0044: sin la tabla de marca (sus políticas, triggers y grants se van con ella).
begin;
drop table if exists public.tenant_branding;
delete from supabase_migrations.schema_migrations where version = '0044';
commit;
```

### 0043: `tenant_service` para dispensario, finanzas, expedientes, bandeja y conversión (Fase 4)

**Antes de correr este bloque:** primero revertí el código. Publicá el código **anterior** al commit `ac52211` (Task 1 de la Fase 4) y a todos los commits posteriores. Ese código viejo usaba el cliente de sesión en esos cinco módulos. Recién después corré este bloque.

**Si lo hacés al revés** (código nuevo con 0043 revertida), parte de dispensario, finanzas y expedientes **falla** con "permission denied": crear o anular una dispensa, cargar un movimiento, ver la caja, ver el detalle de un expediente y ver los recordatorios. La bandeja y la conversión de leads siguen andando, porque usan permisos que ya existían en 0040. No hay fuga de datos: la base niega la operación y no deja ver ni escribir nada de otra ONG.

Qué **no** se revierte: nada. Solo cambian permisos y políticas de `tenant_service`; no toca filas. El bloque lo genera `scripts/gen-tenant-service-trim.ts` (`renderTenantServiceRollback`) desde `supabase/tests/isolation/tenant-service-grants.0040.json`, y `usage-scan.test.ts` verifica que este texto sea igual al generado: no se edita a mano.

```sql rollback-0043
-- Reversa 0043: tenant_service vuelve a los permisos de 0040 (regeneración completa, idempotente).
begin;
-- ---------- 1. sin políticas ni privilegios de tenant_service en public ----------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_all', 'tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
end
$$;

-- ---------- 2. por tabla: solo los comandos que usa el código ----------

-- appointments: select, insert, update, delete
grant select, insert, update, delete on public.appointments to tenant_service;
create policy tenant_service_select on public.appointments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.appointments as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.appointments as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.appointments as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- asociacion_borradores: select, insert, update, delete
grant select, insert, update, delete on public.asociacion_borradores to tenant_service;
create policy tenant_service_select on public.asociacion_borradores as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.asociacion_borradores as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.asociacion_borradores as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.asociacion_borradores as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- business_settings: select, insert, update
grant select, insert, update on public.business_settings to tenant_service;
create policy tenant_service_select on public.business_settings as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.business_settings as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.business_settings as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- case_events: insert
grant insert on public.case_events to tenant_service;
create policy tenant_service_insert on public.case_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- consents: select, insert
grant select, insert on public.consents to tenant_service;
create policy tenant_service_select on public.consents as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.consents as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- contacts: select, insert, update
grant select, insert, update on public.contacts to tenant_service;
create policy tenant_service_select on public.contacts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.contacts as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.contacts as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- conversations: select, insert, update, delete
grant select, insert, update, delete on public.conversations to tenant_service;
create policy tenant_service_select on public.conversations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.conversations as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.conversations as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.conversations as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- dispensations: select
grant select on public.dispensations to tenant_service;
create policy tenant_service_select on public.dispensations as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_availability: select, insert, delete
grant select, insert, delete on public.doctor_availability to tenant_service;
create policy tenant_service_select on public.doctor_availability as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_availability as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_availability as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctor_time_off: select, insert, delete
grant select, insert, delete on public.doctor_time_off to tenant_service;
create policy tenant_service_select on public.doctor_time_off as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctor_time_off as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctor_time_off as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- doctors: select, insert, update, delete
grant select, insert, update, delete on public.doctors to tenant_service;
create policy tenant_service_select on public.doctors as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.doctors as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.doctors as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.doctors as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_accounts: select
grant select on public.finance_accounts to tenant_service;
create policy tenant_service_select on public.finance_accounts as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- finance_movements: select
grant select on public.finance_movements to tenant_service;
create policy tenant_service_select on public.finance_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- lead_events: select, insert
grant select, insert on public.lead_events to tenant_service;
create policy tenant_service_select on public.lead_events as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.lead_events as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- leads: select, insert, update, delete
grant select, insert, update, delete on public.leads to tenant_service;
create policy tenant_service_select on public.leads as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.leads as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.leads as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.leads as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- member_payments: select
grant select on public.member_payments to tenant_service;
create policy tenant_service_select on public.member_payments as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- members: select, insert, update, delete
grant select, insert, update, delete on public.members to tenant_service;
create policy tenant_service_select on public.members as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.members as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.members as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.members as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- messages: select, insert, update
grant select, insert, update on public.messages to tenant_service;
create policy tenant_service_select on public.messages as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.messages as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.messages as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- profiles: select, update
grant select, update on public.profiles to tenant_service;
create policy tenant_service_select on public.profiles as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.profiles as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- public_submissions: select, insert
grant select, insert on public.public_submissions to tenant_service;
create policy tenant_service_select on public.public_submissions as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.public_submissions as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- purchase_items: select
grant select on public.purchase_items to tenant_service;
create policy tenant_service_select on public.purchase_items as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- purchases: select
grant select on public.purchases to tenant_service;
create policy tenant_service_select on public.purchases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- reprocann_cases: select, insert, update
grant select, insert, update on public.reprocann_cases to tenant_service;
create policy tenant_service_select on public.reprocann_cases as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.reprocann_cases as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.reprocann_cases as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

-- stock_movements: select, insert
grant select, insert on public.stock_movements to tenant_service;
create policy tenant_service_select on public.stock_movements as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.stock_movements as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- strains: select, insert, update, delete
grant select, insert, update, delete on public.strains to tenant_service;
create policy tenant_service_select on public.strains as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.strains as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.strains as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_delete on public.strains as permissive for delete to tenant_service
  using (tenant_id = (select public.current_tenant_id()));

-- suppliers: select, insert
grant select, insert on public.suppliers to tenant_service;
create policy tenant_service_select on public.suppliers as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.suppliers as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));

-- supplies: select, insert, update
grant select, insert, update on public.supplies to tenant_service;
create policy tenant_service_select on public.supplies as permissive for select to tenant_service
  using (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_insert on public.supplies as permissive for insert to tenant_service
  with check (tenant_id = (select public.current_tenant_id()));
create policy tenant_service_update on public.supplies as permissive for update to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

delete from supabase_migrations.schema_migrations where version = '0043';
commit;
```

### 0042: límite de intentos del código TOTP

**Antes de correr este bloque:** nada para la base. Con el código de la Fase 3 en producción, `/plataforma/mfa` llama a `mfa_throttle_hit` y `mfa_throttle_locked_until`: sin las funciones el código **falla** al verificar un TOTP. Para volver a un código anterior a la Task 23 de la Fase 3, corré este bloque junto con ese código. Si solo querés revertir la base y dejar el código nuevo, no lo hagas: el superadmin no podría verificar el segundo factor.

Qué **no** se revierte: nada que valga la pena. El bloque borra las dos funciones y las filas `mfa:<uuid>` y `mfa:<uuid>:*` de `login_throttle` (solo del tenant `_platform`: son contadores de bloqueo, se regeneran). No toca las filas del login por contraseña.

```sql rollback-0042
-- Reversa 0042: borra mfa_throttle_hit, mfa_throttle_locked_until y los contadores de MFA de login_throttle.
begin;
drop function public.mfa_throttle_hit(uuid, inet);
drop function public.mfa_throttle_locked_until(uuid, inet);
delete from public.login_throttle
where tenant_id = '00000000-0000-4000-8000-0000000000ff'::uuid and login_email like 'mfa:%';
delete from supabase_migrations.schema_migrations where version = '0042';
commit;
```

### 0041: sin fallback de ONG única

**Antes de correr este bloque:** nada. El código de la Fase 3 pone `tenant_id` en todas las filas, así que funciona con o sin el fallback. El bloque es para volver a un código **anterior** a la Fase 3 (ese código inserta sin `tenant_id` y, sin el fallback, falla). Ojo: el fallback solo elige a TGG si es la única ONG viva.

Qué **no** se revierte: nada. El bloque vuelve a crear las dos funciones, los 30 triggers `<tabla>_tenant_default` y la política de `strains`, iguales a como estaban con 0040. No toca filas.

```sql rollback-0041
-- Reversa 0041: vuelven sole_active_tenant() (versión de 0035), tenant_default_fallback() (0026), los triggers
-- <tabla>_tenant_default (0027 y 0035) y la política public_read_published_strains (0017).
begin;
create function public.sole_active_tenant()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id from public.tenants t
  where t.status = 'active'
    and t.id <> '00000000-0000-4000-8000-0000000000ff'
    and (select count(*) from public.tenants a
         where a.status <> 'cancelled' and a.id <> '00000000-0000-4000-8000-0000000000ff') = 1
$$;

create function public.tenant_default_fallback()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- definer: corre también para anon/authenticated sin permisos sobre `tenants` ni EXECUTE de las funciones
  if new.tenant_id is null then
    new.tenant_id := public.current_tenant_id();
  end if;
  if new.tenant_id is null then
    new.tenant_id := public.sole_active_tenant();
  end if;
  if new.tenant_id is null then
    raise exception 'tenant_id requerido';
  end if;
  return new;
end
$$;

revoke all on function public.sole_active_tenant(), public.tenant_default_fallback() from public, anon, authenticated;
grant execute on function public.sole_active_tenant(), public.tenant_default_fallback() to service_role;

do $$
declare
  t text;
begin
  foreach t in array array[
    'appointments', 'asociacion_borradores', 'business_settings', 'case_events', 'consents', 'contacts',
    'conversations', 'dispensations', 'doctor_availability', 'doctor_time_off', 'doctors',
    'finance_accounts', 'finance_categories', 'finance_movements', 'lead_events', 'leads', 'member_payments',
    'members', 'messages', 'org_documents', 'profiles', 'public_submissions', 'purchase_items', 'purchases',
    'reprocann_cases', 'stock_movements', 'strains', 'suppliers', 'supplies', 'tenant_users'
  ] loop
    execute format(
      'create trigger %I before insert on public.%I for each row execute function public.tenant_default_fallback()',
      t || '_tenant_default', t);
  end loop;
end
$$;

create policy "public_read_published_strains" on public.strains for select to anon using (published);
delete from supabase_migrations.schema_migrations where version = '0041';
commit;
```

### 0040: `tenant_service` con permisos mínimos

**Antes de correr este bloque:** nada. Vuelve a darle a `tenant_service` más permisos (los de 0029 y 0035), así que el código de la Fase 3 sigue andando igual.

Qué **no** se revierte: nada. Solo cambian permisos y políticas; no toca filas.

```sql rollback-0040
-- Reversa 0040: vuelven tenant_service_all (FOR ALL) y SELECT/INSERT/UPDATE/DELETE en las 29 tablas de ONG (0029),
-- tenant_service_all con solo SELECT en tenant_users (0035) y SELECT en las vistas security_invoker (0029).
begin;
do $$
declare
  r record;
  t text;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public'
      and policyname in ('tenant_service_select', 'tenant_service_insert', 'tenant_service_update', 'tenant_service_delete')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
  for r in
    select c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  loop
    execute format('revoke all on public.%I from tenant_service', r.relname);
  end loop;
  foreach t in array array[
    'appointments', 'asociacion_borradores', 'business_settings', 'case_events', 'consents', 'contacts',
    'conversations', 'dispensations', 'doctor_availability', 'doctor_time_off', 'doctors',
    'finance_accounts', 'finance_categories', 'finance_movements', 'lead_events', 'leads', 'member_payments',
    'members', 'messages', 'org_documents', 'profiles', 'public_submissions', 'purchase_items', 'purchases',
    'reprocann_cases', 'stock_movements', 'strains', 'suppliers', 'supplies'
  ] loop
    execute format(
      'create policy tenant_service_all on public.%I as permissive for all to tenant_service
         using (tenant_id = (select public.current_tenant_id()))
         with check (tenant_id = (select public.current_tenant_id()))', t);
    execute format('grant select, insert, update, delete on public.%I to tenant_service', t);
  end loop;
end
$$;

create policy tenant_service_all on public.tenant_users as permissive for all to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
grant select on public.tenant_users to tenant_service;
grant select on public.finance_account_balances, public.supply_stock to tenant_service;
delete from supabase_migrations.schema_migrations where version = '0040';
commit;
```

### 0039: storage para `tenant_service`

**Antes de correr este bloque:** publicá código con `TENANT_DB_MODE=filter`. Sin la 0039, el token `tenant_service` ya no puede usar Storage, así que `getTenantStorage` en modo `jwt` falla con "permission denied for schema storage". En modo `filter` sigue andando: usa la clave de servicio y el código exige la carpeta de la ONG.

Qué **no** se revierte: nada. El bloque solo quita permisos y políticas. No toca archivos ni filas.

```sql rollback-0039
-- Reversa 0039: tenant_service vuelve a no tener permisos en el esquema storage (como en 0031).
begin;
drop policy tenant_service_rw on storage.objects;
drop policy storage_tenant_service_prefix on storage.objects;
revoke select, insert, update, delete on storage.objects from tenant_service;
revoke usage on schema storage from tenant_service;
delete from supabase_migrations.schema_migrations where version = '0039';
commit;
```

### 0038: slugs válidos, redirecciones de slug y estado de dominios

Qué **no** se revierte:

| Qué | Por qué | Qué hacer |
|---|---|---|
| Redirecciones de slugs viejos (`tenant_slug_redirects`) | La tabla se borra. Los enlaces con el slug viejo dejan de redirigir, y el bloqueo de 12 meses desaparece. | Si importa, exportá la tabla antes de correr el bloque. |
| Estado de los dominios (`status`, `dns_records`, `verify_token_hash`, `last_checked_at`, `updated_at`) | Las columnas se borran. `verified_at` e `is_primary` quedan como estaban. También se borran los checks de 0038 (primario verificado y formato de `hostname`). | Nada: con 0038 aplicada de nuevo, el estado se vuelve a calcular al verificar. |

El check de slug vuelve al de 0035, que es más permisivo (acepta `--` y slugs reservados): ningún slug existente lo rompe.

```sql rollback-0038
-- Reversa 0038: vuelve tenants_slug_check de 0035 y borra redirecciones, estado de dominios y set_primary_domain.
begin;
drop function public.set_primary_domain(uuid);
drop trigger tenant_domains_touch_updated_at on public.tenant_domains;
alter table public.tenant_domains drop constraint tenant_domains_hostname_ck;
alter table public.tenant_domains drop constraint tenant_domains_primary_verified_ck;
alter table public.tenant_domains drop constraint tenant_domains_verified_status_ck;
alter table public.tenant_domains
  drop column status,
  drop column verify_token_hash,
  drop column dns_records,
  drop column last_checked_at,
  drop column updated_at;
drop trigger tenants_slug_change on public.tenants;
drop function public.tenants_slug_change();
drop table public.tenant_slug_redirects;
alter table public.tenants drop constraint tenants_slug_ck;
alter table public.tenants add constraint tenants_slug_check
  check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' or slug = '_platform');
drop function public.is_reserved_slug(text);
delete from supabase_migrations.schema_migrations where version = '0038';
commit;
```

### Fase 2: antes de revertir 0035

**El código va junto con la base.** Sin 0035 no existe `tenant_users`: el login por ONG, la invitación, la recuperación y `ajustes/roles` de la Fase 2 dejan de andar. Hay que volver a publicar el código de la Fase 1 (el que entra con el email real en Auth) **en la misma ventana**.

**No uses el Instant Rollback de Vercel solo.** Con 0035 aplicada, volver al código anterior desde Vercel (Instant Rollback o redeploy de un commit viejo) **deja a todos afuera**: el código viejo busca el email real en Auth y Auth ya tiene el alias. Con 0035 aplicada no se revierte solo el código: o se revierte también la base (este bloque), o se queda el código de la Fase 2.

Qué hace el bloque 0035 con los usuarios:

- Cada usuario cuyo email en Auth es su alias vuelve a tener su **email real** (`tenant_users.login_email`) en `auth.users.email`, en `raw_user_meta_data.email` y en `auth.identities` (`identity_data.email`; `provider_id` no cambia: siempre fue el id del usuario). **La contraseña no cambia**: entran con su email real y la misma contraseña.
- Las sesiones abiertas **siguen andando**: el JWT conserva el mismo usuario (`sub`) y la misma ONG (`app_metadata.tenant_id`). Solo el email que trae el JWT sigue siendo el alias hasta que se renueva (hasta 1 hora); el código de la Fase 1 podría mostrarlo en pantalla en ese rato.

Qué **no** se revierte:

| Qué | Por qué | Qué hacer |
|---|---|---|
| Mayúsculas del email original | `login_email` se guardó en minúsculas. | Nada: el login de Supabase no distingue mayúsculas. |
| Cambio de email pendiente (`email_change`) | 0035 lo vació a propósito (podía pisar el alias). | Si alguien estaba cambiando su email, que lo pida de nuevo. |
| Invitaciones y enlaces de recuperación sin usar | `password_resets` se borra. | Quien tenía una invitación pendiente no conoce su contraseña (es aleatoria): el Presidente le define una desde el código de la Fase 1. |
| Superadmins (`platform_admins`) | La tabla se borra; el usuario de Auth queda con `app_metadata.tenant_id` = `_platform`, una ONG que ya no existe. Sin perfil, no entra a nada. | Borrarlo a mano desde el panel de Auth si no se va a volver a aplicar 0035. |
| Usuarios de una segunda ONG | Dos ONG pueden tener el mismo email real: en Auth no entran los dos. | El bloque corta. Camino A (respaldo). |

### 0037: el tenant `_platform` no recibe perfiles

```sql rollback-0037
-- Reversa 0037: valid_app_tenant vuelve a la versión de 0032 (acepta cualquier ONG 'active' o 'provisioning',
-- incluida `_platform`). Los perfiles que 0037 borró en `_platform` no se recuperan (no debía haber ninguno).
begin;
create or replace function public.valid_app_tenant(p_meta jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  raw text := p_meta ->> 'tenant_id';
  tid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.id into tid from public.tenants t where t.id = raw::uuid and t.status in ('active', 'provisioning');
  end if;
  return tid;
end;
$$;
delete from supabase_migrations.schema_migrations where version = '0037';
commit;
```

### 0036: directorio de perfiles solo para el front office

```sql rollback-0036
-- Reversa 0036: vuelve "profiles: staff lee directorio" (todo el equipo lee los perfiles de su ONG) y authenticated
-- recupera EXECUTE sobre sole_active_tenant().
begin;
drop policy "profiles: front office lee directorio" on public.profiles;
create policy "profiles: staff lee directorio" on public.profiles for select to authenticated using (public.is_staff());
grant execute on function public.sole_active_tenant() to authenticated;
delete from supabase_migrations.schema_migrations where version = '0036';
commit;
```

### 0035: identidad por ONG (alias, `tenant_users` y tablas de plataforma)

```sql rollback-0035
-- Reversa 0035: devuelve el email real a Auth (desde tenant_users.login_email; el hash de la contraseña no se toca),
-- borra las funciones y tablas de identidad, el tenant `_platform`, y deja el check del slug y
-- sole_active_tenant() como en 0034. Corta si hay usuarios de otra ONG o emails repetidos.
begin;
do $$
begin
  if exists (select 1 from public.tenant_users
             where tenant_id not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000ff')) then
    raise exception 'reversa 0035: hay usuarios de otra ONG en tenant_users. Usá el camino A (respaldo).';
  end if;
  if exists (select 1 from public.tenant_users group by login_email having count(*) > 1) then
    raise exception 'reversa 0035: hay emails de ingreso repetidos; en Auth no pueden convivir. Usá el camino A.';
  end if;
end $$;

-- 1) email real de vuelta en Auth (solo donde el email sigue siendo el alias)
update auth.users u
set email = tu.login_email,
    raw_user_meta_data =
      (case when jsonb_typeof(u.raw_user_meta_data) = 'object' then u.raw_user_meta_data else '{}'::jsonb end)
      || jsonb_build_object('email', tu.login_email),
    updated_at = now()
from public.tenant_users tu
where tu.auth_user_id = u.id and u.email = tu.alias_email;

-- provider_id no se toca: 0035 tampoco lo cambia (es el id del usuario, como lo guarda GoTrue)
update auth.identities i
set identity_data = coalesce(i.identity_data, '{}'::jsonb) || jsonb_build_object('email', tu.login_email),
    updated_at = now()
from public.tenant_users tu
where i.user_id = tu.auth_user_id and i.provider = 'email';

-- 2) funciones y tablas de identidad (las políticas, índices y triggers caen con cada tabla)
drop function public.tenant_user_for_login(uuid, text);
drop function public.login_throttle_hit(uuid, text, inet);
drop function public.login_throttle_locked_until(uuid, text, inet);
drop table public.login_throttle;
drop table public.password_resets;
drop table public.platform_admins;
drop table public.tenant_users;

-- 3) tenant técnico `_platform`, check del slug y fallback como en 0034
delete from public.profiles where tenant_id = '00000000-0000-4000-8000-0000000000ff';
delete from public.tenant_counters where tenant_id = '00000000-0000-4000-8000-0000000000ff';
delete from public.tenant_domains where tenant_id = '00000000-0000-4000-8000-0000000000ff';
delete from public.tenants where id = '00000000-0000-4000-8000-0000000000ff';
alter table public.tenants drop constraint tenants_slug_check;
alter table public.tenants add constraint tenants_slug_check check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$');
create or replace function public.sole_active_tenant() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select t.id from public.tenants t
  where t.status = 'active'
    and (select count(*) from public.tenants a where a.status <> 'cancelled') = 1
$$;
delete from supabase_migrations.schema_migrations where version = '0035';
commit;
```

### 0034: fallback estricto, `next_tenant_counter` sin API y default privileges

```sql rollback-0034
-- Reversa 0034: sole_active_tenant vuelve a contar solo las ONG activas; authenticated recupera EXECUTE sobre
-- next_tenant_counter y los default privileges de postgres en public vuelven a darle EXECUTE en funciones nuevas.
begin;
create or replace function public.sole_active_tenant() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
  select t.id from public.tenants t
  where t.status = 'active' and (select count(*) from public.tenants a where a.status = 'active') = 1
$$;
grant execute on function public.next_tenant_counter(text) to authenticated;
alter default privileges for role postgres in schema public grant execute on functions to authenticated;
delete from supabase_migrations.schema_migrations where version = '0034';
commit;
```

### 0033: clave 'ticket' reservada

```sql rollback-0033
-- Reversa 0033: next_tenant_counter vuelve a la versión de 0026 (sin la clave 'ticket' reservada).
begin;
create or replace function public.next_tenant_counter(p_key text) RETURNS bigint
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  tid uuid := public.current_tenant_id();
  v bigint;
begin
  if tid is null then
    raise exception 'tenant requerido';
  end if;
  insert into public.tenant_counters as c (tenant_id, key, value)
  values (tid, p_key, 1)
  on conflict (tenant_id, key) do update set value = c.value + 1
  returning c.value into v;
  return v;
end
$$;

delete from supabase_migrations.schema_migrations where version = '0033';
commit;
```

### 0032: usuarios con `app_metadata.tenant_id`

```sql rollback-0032
-- Reversa 0032: valid_app_tenant y handle_user_tenant_set vuelven a 0027; se borra backfill_users_tenant;
-- se quita app_metadata.tenant_id que puso el backfill (solo usuarios con perfil de The Green God).
begin;
create or replace function public.valid_app_tenant(p_meta jsonb) RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
declare
  raw text := p_meta ->> 'tenant_id';
  tid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.id into tid from public.tenants t where t.id = raw::uuid;
  end if;
  return tid;
end;
$_$;

create or replace function public.handle_user_tenant_set() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  tid uuid := public.valid_app_tenant(new.raw_app_meta_data);
  existing uuid;
begin
  if tid is null then
    return new;
  end if;
  select p.tenant_id into existing from public.profiles p where p.id = new.id;
  if existing is not null and existing <> tid then
    raise exception 'el perfil del usuario ya pertenece a otro tenant (app_metadata.tenant_id no coincide)';
  end if;
  if existing is null then
    insert into public.profiles (id, full_name, role, tenant_id)
    values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente', tid)
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

drop function public.backfill_users_tenant();

-- inverso del backfill (opcional: dejar el sello no rompe nada; se quita para volver al estado exacto).
-- El trigger on_auth_user_tenant_set (versión 0027) no hace nada cuando el tenant desaparece.
update auth.users u
set raw_app_meta_data = u.raw_app_meta_data - 'tenant_id'
from public.profiles p
where p.id = u.id
  and u.raw_app_meta_data ->> 'tenant_id' = '00000000-0000-4000-8000-000000000001';

delete from supabase_migrations.schema_migrations where version = '0032';
commit;
```

### 0031: storage por carpeta de ONG

```sql rollback-0031
-- Reversa 0031: se quitan los CHECK de rutas y las políticas de storage, se saca el prefijo <TGG>/ de las rutas
-- guardadas y finance_register_purchase vuelve a 0030. ANTES: mover los archivos de vuelta (ver "Qué no se
-- revierte con SQL"); este bloque corta si quedan objetos con prefijo de una ONG.
begin;

do $$
declare
  n bigint;
begin
  select count(*) into n
  from storage.objects o
  where o.bucket_id in ('doctor-photos', 'strain-images', 'landing-media', 'org-documents', 'finance-receipts')
    and split_part(o.name, '/', 1) in (select t.id::text from public.tenants t);
  if n > 0 then
    raise exception 'reversa 0031: hay % objeto(s) de storage con prefijo de ONG. Movelos primero sin prefijo', n;
  end if;
end
$$;

alter table public.org_documents drop constraint org_documents_path_tenant;
alter table public.purchases drop constraint purchases_receipt_path_tenant;
alter table public.doctors drop constraint doctors_avatar_url_tenant;
alter table public.strains drop constraint strains_image_url_tenant;
alter table public.business_settings drop constraint business_settings_landing_media_tenant;

drop policy storage_tenant_prefix on storage.objects;
drop policy storage_no_anon on storage.objects;
drop policy doctor_photos_tenant_rw on storage.objects;
drop policy strain_images_tenant_rw on storage.objects;
drop policy landing_media_tenant_rw on storage.objects;
drop policy org_documents_tenant_rw on storage.objects;
drop policy finance_receipts_tenant_rw on storage.objects;

update public.doctors
set avatar_url = replace(avatar_url, '/object/public/doctor-photos/00000000-0000-4000-8000-000000000001/', '/object/public/doctor-photos/')
where avatar_url like '%/object/public/doctor-photos/00000000-0000-4000-8000-000000000001/%';

update public.strains
set image_url = replace(image_url, '/object/public/strain-images/00000000-0000-4000-8000-000000000001/', '/object/public/strain-images/')
where image_url like '%/object/public/strain-images/00000000-0000-4000-8000-000000000001/%';

update public.business_settings
set value = replace(value::text, '/object/public/landing-media/00000000-0000-4000-8000-000000000001/', '/object/public/landing-media/')::jsonb
where key = 'landing_media'
  and value::text like '%/object/public/landing-media/00000000-0000-4000-8000-000000000001/%';

update public.org_documents
set file_path = substr(file_path, length('00000000-0000-4000-8000-000000000001/') + 1)
where file_path like '00000000-0000-4000-8000-000000000001/%';

alter table public.purchases disable trigger purchases_no_update;
update public.purchases
set receipt_path = substr(receipt_path, length('00000000-0000-4000-8000-000000000001/') + 1)
where receipt_path like '00000000-0000-4000-8000-000000000001/%';
alter table public.purchases enable trigger purchases_no_update;

create or replace function public.finance_register_purchase(p_supplier uuid, p_account uuid, p_purchased_on date, p_notes text, p_items jsonb, p_receipt_path text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items' using errcode = 'P0001';
  end if;

  select round(sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric), 2)
    into v_total
    from jsonb_array_elements(p_items) i;
  if v_total is null or v_total <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  -- cada id recibido tiene que ser de la ONG actual; mismo error si no existe o es de otra ONG
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and tenant_id = v_tenant) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where not exists (
      select 1 from public.supplies s
      where s.id = nullif(i->>'supply_id', '')::uuid and s.tenant_id = v_tenant
    )
  ) then
    raise exception 'supply_not_found' using errcode = 'P0002';
  end if;

  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (v_tenant, p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (tenant_id, id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_tenant, v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (tenant_id, purchase_id, supply_id, quantity, unit_price)
    values (v_tenant, v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (tenant_id, supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values (v_tenant, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

delete from supabase_migrations.schema_migrations where version = '0031';
commit;
```

### 0030: funciones de rol y RPC por ONG

```sql rollback-0030
-- Reversa 0030: las funciones de rol, RPC y triggers vuelven a la versión anterior (0016/0021/0022/0024/0025),
-- copiada tal cual del esquema en 0029. Las versiones viejas NO filtran por ONG: solo es seguro con una sola ONG
-- y sin la RLS de 0029 en uso por la app (la reversa sigue con 0029 enseguida).
begin;
create or replace function public.current_app_role() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select role from public.profiles where id = auth.uid() and active
$$;

create or replace function public.is_staff() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role <> 'paciente'
  )
$$;

create or replace function public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and active and role = 'presidente'
  )
$$;

create or replace function public.can_finance() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'tesoreria')
  )
$$;

create or replace function public.can_clinical() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion', 'medico')
  )
$$;

create or replace function public.can_front_office() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion')
  )
$$;

create or replace function public.my_doctor_id() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select doctor_id from public.profiles where id = auth.uid() and active and role = 'medico'
$$;

create or replace function public.is_my_patient(p_contact uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.my_doctor_id() is not null and (
    exists (select 1 from public.appointments a where a.contact_id = p_contact and a.doctor_id = public.my_doctor_id())
    or exists (select 1 from public.reprocann_cases c where c.contact_id = p_contact and c.doctor_id = public.my_doctor_id())
  )
$$;

create or replace function public.advance_case(p_case_id uuid, p_new_status text, p_approved_at date, p_expires_at date, p_events jsonb, p_omit_pending boolean, p_from_status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases where id = p_case_id and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;
  perform set_config('app.advance_case', '1', true);
  update public.reprocann_cases
     set status      = p_new_status,
         approved_at = coalesce(p_approved_at, approved_at),
         expires_at  = coalesce(p_expires_at, expires_at)
   where id = p_case_id and status = p_from_status;

  if not found then
    raise exception 'expediente % no existe o cambió de estado', p_case_id;
  end if;

  if p_omit_pending then
    update public.case_events
       set status = 'omitido'
     where case_id = p_case_id and status = 'pendiente';
  end if;

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (case_id, type, from_status, to_status, scheduled_for, message)
    select p_case_id, e->>'type', e->>'from_status', e->>'to_status',
           (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

create or replace function public.create_case(p_case jsonb, p_event jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_id uuid;
begin
  if not public.can_front_office() then
    raise exception 'no_autorizado';
  end if;
  insert into public.reprocann_cases (contact_id, status, member_id, doctor_id, appointment_id, notes, created_by)
  values (
    (p_case->>'contact_id')::uuid,
    'nuevo',
    nullif(p_case->>'member_id', '')::uuid,
    nullif(p_case->>'doctor_id', '')::uuid,
    nullif(p_case->>'appointment_id', '')::uuid,
    p_case->>'notes',
    nullif(p_case->>'created_by', '')::uuid
  )
  returning id into v_id;

  insert into public.case_events (case_id, type, from_status, to_status, message)
  values (v_id, 'cambio_estado', null, 'nuevo', p_event->>'message');

  return v_id;
end;
$$;

create or replace function public.requeue_reminders(p_case_id uuid, p_events jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases where id = p_case_id and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;
  update public.case_events
     set status = 'omitido'
   where case_id = p_case_id and type = 'recordatorio_renovacion' and status = 'pendiente';

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (case_id, type, scheduled_for, message)
    select p_case_id, 'recordatorio_renovacion', (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

create or replace function public.finance_register_member_payment(p_member_id uuid, p_period text, p_account uuid, p_amount numeric, p_paid_on date, p_note text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $_$
declare
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  select id into v_cat from public.finance_categories
   where kind = 'ingreso' and name = 'Cuotas de socios';

  select next_due_date into v_due from public.members where id = p_member_id for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;

  insert into public.member_payments (member_id, period, amount, movement_id, paid_on, created_by)
  values (p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());

  -- Próximo vencimiento: primer día del mes siguiente al período, conservando el día
  -- del vencimiento actual (tope 28). Solo avanza; cargar un mes viejo no lo retrasa.
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);

  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end
   where id = p_member_id;

  return v_mov;
end;
$_$;

create or replace function public.finance_transfer(p_from uuid, p_to uuid, p_amount numeric, p_occurred_on date, p_description text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_group uuid := gen_random_uuid();
begin
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'same_account' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_from, 'egreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_to, 'ingreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  return v_group;
end;
$$;

create or replace function public.finance_register_purchase(p_supplier uuid, p_account uuid, p_purchased_on date, p_notes text, p_items jsonb, p_receipt_path text) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items' using errcode = 'P0001';
  end if;

  select round(sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric), 2)
    into v_total
    from jsonb_array_elements(p_items) i;
  if v_total is null or v_total <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  select id into v_cat from public.finance_categories where kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (purchase_id, supply_id, quantity, unit_price)
    values (v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values ((v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

create or replace function public.lead_drawer(p_lead_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select case
    when not public.can_front_office() then null
    else jsonb_build_object(
      'detail', (
        select jsonb_build_object(
          'id', l.id,
          'status', l.status,
          'classification', l.classification,
          'channel_source', l.channel_source,
          'created_at', l.created_at,
          'contact_id', l.contact_id,
          'notes', l.notes,
          'converted_member_id', l.converted_member_id,
          'codigo_vinculacion', l.codigo_vinculacion,
          'numero_tramite', l.numero_tramite,
          'dni', l.dni,
          'edad', l.edad,
          'domicilio', l.domicilio,
          'localidad', l.localidad,
          'provincia', l.provincia,
          'medico_tratante', l.medico_tratante,
          'medico_matricula', l.medico_matricula,
          'diagnostico', l.diagnostico,
          'dj_firma', l.dj_firma,
          'dj_firmada_at', l.dj_firmada_at,
          'dj_version', l.dj_version,
          'contact', case when c.id is not null then
            jsonb_build_object('display_name', c.display_name, 'phone', c.phone, 'email', c.email) end,
          'assignee', case when p.id is not null then
            jsonb_build_object('id', p.id, 'full_name', p.full_name) end,
          'consents', coalesce((
            select jsonb_agg(jsonb_build_object('kind', k.kind, 'accepted_at', k.accepted_at) order by k.accepted_at)
            from public.consents k where k.contact_id = l.contact_id
          ), '[]'::jsonb),
          'events', coalesce((
            select jsonb_agg(jsonb_build_object(
              'kind', e.kind, 'data', e.data, 'created_at', e.created_at,
              'actor', case when a.id is not null then jsonb_build_object('full_name', a.full_name) end
            ) order by e.created_at)
            from public.lead_events e left join public.profiles a on a.id = e.actor_id
            where e.lead_id = l.id
          ), '[]'::jsonb)
        )
        from public.leads l
        left join public.contacts c on c.id = l.contact_id
        left join public.profiles p on p.id = l.assigned_to
        where l.id = p_lead_id
      ),
      'users', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.profiles u
        where u.active and u.role in ('presidente', 'administracion')
      ), '[]'::jsonb)
    )
  end;
$$;

create or replace function public.guard_last_presidente() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if old.role = 'presidente' and old.active
     and (tg_op = 'DELETE' or new.role <> 'presidente' or not new.active) then
    perform pg_advisory_xact_lock(hashtext('guard_last_presidente'));
    if not exists (
      select 1 from public.profiles
      where role = 'presidente' and active and id <> old.id
    ) then
      raise exception 'ultimo_presidente';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.guard_medico_appointment_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if public.current_app_role() = 'medico'
     and (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'no_autorizado: el médico solo puede cambiar el estado del turno';
  end if;
  return new;
end;
$$;

create or replace function public.guard_medico_case_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if public.current_app_role() = 'medico' then
    if new.contact_id is distinct from old.contact_id
       or new.member_id is distinct from old.member_id
       or new.doctor_id is distinct from old.doctor_id
       or new.appointment_id is distinct from old.appointment_id
       or new.created_by is distinct from old.created_by then
      raise exception 'no_autorizado: el médico no puede reasignar el expediente';
    end if;
    -- El estado solo cambia a través de advance_case (que marca este flag).
    if new.status is distinct from old.status and coalesce(current_setting('app.advance_case', true), '') <> '1' then
      raise exception 'no_autorizado: el estado del expediente se cambia con las acciones del sistema';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.finance_movements_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  raise exception 'Los movimientos de caja no se editan ni se borran: cargá un ajuste.'
    using errcode = '42501';
end;
$$;

create or replace function public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

delete from supabase_migrations.schema_migrations where version = '0030';
commit;
```

### 0029: RLS restrictiva, `tenant_service` y `anon` sin privilegios

```sql rollback-0029
-- Reversa 0029: se quitan las políticas tenant_isolation / tenant_service_all, la RLS deja de ser forzada,
-- desaparece el rol tenant_service, btree_gist vuelve a public, current_tenant_id vuelve a leer auth.jwt() y se
-- restauran los privilegios de anon/PUBLIC/authenticated que había antes (los default de Supabase).
-- OJO: restaurar los privilegios de anon reabre lo que 0029 cerró. Solo tiene sentido si se vuelve hasta 0025.
begin;

do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename not in ('tenants', 'tenant_domains', 'tenant_counters')
    order by tablename
  loop
    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format('drop policy if exists tenant_service_all on public.%I', t);
    execute format('alter table public.%I no force row level security', t);
  end loop;
end
$$;

create or replace function public.current_tenant_id() RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public', 'pg_temp'
    AS $_$
declare
  claims jsonb := auth.jwt();
  raw text;
  tid uuid;
begin
  if claims is null then
    return null;
  end if;
  if claims ->> 'role' = 'tenant_service' then
    raw := claims ->> 'tenant_id';
  else
    raw := claims -> 'app_metadata' ->> 'tenant_id';
  end if;
  if raw is null or raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  tid := raw::uuid;
  if not public.tenant_is_active(tid) then
    return null;
  end if;
  return tid;
end
$_$;

-- rol tenant_service: primero sus privilegios (en esta base) y después el rol (es del clúster).
-- (DROP OWNED no sirve: postgres no tiene los privilegios del rol, que es noinherit)
revoke all on all tables in schema public from tenant_service;
revoke all on all functions in schema public from tenant_service;
revoke all on all sequences in schema public from tenant_service;
revoke usage on schema public from tenant_service;
revoke tenant_service from authenticator;
drop role tenant_service;

-- después de quitarle todo a tenant_service (si no, el revoke "on all functions" también recorre las de btree_gist)
alter extension btree_gist set schema public;

-- privilegios previos a 0029 (salen del esquema en 0028; son los default de Supabase menos lo que ya se había quitado)
GRANT ALL ON FUNCTION public.advance_case(p_case_id uuid, p_new_status text, p_approved_at date, p_expires_at date, p_events jsonb, p_omit_pending boolean, p_from_status text) TO anon;
GRANT ALL ON FUNCTION public.create_case(p_case jsonb, p_event jsonb) TO anon;
GRANT ALL ON FUNCTION public.finance_movements_immutable() TO anon;
GRANT ALL ON FUNCTION public.guard_last_presidente() TO anon;
GRANT ALL ON FUNCTION public.guard_medico_appointment_update() TO anon;
GRANT ALL ON FUNCTION public.guard_medico_case_update() TO anon;
GRANT ALL ON FUNCTION public.lead_drawer(p_lead_id uuid) TO anon;
GRANT ALL ON FUNCTION public.requeue_reminders(p_case_id uuid, p_events jsonb) TO anon;
GRANT ALL ON FUNCTION public.touch_updated_at() TO anon;
GRANT ALL ON TABLE public.appointments TO anon;
GRANT ALL ON TABLE public.appointments TO authenticated;
GRANT ALL ON TABLE public.asociacion_borradores TO anon;
GRANT ALL ON TABLE public.asociacion_borradores TO authenticated;
GRANT ALL ON TABLE public.business_settings TO anon;
GRANT ALL ON TABLE public.business_settings TO authenticated;
GRANT ALL ON TABLE public.case_events TO anon;
GRANT ALL ON TABLE public.case_events TO authenticated;
GRANT ALL ON TABLE public.consents TO anon;
GRANT ALL ON TABLE public.consents TO authenticated;
GRANT ALL ON TABLE public.contacts TO anon;
GRANT ALL ON TABLE public.contacts TO authenticated;
GRANT ALL ON TABLE public.conversations TO anon;
GRANT ALL ON TABLE public.conversations TO authenticated;
GRANT ALL ON TABLE public.dispensations TO anon;
GRANT ALL ON TABLE public.dispensations TO authenticated;
GRANT ALL ON TABLE public.doctor_availability TO anon;
GRANT ALL ON TABLE public.doctor_availability TO authenticated;
GRANT ALL ON TABLE public.doctor_time_off TO anon;
GRANT ALL ON TABLE public.doctor_time_off TO authenticated;
GRANT ALL ON TABLE public.doctors TO anon;
GRANT ALL ON TABLE public.doctors TO authenticated;
GRANT ALL ON TABLE public.finance_account_balances TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.finance_accounts TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.finance_categories TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.finance_movements TO authenticated;
GRANT ALL ON TABLE public.lead_events TO anon;
GRANT ALL ON TABLE public.lead_events TO authenticated;
GRANT ALL ON TABLE public.leads TO anon;
GRANT ALL ON TABLE public.leads TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.member_payments TO authenticated;
GRANT ALL ON TABLE public.members TO anon;
GRANT ALL ON TABLE public.members TO authenticated;
GRANT ALL ON TABLE public.messages TO anon;
GRANT ALL ON TABLE public.messages TO authenticated;
GRANT SELECT,INSERT,REFERENCES,DELETE,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.org_documents TO authenticated;
GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.public_submissions TO anon;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.purchase_items TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.purchases TO authenticated;
GRANT ALL ON TABLE public.reprocann_cases TO anon;
GRANT ALL ON TABLE public.reprocann_cases TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.stock_movements TO authenticated;
GRANT ALL ON TABLE public.strains TO anon;
GRANT ALL ON TABLE public.strains TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.suppliers TO authenticated;
GRANT SELECT,INSERT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN,UPDATE ON TABLE public.supplies TO authenticated;
GRANT ALL ON TABLE public.supply_stock TO authenticated;
grant all on function public.finance_movements_immutable() to public;
grant all on function public.guard_last_presidente() to public;
grant all on function public.guard_medico_appointment_update() to public;
grant all on function public.guard_medico_case_update() to public;
grant all on function public.lead_drawer(p_lead_id uuid) to public;
grant all on function public.touch_updated_at() to public;

alter default privileges for role postgres in schema public grant all on tables to anon;
alter default privileges for role postgres in schema public grant all on sequences to anon;
alter default privileges for role postgres in schema public grant all on functions to anon;
alter default privileges for role postgres in schema public grant all on tables to authenticated;
alter default privileges for role postgres grant execute on functions to public;

delete from supabase_migrations.schema_migrations where version = '0029';
commit;
```

### 0028: claves por ONG, FK compuestas y tickets

```sql rollback-0028
-- Reversa 0028: tickets con la secuencia global, business_settings con clave (key), FK compuestas -> simples
-- (mismo nombre, ON DELETE, diferibilidad) y unicidades globales otra vez.
-- PRECONDICIÓN: solo filas de The Green God. Con 2+ ONG las unicidades globales pueden chocar (dos ONG con el
-- mismo slug/nombre/dni) y la reversa aborta: en ese caso no hay reversa por SQL, se restaura el respaldo.
begin;

do $$
begin
  if exists (select 1 from public.tenants where id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'reversa 0028: hay ONG además de The Green God; restaurar desde el respaldo';
  end if;
end
$$;

-- ---------- 4) tickets: vuelve la secuencia ----------
drop trigger dispensations_ticket_number on public.dispensations;
drop function public.assign_ticket_number();
-- la secuencia sigue donde la dejó el contador (los tickets nuevos no chocan con los ya emitidos)
select setval('public.dispensation_ticket_seq',
  greatest((select coalesce(max(ticket_number), 0) from public.dispensations), 1),
  (select count(*) > 0 from public.dispensations));
alter table public.dispensations alter column ticket_number set default nextval('public.dispensation_ticket_seq'::regclass);
grant all on sequence public.dispensation_ticket_seq to anon, authenticated;
delete from public.tenant_counters where key = 'ticket';

-- ---------- 3) business_settings ----------
alter table public.business_settings drop constraint business_settings_pkey;
alter table public.business_settings add constraint business_settings_pkey primary key (key);

-- ---------- 2) FK compuestas -> simples ----------
do $$
declare
  fk record;
  del text;
  n int := 0;
begin
  for fk in
    select k.conname, k.conrelid::regclass as child, k.confrelid::regclass as parent,
           ca.attname as col, k.confdeltype, k.confupdtype, k.condeferrable, k.condeferred
    from pg_constraint k
    join pg_namespace s on s.oid = k.connamespace
    join pg_attribute ta on ta.attrelid = k.conrelid and ta.attnum = k.conkey[1]
    join pg_attribute ca on ca.attrelid = k.conrelid and ca.attnum = k.conkey[2]
    join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = k.confkey[2]
    where k.contype = 'f' and s.nspname = 'public' and array_length(k.conkey, 1) = 2
      and ta.attname = 'tenant_id' and pa.attname = 'id'
    order by k.conrelid::regclass::text, k.conname
  loop
    del := case fk.confdeltype
      when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade'
      when 'n' then 'set null' when 'd' then 'set default' end;
    execute format('alter table %s drop constraint %I', fk.child, fk.conname);
    execute format(
      'alter table %s add constraint %I foreign key (%I) references %s (id) on delete %s on update %s %s',
      fk.child, fk.conname, fk.col, fk.parent, del,
      case fk.confupdtype when 'r' then 'restrict' else 'no action' end,
      case when not fk.condeferrable then 'not deferrable'
           when fk.condeferred then 'deferrable initially deferred'
           else 'deferrable initially immediate' end);
    n := n + 1;
  end loop;
  if n <> 47 then
    raise exception 'se esperaban 47 FK compuestas, se revirtieron %', n;
  end if;

  for fk in
    select conname, conrelid::regclass as child from pg_constraint
    where contype = 'u' and connamespace = 'public'::regnamespace and conname like '%\_tenant\_id\_id\_key'
  loop
    execute format('alter table %s drop constraint %I', fk.child, fk.conname);
  end loop;
end
$$;

-- ---------- 1) unicidades globales ----------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('members', 'members_contact_id_key', 'contact_id'),
      ('conversations', 'conversations_channel_external_id_key', 'channel, external_id'),
      ('messages', 'messages_external_id_key', 'external_id'),
      ('org_documents', 'org_documents_file_path_key', 'file_path'),
      ('strains', 'strains_slug_key', 'slug'),
      ('suppliers', 'suppliers_name_key', 'name'),
      ('supplies', 'supplies_name_key', 'name'),
      ('finance_accounts', 'finance_accounts_name_key', 'name'),
      ('finance_accounts', 'finance_accounts_kind_key', 'kind'),
      ('finance_categories', 'finance_categories_kind_name_key', 'kind, name'),
      ('member_payments', 'member_payments_member_id_period_key', 'member_id, period'),
      ('member_payments', 'member_payments_movement_id_key', 'movement_id'),
      ('purchases', 'purchases_movement_id_key', 'movement_id'),
      ('asociacion_borradores', 'asociacion_borradores_conversation_id_key', 'conversation_id'),
      ('profiles', 'profiles_doctor_id_key', 'doctor_id'),
      ('dispensations', 'dispensations_ticket_number_key', 'ticket_number')
    ) as v (tbl, con, cols)
  loop
    execute format('alter table public.%I drop constraint %I', r.tbl, r.con);
    execute format('alter table public.%I add constraint %I unique (%s)', r.tbl, r.con, r.cols);
  end loop;
end
$$;

drop index public.members_dni_uidx;
create unique index members_dni_uidx on public.members (dni) where dni is not null;
drop index public.reprocann_cases_one_active;
create unique index reprocann_cases_one_active on public.reprocann_cases (contact_id)
  where status <> all (array['vencido'::text, 'rechazado'::text]);

delete from supabase_migrations.schema_migrations where version = '0028';
commit;
```

### 0027: columna `tenant_id`

```sql rollback-0027
-- Reversa 0027: sin triggers de tenant, sin columna tenant_id (se van con ella su FK, su índice y su default),
-- sin el trigger de auth.users que creaba el perfil al aparecer el tenant; handle_new_user vuelve a 0024.
-- PRECONDICIÓN: solo filas de The Green God (borrar la columna pierde a qué ONG pertenece cada fila).
begin;

do $$
declare
  t text;
begin
  if exists (select 1 from public.tenants where id <> '00000000-0000-4000-8000-000000000001') then
    raise exception 'reversa 0027: hay ONG además de The Green God; restaurar desde el respaldo';
  end if;
  for t in
    select c.table_name from information_schema.columns c
    join pg_tables p on p.schemaname = c.table_schema and p.tablename = c.table_name
    where c.table_schema = 'public' and c.column_name = 'tenant_id'
      and c.table_name not in ('tenants', 'tenant_domains', 'tenant_counters')
    order by 1
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_default', t);
    execute format('drop trigger if exists %I on public.%I', t || '_tenant_immutable', t);
    execute format('alter table public.%I drop column tenant_id', t);
  end loop;
end
$$;

drop trigger on_auth_user_tenant_set on auth.users;
drop function public.handle_user_tenant_set();
create or replace function public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop function public.valid_app_tenant(jsonb);
-- 0027 le había quitado EXECUTE a anon/authenticated (estado previo: default de Supabase)
grant all on function public.handle_new_user() to anon, authenticated;

delete from supabase_migrations.schema_migrations where version = '0027';
commit;
```

### 0026: núcleo de tenancy

```sql rollback-0026
-- Reversa 0026: se borran las funciones base y las tablas de plataforma (tenants, tenant_domains, tenant_counters).
begin;

drop function public.next_tenant_counter(text);
drop function public.tenant_default_fallback();
drop function public.sole_active_tenant();
drop function public.forbid_tenant_change();
drop function public.current_tenant_id();
drop function public.tenant_is_active(uuid);

drop table public.tenant_counters;
drop table public.tenant_domains;
drop table public.tenants;

delete from supabase_migrations.schema_migrations where version = '0026';
commit;
```

### 0060: crédito automático del alta

**Antes de correr este bloque:** primero revertí el código (el cobro de expensas con crédito). Si hay pagos cubiertos solo con crédito (sin movimiento de caja), el bloque se detiene: esos pagos no se pueden representar sin la columna `credit_applied`; revisalos y decidí qué hacer con ellos antes de reintentar. El crédito consumido vuelve a figurar como no usado al borrar `alta_credit_used`; en los pagos con crédito parcial, el monto de caja queda como estaba.

```sql rollback-0060
begin;

do $$
begin
  if exists (select 1 from public.member_payments where movement_id is null) then
    raise exception 'hay pagos cubiertos solo con crédito del alta: revisalos antes de volver atrás';
  end if;
end $$;

create or replace function public.finance_register_member_payment(
  p_member_id uuid,
  p_period text,
  p_account uuid,
  p_amount numeric,
  p_paid_on date,
  p_note text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  select next_due_date into v_due from public.members
   where id = p_member_id and tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  -- Las ONG nuevas no siembran categorías de Finanzas: se crea la de cuotas si falta (sin ella el insert falla).
  insert into public.finance_categories (tenant_id, name, kind, system)
  values (v_tenant, 'Cuotas de socios', 'ingreso', true)
  on conflict do nothing;
  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'ingreso' and name = 'Cuotas de socios';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (v_tenant, p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;

  insert into public.member_payments (tenant_id, member_id, period, amount, movement_id, paid_on, created_by)
  values (v_tenant, p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());

  -- Próximo vencimiento: primer día del mes siguiente al período, conservando el día
  -- del vencimiento actual (tope 28). Solo avanza; cargar un mes viejo no lo retrasa.
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);

  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end,
         status          = case when status = 'en_alta' then 'activo' else status end
   where id = p_member_id and tenant_id = v_tenant;

  -- Primera expensa de un socio en incorporación: se cierra el onboarding.
  update public.member_onboarding
     set step = 'activa', step_changed_at = now(), due_at = null
   where tenant_id = v_tenant and member_id = p_member_id and step in ('condiciones_aceptadas', 'alta_pagada');

  return v_mov;
end;
$$;

alter table public.member_onboarding drop constraint member_onboarding_credit_used_check;
alter table public.member_onboarding drop column alta_credit_used;
alter table public.member_payments drop constraint member_payments_amount_check;
alter table public.member_payments drop column credit_applied;
alter table public.member_payments add constraint member_payments_amount_check check (amount > 0);
alter table public.member_payments alter column movement_id set not null;
grant insert on public.member_payments to authenticated;
create policy "admin_insert_member_payments" on public.member_payments for insert to authenticated with check (public.can_finance() and created_by = auth.uid());

delete from supabase_migrations.schema_migrations where version = '0060';

commit;
```
