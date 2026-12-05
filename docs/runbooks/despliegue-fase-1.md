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

## Fase 2 (identidad por ONG: 0035, 0036 y 0037)

La Fase 2 se despliega **igual que la Fase 1**: en una ventana de mantenimiento, base y código juntos. La reversa está en `tenancy-rollback.md` (bloques 0037, 0036 y 0035). La lista de pendientes y bloqueos está en `docs/superpowers/spikes/FASE-2-INFORME.md`.

### Por qué base y código van juntos

La 0035 cambia el email de cada usuario en Auth por un **alias** (`u_<uuid aleatorio>@t-<…>.id.miong.invalid`; el uuid no es el id del usuario). El email real queda guardado en `tenant_users.login_email` y **la contraseña no cambia**. El login nuevo traduce el email real al alias. Por eso:

- **Código viejo con base nueva:** nadie puede entrar (Auth ya no conoce el email real).
- **Código nuevo con base vieja:** nadie puede entrar (no existe `tenant_users`).

**Cuidado con el Instant Rollback de Vercel.** Si después de aplicar 0035 algo falla y alguien vuelve al código anterior desde Vercel (Instant Rollback o redeploy de un commit viejo), **todos quedan afuera**: el código viejo busca el email real y Auth ya tiene el alias. Con 0035 aplicada no se revierte solo el código: o se revierte también la base (`tenancy-rollback.md`, bloques 0037–0035, con el código de la Fase 1), o se arregla hacia adelante con el código de la Fase 2.

### Antes del día del despliegue

1. Ensayo en staging, de punta a punta (como en la Fase 1). En ese ensayo confirmá que **el rol que corre las migraciones en el hospedado puede hacer `UPDATE` sobre `auth.users` y `auth.identities`**: la 0035 los modifica (en local corre como `postgres` y anda; en el hospedado no se probó). Si no puede, la 0035 aborta entera y no deja nada a medias.
2. **Config de Auth a mano** en el proyecto hospedado (`auth-config-hospedado.md`): signup desactivado, TOTP activado, Confirm email desactivado y **límite de intentos de inicio de sesión por IP** (Rate Limits) al menos tan estricto como el local.
3. **Variables de entorno en Vercel:**
   - `SITE_URL`: base de los enlaces de invitación y recuperación. Sin ella, en producción no se arman los enlaces.
   - `RESEND_API_KEY`: la clave de Resend, con el dominio verificado.
   - `MAIL_FROM`: el remitente, una dirección del dominio verificado en Resend (por ejemplo `no-reply@…`). Sin ella, el mail no sale aunque esté la clave.

   **Sin `RESEND_API_KEY` y `MAIL_FROM` no sale ningún mail**: la pantalla de Roles muestra el enlace de invitación para copiarlo y mandarlo por otro medio, y "Olvidé mi contraseña" no le llega a nadie.
4. Avisá a los usuarios: **entran con el mismo email y la misma contraseña de siempre**. Las sesiones abiertas siguen andando (ver abajo).

### El día del despliegue

1. Cerrá la app y hacé un respaldo (igual que en la Fase 1).
2. Aplicá **0035, 0036 y 0037 juntas**.
3. `psql "$DB_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql` → `RESULTADO: PASS (0 FAIL)`. Además, este control tiene que dar `0`:

   ```sql
   select count(*) from auth.users u join public.profiles p on p.id = u.id
   left join public.tenant_users tu on tu.auth_user_id = u.id
   where tu.auth_user_id is null or u.email is distinct from tu.alias_email;
   ```

4. Publicá el código de la Fase 2.
5. Prueba rápida: entrar como presidente con el **email real** y la contraseña de siempre; en Ajustes → Roles, ver que la lista muestra emails reales (nunca un `…miong.invalid`); crear un usuario de prueba con invitación y borrarlo.
6. Verificá el límite de intentos de Auth (`auth-config-hospedado.md`, "Verificación").
7. Crear el superadmin con `scripts/create-platform-admin.ts … --yes-hosted` y, **en la misma sesión**, abrir el enlace de invitación, elegir la contraseña, entrar por `/plataforma/login` y registrar el TOTP. El enlace es un secreto: no lo pegues en chats ni tickets; si se filtra o vence, borrá ese usuario y crealo de nuevo.
8. Abrí la app.

