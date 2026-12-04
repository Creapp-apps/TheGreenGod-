# Despliegue de la Fase 1 (multi-ONG) en producción

Este documento explica cómo pasar a producción las migraciones 0026 a 0034 junto con el código de la rama `feat/miong-fase-0`. Si algo sale mal, la vuelta atrás está en `tenancy-rollback.md`.

## La regla más importante: base y código van juntos

La base nueva no funciona con el código viejo, y el código nuevo no funciona con la base vieja. Ejemplos concretos:

- **Bandeja de mensajes:** el código viejo guarda los mensajes entrantes con `onConflict: "channel,external_id"`. Desde 0028 esa unicidad es `(tenant_id, channel, external_id)`. Con código viejo y base nueva, **los mensajes de WhatsApp e Instagram no se guardan**.
- **Usuarios nuevos:** el código viejo crea usuarios sin `app_metadata.tenant_id`. Desde 0032 un usuario sin ese dato no recibe perfil y no ve nada.
- **Archivos:** el código viejo sube archivos sin la carpeta de la ONG. Desde 0031 eso falla o deja fotos rotas.

Por eso todo se hace **en una sola ventana de mantenimiento**: la app queda cerrada mientras se migra la base y se publica el código nuevo.

## Antes del día del despliegue

1. **Ensayo obligatorio en un proyecto de staging.** Creá un proyecto de Supabase aparte, restaurale una copia de la base de producción y corré ahí todo este documento, de punta a punta. Motivos:
   - La 0029 corre `alter extension btree_gist set schema extensions`. En local funciona, pero en el proyecto hospedado **no se probó**. Si el rol de las migraciones no tiene permiso, la 0029 aborta. Ver "Si la 0029 aborta" más abajo.
   - Hay otros dos puntos que solo se pueden ver en el hospedado: que `postgres` tenga `bypassrls` y que acepte tokens firmados con el rol `tenant_service`.
   - El relleno de `tenant_id` solo se probó con datos de prueba, no con los datos reales.
2. **Plan con respaldos.** Supabase Free no hace respaldos automáticos. Antes del despliegue: plan Pro, o un respaldo propio probado (`backup-restore.md`).
3. **Regla de las ONG (bloqueo de release):** en producción tiene que haber **una sola fila** en `public.tenants` (The Green God). No crees una segunda ONG, **en ningún estado** (tampoco `provisioning`), hasta que llegue la Fase 3 (`getTenantDb`). Motivo: 29 archivos del servidor usan el cliente admin sin filtrar por ONG (ver el informe de la Fase 1, "Huecos de la app"). Desde 0034, si aparece una segunda ONG viva, los inserts del servidor fallan en vez de caer en TGG: la app de TGG deja de guardar leads, turnos y mensajes.
4. **Avisá a los usuarios** la fecha y la hora. Van a tener que volver a iniciar sesión.

## El día del despliegue (en este orden)

1. **Cerrá la app.** Pausá el proyecto en Vercel o publicá una página de mantenimiento. Desde acá nadie escribe ni sube archivos.
2. **Respaldo.** Respaldo completo de la base y lista de archivos de storage (`backup-restore.md`). Guardá también la salida de los conteos por tabla.
3. **Mover los archivos de storage** a la carpeta de la ONG, con `storage-prefijo-ong.md`. Si queda algún archivo sin carpeta, la 0031 se frena (a propósito).
4. **Aplicar las migraciones 0026 a 0034**, todas juntas. No dejes la base en un punto intermedio: por ejemplo, 0029 sin 0030 deja funciones que cruzan de ONG.
5. **Verificar la base:** `psql "$DB_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql`. Tiene que terminar en `RESULTADO: PASS (0 FAIL)`. Si da FAIL, no publiques el código: volvé atrás (`tenancy-rollback.md`).
6. **Publicar el código nuevo** (la rama con la Fase 1).
7. **Prueba rápida a mano:** entrar como presidente, ver socios, registrar una dispensa (tiene que salir con número de ticket), subir una foto de médico, mandar un WhatsApp de prueba y ver que aparece en la bandeja.
8. **Abrir la app** y avisar.

## Las sesiones abiertas (qué van a ver los usuarios)

- Los tokens de sesión duran 1 hora (`jwt_expiry: 3600`). El servidor los valida en el propio servidor (`getClaims`), sin preguntarle a Supabase.
- Un token emitido **antes** de la 0032 no trae `tenant_id`. Con ese token el usuario ve **"Acceso denegado"** hasta que el token se renueva (hasta 1 hora) o hasta que vuelve a entrar.
- La página `/acceso-denegado` ahora tiene un botón **"Cerrar sesión"**: el usuario lo toca, vuelve a entrar y listo. Avisalo en el mensaje a los usuarios.
- La solución de fondo (renovar el token en el proxy cuando le falta la ONG) queda pendiente para antes del primer despliegue real o para la Fase 2.

## Crear el primer presidente (o cualquier usuario fuera de la app)

El perfil de un usuario se crea **solo** si su `app_metadata.tenant_id` es una ONG válida. Un usuario creado desde el panel de Supabase (Studio) no trae ese dato, así que **queda sin perfil y sin acceso**.

Camino correcto:

1. Crear el usuario con la API admin, mandando la ONG en `app_metadata`:

   ```bash
   curl -X POST "$SUPABASE_URL/auth/v1/admin/users" \
     -H "apikey: $SERVICE_ROLE_KEY" -H "Authorization: Bearer $SERVICE_ROLE_KEY" \
     -H "Content-Type: application/json" \
     -d '{"email":"presidente@ejemplo.org","password":"…","email_confirm":true,
          "app_metadata":{"tenant_id":"00000000-0000-4000-8000-000000000001"},
          "user_metadata":{"full_name":"Nombre Apellido"}}'
   ```

   El trigger crea el perfil en TGG con rol `paciente`.
2. Darle el rol: `update public.profiles set role = 'presidente' where id = '<id del usuario>';` (desde el editor SQL).

Si el usuario ya se creó desde Studio: `update auth.users set raw_app_meta_data = raw_app_meta_data || '{"tenant_id":"00000000-0000-4000-8000-000000000001"}' where email = '…';`. Ese cambio dispara el trigger y crea el perfil. Después, el paso 2.

Los demás usuarios se crean desde la app: **Ajustes → Roles de la ONG → Crear usuario** (ya manda la ONG).

## Si la 0029 aborta en `btree_gist`

Las migraciones 0001 a 0034 no se editan. Si en staging la 0029 falla en `alter extension btree_gist set schema extensions`:

1. La 0029 corre en una transacción: si falla, no deja nada a medias. La base queda en 0028.
2. Mové la extensión a mano con un rol que tenga permiso (en Supabase hospedado, desde el editor SQL, que corre como `postgres`; si no alcanza, pedilo a soporte de Supabase):

   ```sql
   alter extension btree_gist set schema extensions;
   ```

3. Volvé a aplicar las migraciones. La 0029 vuelve a correr la misma sentencia; con la extensión ya en `extensions`, no cambia nada y sigue.
4. Si no se puede mover la extensión, **no despliegues**: hace falta una migración nueva (0035) que trate ese caso, revisada y ensayada.

Hacé este ensayo en staging. Nunca descubras este problema en producción.

## Config de Auth del proyecto hospedado

Signup desactivado, MFA TOTP activado y Confirm email desactivado se replican a mano en el dashboard: ver `auth-config-hospedado.md`.
