# Restaurar una sola ONG desde un respaldo completo

- **Disparador:** una ONG perdió o rompió datos (borrado por error, bug, corrupción) y el resto de las ONG está bien; o una ONG cancelada pidió recuperar datos dentro del plazo de retención.
- **Quién lo corre:** un operador con acceso a la base (superadmin `owner` más quien tenga la cadena de conexión). **Nunca** se restaura el respaldo completo encima de la base viva: pisaría a las demás ONG.
- **A quién avisar:** a la Presidencia de la ONG (qué se recupera y qué no, y hasta qué fecha llega el respaldo) y al responsable del producto.

El respaldo se toma con `scripts/backup-local.sh` (ver `backup-restore.md`): un `.dump` con los esquemas `public`, `auth` y `storage` y su `.sha256`. **No incluye los archivos de Storage** (solo las filas de `storage.objects`).

## Antes de empezar

1. Elegir el respaldo más reciente **anterior** al daño y verificarlo: `shasum -a 256 -c <archivo>.sha256`.
2. Congelar la ONG para que nada escriba mientras se restaura: **ONG → detalle → Controles → Suspender**.
3. Tomar un respaldo nuevo de la base actual (`backup-restore.md`): es la reversa de esta operación.
4. Conseguir la `tenant_id` de la ONG (`select id, slug, status from tenants where slug = '<slug>'`).

Una ONG ya **purgada** (`purged_at` fijado) no se puede reactivar desde el panel (`invalid_transition`; `plataforma.md`). Su recuperación es un trabajo aparte: crear una ONG nueva con otro slug y cargar las filas cambiando `tenant_id`, con las claves foráneas compuestas `(tenant_id, id)` de por medio. Decidirlo con el responsable del producto antes de empezar.

## Paso 1: restaurar el respaldo en una base temporal

Mismo procedimiento que `backup-restore.md`, en una base descartable (no la de producción):

```bash
createdb restore_ong
psql restore_ong -c "create extension if not exists btree_gist" -c "create extension if not exists pgcrypto"
pg_restore --no-owner --no-privileges -d restore_ong <archivo.dump>
```

El error `schema "public" already exists` es esperado y benigno. Anotar la cadena de conexión de la temporal como `$TEMP_URL` y la de destino como `$DEST_URL` (secretos: no van al repo ni a un historial compartido).

## Paso 2: copiar solo las filas de esa ONG

El orden sale de `purge_tenant_rows` (`supabase/migrations/0048_platform_core.sql`): la purga borra hijos antes que padres; para insertar se usa el **orden inverso**. La lista vigente es el arreglo `ordered` de esa función; leerla ahí antes de cada restauración, porque cambia cuando se suman tablas.

1. Por cada tabla de la lista, de la última a la primera (padres primero), exportar las filas de la ONG de la temporal (**`tenants` filtra por `id`, no por `tenant_id`**: `where id = '<TENANT_ID>'`):
   ```bash
   psql "$TEMP_URL" -c "\copy (select * from public.<tabla> where tenant_id = '<TENANT_ID>') to '<tabla>.csv' csv header"
   ```
2. Si se recupera solo lo que falta (la ONG sigue viva), cargar a una tabla de paso e insertar con `on conflict do nothing`; si hay que reemplazar, borrar antes en orden de dependencias (hijos primero) **solo** las filas de esa `tenant_id` y dentro de una transacción (`begin; ... commit;`).
3. **Aviso (usuarios recreados):** si los usuarios de Auth se recrean, tendrán ids nuevos y las columnas con clave foránea a `profiles` (`created_by`, etc.) harán fallar el insert porque los ids viejos ya no existen: dejar esas columnas en null o mapear los ids viejos a los nuevos antes de cargar.
4. Restaurar **sin** estas tablas, que dependen de usuarios de Auth (siguiente sección): `profiles`, `tenant_users`, `password_resets`, `login_throttle`.
5. No restaurar `tenant_integrations` salvo que sea necesario: los secretos están cifrados con `INTEGRATIONS_KEK_<n>` y atados a la ONG; si se restauran filas de un respaldo anterior a una rotación de KEK, la versión vieja de la clave tiene que seguir cargada (`rotacion-claves.md`). Lo más simple es que la Presidencia vuelva a cargar las credenciales en Ajustes → Integraciones.
6. Los triggers de inmutabilidad (finanzas, `guard_last_presidente`) pueden frenar inserciones; solo la purga los saltea (`app.tenant_purge`). Si frenan, no desactivarlos: restaurar en el orden correcto y consultar antes de forzar nada.