### Las sesiones abiertas en la Fase 2

Las sesiones **no se cortan** con la 0035. El token de cada usuario conserva el mismo usuario (`sub`) y la misma ONG (`app_metadata.tenant_id`). Lo único que cambia es el email que trae el token: pasa a ser el alias cuando el token se renueva. El código de la Fase 2 nunca lo muestra (`requireUser` oculta cualquier alias). Para volver a entrar después de cerrar sesión, se usa el email real y la contraseña de siempre.

### Crear un usuario de una ONG fuera de la app (después de la Fase 2)

El camino de "Crear el primer presidente" de arriba **ya no alcanza**: un usuario de Auth con su email real y sin fila en `tenant_users` no puede entrar. Lo normal es crearlos desde **Ajustes → Roles**. Si hace falta hacerlo a mano (por ejemplo, porque no queda ningún presidente):

1. Crealo con la API admin, como arriba (email real, contraseña y `app_metadata.tenant_id`).
2. Pasalo a alias desde el editor SQL, en una transacción (lo mismo que hizo la 0035 con los usuarios existentes):

   ```sql
   begin;
   with u as (
     select id, lower(email) as real_email,
            'u_' || gen_random_uuid() || '@t-' || left(replace(raw_app_meta_data ->> 'tenant_id', '-', ''), 12) || '.id.miong.invalid' as alias,
            (raw_app_meta_data ->> 'tenant_id')::uuid as tenant_id
     from auth.users where email = 'presidente@ejemplo.org'
   )
   insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email)
   select id, tenant_id, real_email, alias from u;
   update auth.users u set email = tu.alias_email,
          raw_user_meta_data = coalesce(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', tu.alias_email)
   from public.tenant_users tu where tu.auth_user_id = u.id and u.email = 'presidente@ejemplo.org';
   update auth.identities i set identity_data = coalesce(i.identity_data, '{}'::jsonb) || jsonb_build_object('email', tu.alias_email)
   from public.tenant_users tu where tu.auth_user_id = i.user_id and i.provider = 'email' and tu.login_email = 'presidente@ejemplo.org';
   commit;
   ```

3. Dale el rol en `profiles`, como arriba.

## Fase 3 (ruteo por Host, `getTenantDb` y 0038–0042)

La Fase 3 cambia **cómo se elige la ONG de cada pedido** (por `Host`, con un header firmado por el proxy) y **cómo el servidor habla con la base** (`getTenantDb` y `getTenantStorage` en lugar del cliente de servicio crudo). Trae cinco migraciones: 0038 (slugs, redirecciones y estado de dominios), 0039 (storage para `tenant_service`), 0040 (recorte de `tenant_service`), 0041 (retira el fallback de ONG única) y 0042 (límite de intentos del TOTP). El estado ya aplicado en el proyecto hospedado y lo que falta está en `estado-hospedado.md`.

### Orden y ventana

1. **Primero** (días antes): confirmar en staging que PostgREST hospedado acepta un JWT HS256 firmado por nosotros con el rol `tenant_service` (ver "Plan A o plan B"). Hasta confirmarlo, `TENANT_DB_MODE=filter` (decisión registrada en el ledger de la fase: plan B por defecto).
2. Cargar las variables nuevas en Vercel (Production):

   | Variable | Valor |
   |---|---|
   | `MIONG_ROOT_DOMAIN` | `miong.com.ar` |
   | `PLATFORM_HOST` | `app.miong.com.ar` |
   | `TENANT_HEADER_SECRET` | 48 bytes aleatorios en base64 (`openssl rand -base64 48`). Lo firma y lo lee solo el servidor. Si falta, **todo responde 503 a propósito** (falla cerrado). |
   | `TENANT_DB_MODE` | `filter` (plan B) o `jwt` (plan A, solo tras verificar HS256) |
   | `SUPABASE_JWT_SECRET` | El secreto JWT del proyecto Supabase. Solo hace falta con `TENANT_DB_MODE=jwt`. |
   | `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` | Solo Production, para dominios propios (`dominios.md`). |

   **No** poner `DEV_TENANT_SLUG` en producción (es solo para desarrollo y el modo dev lo exige estricto).
3. En la ventana de mantenimiento, **0038 a 0042 en la misma ventana que el código nuevo**: `supabase db push` (o la aplicación por tu medio) y publicar el código de la Fase 3 sin dejar pasar tráfico entre una cosa y la otra. El código viejo con 0041 aplicada falla (ver abajo); el código nuevo con la base vieja también (no existe `mfa_throttle_hit`, `tenant_slug_redirects`, etc.).
4. `psql "$DB_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql` → `RESULTADO: PASS (0 FAIL)`.
5. Hasta cerrar la Fase 3 debe seguir dando `0`:

   ```sql
   select count(*) from public.tenants
   where id not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000ff');
   ```

   La segunda ONG real es de la Fase 7; mientras tanto no se crean ONG nuevas en un entorno real.
6. Probar en el host real: `curl -sI https://<host de TGG>/` (200), `/admin` (redirige al login con `Cache-Control: private, no-store`), un host inventado (404 uniforme), y entrar con el presidente.
7. Correr `scripts/verify-cache-headers.sh` contra un build local con el mismo código antes de publicar (ver `cache-fase-3.md`).

### Plan A o plan B (`TENANT_DB_MODE`)

- **`filter` (plan B):** el servidor usa la clave de servicio, pero cada consulta sale con el filtro `tenant_id` inyectado, la lista blanca de tablas y la comprobación de que la ONG está activa. Es el modo por defecto. Ninguno de los dos planes se probó todavía contra el Supabase hospedado (solo local: `pnpm e2e:f3` corre los dos); ver `estado-hospedado.md`.
- **`jwt` (plan A):** el servidor firma un JWT HS256 de corta vida con rol `tenant_service` y ONG, y PostgREST/Storage aplican las políticas de 0039 y 0040. Antes de activarlo hay que **verificar en el hospedado** que PostgREST acepta ese token con el secreto del proyecto: pedir una tabla de ONG con el token (200 y solo filas de la ONG) y una tabla de plataforma (403/401). Si no anda, queda en `filter`. Registrar la decisión en el informe.

### No usar el Instant Rollback con la 0041 aplicada

La 0041 **retira el fallback** que completaba `tenant_id` en los inserts del código viejo (el código anterior a la Fase 3 inserta sin `tenant_id` y dependía del trigger `<tabla>_tenant_default`). Con la 0041 aplicada, el Instant Rollback de Vercel o un redeploy de un commit anterior a la Fase 3 hace que **fallen todos los inserts**. Si algo sale mal después de la 0041:

- Se arregla **hacia adelante** con el código de la Fase 3, o
- se revierte la base con `rollback-0042` y `rollback-0041` de `tenancy-rollback.md` **junto con** el código anterior (bloques en orden, 0042 primero).

El código de la Fase 3 funciona con o sin el fallback. Por eso la 0041 es la que cierra la puerta de vuelta; la reversa de las demás **no es libre**:

- **0038: se revierte SOLO junto con el código anterior.** El código de la Fase 3 la necesita: `src/lib/tenant/lookup.ts` filtra por `tenant_domains.status` y lee `tenant_slug_redirects`, y `domains/service.ts` usa `set_primary_domain`, todo creado por la 0038. Con la 0038 revertida y el código nuevo arriba, los dominios propios y los slugs desconocidos responden 503 (en vez de 404).
- **0040:** se puede revertir sola (devuelve permisos a `tenant_service`; el código nuevo sigue andando igual, en `jwt` y en `filter`).
- **0039:** sola solo con `TENANT_DB_MODE=filter` (en `jwt`, `getTenantStorage` falla sin ella).
- **0042:** sola solo si nadie necesita verificar TOTP: `/plataforma/mfa` llama a sus funciones y falla sin ellas.

### Reversa

`tenancy-rollback.md` tiene un bloque por migración: `rollback-0042`, `rollback-0041`, `rollback-0040`, `rollback-0039` y `rollback-0038` (y los de Fase 2 y 1). Se ensayó de 0042 a 0026 en local con datos (`scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`): esquema idéntico a 0025 al volver y al reaplicar.

### No arrancar `next start` con bind restringido