## Paso 3: Storage por prefijo

Los archivos viven bajo `<tenant_id>/…` en 6 buckets (los de la ONG más `platform-exports`; ver `storage-prefijo-ong.md`). El respaldo de base no los trae. Si existe una copia de los buckets (hoy es un pendiente, `backup-restore.md`), restaurar **solo** el prefijo de la ONG:

```bash
supabase storage cp -r ss:///<bucket>/<TENANT_ID> <carpeta de la copia>/<bucket>/<TENANT_ID>   # bajar de la copia (si es otro proyecto)
supabase storage cp -r <carpeta de la copia>/<bucket>/<TENANT_ID> ss:///<bucket>/<TENANT_ID>   # subir al destino
```

(Los comandos `supabase storage` requieren `--experimental` en algunas versiones del CLI: confirmar con `supabase storage cp --help`.) Sin copia de los buckets, las filas que apuntan a un archivo inexistente (`doctors.avatar_url`, `strains.image_url`, `org_documents.file_path`, `purchases.receipt_path`, `landing_media`) quedan rotas: avisar a la ONG para que vuelva a subirlos.

## Lo que no se puede restaurar: usuarios de Auth

`profiles.id` y `tenant_users.auth_user_id` apuntan a `auth.users`. Insertar usuarios de Auth con SQL no es una vía soportada (hashes, identidades, factores de MFA). Se recrean:

1. Si la ONG sigue viva, sus usuarios siguen existiendo: no se toca Auth.
2. Si no (o si faltan), la Presidencia vuelve a invitar a su gente desde **Roles** (cada usuario nuevo tiene un id nuevo y tiene que registrar su contraseña y su TOTP de nuevo) o, para el Presidente, el superadmin repite el alta con el mismo slug y email según `plataforma.md`.
3. Las columnas que guardan "quién hizo esto" con el id viejo de un usuario no se remapean solas: avisar a la ONG de que la autoría histórica puede quedar apuntando a un usuario que ya no existe.

## Paso 4: verificar con conteos y hashes

Mismo criterio que el ensayo (`backup-restore.md`: 29 de 29 tablas idénticas). Para cada tabla restaurada, correr en la temporal y en el destino y comparar:

```sql
select count(*) as filas,
       md5(coalesce(string_agg((to_jsonb(t) - 'tenant_id' - 'updated_at')::text, ',' order by (to_jsonb(t) - 'tenant_id' - 'updated_at')::text), '')) as huella
from public.<tabla> t
where tenant_id = '<TENANT_ID>';
```

(El `- 'tenant_id'` va si se restauró con otra `tenant_id`; en una restauración a la misma ONG se puede dejar.) Tienen que coincidir los conteos y las huellas de todas las tablas que se restauraron. Verificar también: Presidente puede entrar, la portada carga con la marca de la ONG, un archivo de cada bucket abre.

## Paso 5: reabrir

1. **Reactivar** la ONG (Controles → Reactivar) y observar las alertas durante un día.
2. Borrar la base temporal: `dropdb restore_ong`, y destruir los `.csv` y el `.dump` cifrados que ya no hagan falta (contienen datos de salud).
3. Anotar fecha, respaldo usado, tablas y qué no se recuperó (para el aviso a la ONG).