No uses `next start -H 127.0.0.1` ni un `HOSTNAME` restringido a loopback detrás de un proxy propio. El 404 uniforme (host desconocido, ONG suspendida, dominio sin verificar) se reescribe a `/_not-found` **por el Host del pedido**, y con el servidor atado a loopback ese GET se **cuelga**. Que en Vercel no pase **no está probado** (el 404 es un `NextResponse.rewrite("/_not-found")` en `src/proxy.ts`; el E2E solo corrió sin `-H`): **verificar en un Preview**. Si se autoaloja, escuchar en `0.0.0.0` y filtrar por firewall.

**Gate de deploy:** contra el deployment (Preview o staging) tiene que dar un 404 rápido, sin timeout:

```bash
curl -sS -m 10 -o /dev/null -w '%{http_code} %{time_total}\n' -H "Host: inventado.miong.com.ar" <deployment>
```

### Lo que NO es de este despliegue

Dispensario, finanzas (salvo insumos), expedientes, bandeja y la conversión de leads siguen con el cliente de sesión y RLS (no usan la clave de servicio): migrarlos a `getTenantDb` exige una migración 0043 con GRANT nuevos para `tenant_service`. El envío por Meta usa credenciales globales de TGG hasta la Fase 5. Ver `FASE-3-INFORME.md`.

## Fase 4 (marca por ONG y módulos a `getTenantDb`: 0043, 0044 y 0045)

La Fase 4 trae tres migraciones: **0043** (nuevos permisos de `tenant_service` para dispensario, finanzas, expedientes, bandeja y conversión de leads, que pasan de cliente de sesión a `getTenantDb`), **0044** (tabla `tenant_branding`, con la fila de TGG sembrada con su paleta histórica) y **0045** (permisos de `tenant_service` sobre `tenant_branding`). El estado ya aplicado en el hospedado está en `estado-hospedado.md` (sección "Fase 4"). Detalle de la fase: `docs/superpowers/spikes/FASE-4-INFORME.md`.

### Orden y ventana

0. **Gate previo al tráfico: dominio actual de TGG y DNS comodín.** Tras desplegar, el dominio actual de TGG da 404: `classifyHost` lo trata como dominio propio y `src/lib/tenant/lookup.ts` solo lo resuelve si está en `tenant_domains` con `status = 'verified'` (`dominios.md`: no está cargado). Además `getTenantSiteBase` (`src/lib/platform/tenants.ts`) arma `https://the-green-god.<MIONG_ROOT_DOMAIN>` antes de mirar `SITE_URL`, y el enlace de firma de WhatsApp de TGG sale a ese subdominio: no funciona sin DNS comodín. Huevo y gallina: para cargar el dominio desde Ajustes → Dominios, TGG necesita sesión en un host que ya resuelva. Orden: (a) DNS comodín de `MIONG_ROOT_DOMAIN` activo y el dominio comodín en Vercel; (b) cargar y verificar el dominio actual de TGG (por la UI desde `<slug>.<root>` o por SQL con respaldo previo) y marcarlo primario; (c) recién entonces mandar tráfico de producción. Mientras tanto, el proyecto de Vercel pausado o sin apuntar. **Chequeo post-deploy:** el enlace de firma que manda el bot de TGG apunta al host correcto y abre.
1. **0043, 0044 y 0045 van juntas, en ese orden** (`supabase db push`; en el hospedado de TGG **ya están aplicadas**, ver `estado-hospedado.md`). En un entorno nuevo, en la misma ventana que el código. No las separes:
   - Código F4 con la base sin 0043: en plan A (`jwt`) dispensario, finanzas, expedientes, bandeja y convert fallan con "permission denied"; en plan B (`filter`, el modo por defecto) los permisos no aplican porque usa la clave de servicio, pero el código y la base quedan desalineados: no lo dejes así.
   - Código F4 con la base sin 0044/0045: el sitio sigue funcionando con la marca base (paleta neutra y `tenants.name`; hay un `console.error` en los logs) y **Ajustes → Marca no puede guardar**.
   - Las tres migraciones solo **suman** (una tabla y permisos), así que el código de la Fase 3 sigue andando con ellas aplicadas; por eso se pueden aplicar antes del deploy si hace falta, pero la marca de TGG no se ve hasta el código nuevo.
2. Correr `scripts/verify-tenant-migration.sql` → `RESULTADO: PASS (0 FAIL)`.
3. Variables de entorno: la Fase 4 no agrega ninguna. Sigue valiendo la lista de la Fase 3 (`TENANT_HEADER_SECRET`, `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_DB_MODE`, etc.). `SITE_URL` ya no llega a los enlaces del bot de ninguna ONG salvo TGG legado.
4. **Después del deploy, subir los logos de TGG** (isotipo y logo con nombre, **PNG o JPEG**, hasta 512 KB y 4096 px de lado; hay copias en `docs/brand/tgg/`) desde **Ajustes → Marca**, entrando como Presidente. Hasta entonces TGG se ve con el isotipo neutro y los comprobantes salen sin logo. No se escribió un script de carga (decisión registrada). Los WebP se aceptan, pero no se incrustan en los PDF.
5. Prueba rápida: la portada de TGG con su nombre y colores; Ajustes → Marca (cambiar un color y ver el aviso de contraste, volver atrás); un comprobante de dispensa con el nombre; `/login` con el nombre de la ONG; `scripts/verify-cache-headers.sh` contra un build local con el mismo código.

### Reversa y advertencia

**Revertir primero el código, después la base.** Cada bloque de `tenancy-rollback.md` lo dice, pero acá va la regla corta:

1. Publicar el código **anterior a la Fase 4** (commit anterior a `ac52211`; el código de la Fase 3 sirve). **No** uses el Instant Rollback de Vercel a un commit anterior a la Fase 3 (la 0041 sigue aplicada).
2. Recién después, `rollback-0045`, `rollback-0044` y `rollback-0043` (en ese orden; 0045 y 0043 se pueden correr solas, 0044 borra la tabla y los logos subidos quedan en Storage).
3. Si se hace al revés: con 0043 o 0045 revertidas y el código F4 arriba, en plan A (`jwt`) los cinco módulos y la lectura de la marca dan "permission denied" (la marca cae a la base, los módulos fallan); en plan B funcionan por la clave de servicio, pero queda desalineado; con 0044 revertida y el código F4 arriba, falla la lectura y el guardado de la marca. No hay fuga de datos en ningún caso.

Ensayo: `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` recorre de 0045 a 0026 (esquema idéntico a 0025).

### Lo que NO es de este despliegue

El envío por Meta sigue con las credenciales globales de TGG, y el webhook y los crons siguen atados a TGG, hasta la Fase 5. La fila de `tenant_branding` de una ONG nueva no se crea sola hasta la Fase 6 (sin fila se muestra la marca base).

## Fase 5 (integraciones de Meta por ONG, bot y crons por ONG: 0046 y 0047)

La Fase 5 trae **0046** (`tenant_integrations`, credenciales cifradas por ONG) y **0047** (uso y límites por ONG). **No están aplicadas en el hospedado** (`estado-hospedado.md`, sección "Fase 5"). El procedimiento completo está en `integraciones-meta.md`; el resumen:

1. Cargar `INTEGRATIONS_KEK_1` e `INTEGRATIONS_KEK_CURRENT=1` en Vercel y guardarlas aparte (perderlas es perder las credenciales).
2. Respaldo (`backup-restore.md`) y verificar `pgcrypto` en el esquema `extensions` antes del `supabase db push` (0046 usa `extensions.gen_random_bytes`).
3. Aplicar 0046 y 0047 y correr `scripts/verify-tenant-migration.sql`.
4. **Antes de desplegar**, correr `scripts/migrate-tgg-integration.ts` (simulacro, después `--yes-hosted --i-have-a-backup`): la cuña del webhook viejo del código nuevo lee la fila de la base, no las variables; sin la fila, el bot de TGG deja de recibir.
5. Desplegar, probar por la cuña, registrar la URL nueva en Meta con la cuña viva, observar y recién después retirar la cuña y las variables de Meta.
6. `WHATSAPP_CHAT_NUMBER` deja de existir: el número del chat público se carga por ONG en Ajustes → Integraciones (sin número no se muestra el botón de volver a WhatsApp tras firmar).

Reversa: el código primero, después `rollback-0047` y `rollback-0046` (`tenancy-rollback.md`).

El ensayo de reversa completo (0047→0026) está verificado en local (2026-12-05). Informe de la fase: `docs/superpowers/spikes/FASE-5-INFORME.md`.
