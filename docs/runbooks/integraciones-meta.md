# Integraciones de Meta por ONG (Fase 5)

Cada ONG guarda sus propias credenciales de Meta (WhatsApp e Instagram) en `tenant_integrations`, cifradas con AES-256-GCM. Las claves de cifrado (KEK) viven en variables de entorno de Vercel; los secretos nunca se loguean ni llegan al navegador (la pantalla solo muestra los últimos 4).

Pantalla: **Ajustes → Integraciones** (solo Presidente). Webhook por ONG: `https://<host de la ONG>/api/webhooks/meta/<webhookKey>`. La ruta vieja `/api/webhooks/meta` sigue viva como cuña solo para TGG (lee su fila de la base), hasta el paso 9 del cutover.

## Variables de entorno

| Variable | Qué es |
|---|---|
| `INTEGRATIONS_KEK_<n>` | Clave de 32 bytes en base64 (`openssl rand -base64 32`), una por versión (`INTEGRATIONS_KEK_1`, `_2`...). |
| `INTEGRATIONS_KEK_CURRENT` | Número de versión con la que se cifra. Si falta, se usa la mayor definida. |

Desaparecen del código (y de Vercel, al final del cutover): `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `WHATSAPP_CHAT_NUMBER`, `IG_POLLING`.

**Perder una KEK es perder las credenciales cifradas con ella.** Guardá cada versión en el gestor de secretos del equipo, fuera de Vercel.

## Aplicar 0046 y 0047 (con respaldo)

1. Respaldo del hospedado antes de tocar nada: `docs/runbooks/backup-restore.md` (`scripts/backup-local.sh`). Guardalo cifrado y fuera de la máquina.
2. **Verificar `pgcrypto` en el proyecto hospedado.** La 0046 usa `extensions.gen_random_bytes(24)` para la clave del webhook. En el SQL editor de Supabase:
   ```sql
   select n.nspname as esquema, e.extname
   from pg_extension e join pg_namespace n on n.oid = e.extnamespace
   where e.extname = 'pgcrypto';
   ```
   Tiene que devolver `esquema = extensions`. Si devuelve `public` (u otro esquema) o ninguna fila, **no hagas el `db push`**: `extensions.gen_random_bytes` no existe y la migración falla. Corregilo antes (`create extension if not exists pgcrypto with schema extensions;`; si estaba en otro esquema, mover la extensión con respaldo y revisando dependencias) y volvé a verificar.
3. `supabase db push` (aplica 0046 y 0047). Revisar con `supabase migration list` que el remoto llegue a 0047.
4. Correr `scripts/verify-tenant-migration.sql` → `RESULTADO: PASS (0 FAIL)`.

Son solo tablas y funciones nuevas: el código anterior sigue andando con ellas aplicadas. Reversa: `rollback-0047` y `rollback-0046` (`tenancy-rollback.md`), primero el código.

## Gate previo al piloto: propiedad de los ids de Meta

Ajustes → Integraciones verifica contra Graph, con el token de la propia ONG, que los ids públicos (`phone_number_id`, `page_id`, `ig_user_id`, `waba_id`) sean de su cuenta antes de guardarlos (y sin token no deja guardar ids). Eso cierra el hueco de que una ONG reclame ids de otra antes que su dueña, **pero solo si la integración de TGG ya está cargada**: mientras no lo esté, un id de TGG todavía no está en la base y otra ONG con un token propio no lo podría verificar, pero conviene no depender de eso. Antes del piloto:

1. Correr `migrate-tgg-integration` (ver el cutover de abajo) **antes** de que otra ONG abra Ajustes → Integraciones.
2. Comprobar en el hospedado que no hay otras ONG todavía (solo la heredada y la de plataforma); el resultado tiene que ser `0`:
   ```sql
   select count(*) from tenants
   where id not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000ff');
   ```
   Si da más de 0, hay ONG nuevas: confirmar que TGG ya tiene su fila en `tenant_integrations` y que sus ids se cargaron antes de abrirles Ajustes.

3. **Re-verificar los ids guardados antes de este cambio:** nunca se verificaron contra Graph. Para cada fila de `tenant_integrations` que no sea la de TGG, que la Presidencia de esa ONG vuelva a cargar sus ids en Ajustes (la verificación solo corre cuando un id cambia, así que hay que borrar el id y cargarlo de nuevo con el token vigente), o bien confirmar a mano que cada `phone_number_id`, `page_id`, `ig_user_id` y `waba_id` es de esa ONG. Mientras no se haga, un id sin verificar sigue guardado.

La verificación es por tipo (un GET al propio id no prueba nada: las Páginas públicas responden a cualquier token): `page_id` debe figurar en `/me/accounts` (o ser `/me` con token de página); `ig_user_id`, ser el `instagram_business_account` de la Página; `waba_id`, responder `/{waba}/phone_numbers` con el token; `phone_number_id`, estar en los números de la WABA. Para Instagram hace falta la Página y para el número la WABA (nuevas en el mismo guardado, o ya guardadas).

Mensajes que puede ver la Presidencia al guardar: "no pertenece a la cuenta de Meta de tu token" (id ajeno), "Meta rechazó el token" (vencido, códigos 190/10) y "No pudimos comunicarnos con Meta" (red/5xx; un reintento y 5 s de espera por id). El guardado de credenciales es sin carrera: lee `updated_at` y escribe condicionado; tras 3 intentos perdidos falla con `integrations_conflict` (se muestra "No pudimos guardar").

## Orden del cutover de TGG

Objetivo: pasar TGG de las variables de entorno a su fila de `tenant_integrations` sin cortar el bot. **La cuña vieja (`/api/webhooks/meta`) del código nuevo lee las credenciales de la base, no de las variables**: si se despliega antes de que exista la fila de TGG, el webhook responde 404 y el bot deja de recibir. Por eso la fila se carga **antes** de desplegar (el código anterior ignora la tabla y sigue con las variables).

1. **Cargar las claves** `INTEGRATIONS_KEK_1` e `INTEGRATIONS_KEK_CURRENT=1` en Vercel (Production) y guardarlas aparte.
2. **Respaldo y migraciones 0046-0047** (sección anterior). No requieren el código nuevo.
3. **Simulacro del script**, desde tu máquina, con las credenciales de Meta de TGG, las `INTEGRATIONS_KEK_*` y las de Supabase hospedado en el entorno del script (nunca las pegues en una terminal compartida ni en el historial):
   ```bash
   pnpm exec tsx --conditions=react-server scripts/migrate-tgg-integration.ts
   ```
   Sin banderas es un simulacro: imprime qué guardaría (secretos con los últimos 4) y la URL del webhook. `SITE_URL` (ONG heredada), `MIONG_ROOT_DOMAIN` y `PLATFORM_HOST` tienen que estar también en el entorno del script para que la URL salga con el host real.
4. **Aplicar:** `... migrate-tgg-integration.ts --yes-hosted --i-have-a-backup`. Si la fila de TGG ya existe con credenciales, el script avisa ("YA EXISTE") y se niega a pisarlas sin `--force`; los ids públicos se combinan con los que ya tiene. Guarda la integración de TGG y **imprime la URL nueva** del webhook (anotala). El bot de hoy sigue andando: el código anterior usa las variables.
5. **Desplegar el código de la Fase 5.** Con la fila ya cargada, la cuña vieja resuelve a TGG desde la base. En Ajustes → Integraciones (Presidente de TGG) tiene que verse **Conectada**, con los últimos 4 de cada credencial.
6. **Comprobar el webhook por la cuña vieja:** mandar un WhatsApp de prueba al número de TGG; el bot tiene que responder.
7. **Registrar la URL nueva en Meta** (Webhooks de la app) con el mismo token de verificación, **con la cuña vieja aún viva**: si algo falla, Meta puede volver a la URL vieja. Suscribir de nuevo los campos (`messages`, y los de Instagram si corresponde). Mandar otro mensaje de prueba y confirmar que entra por la URL nueva (en Ajustes → Integraciones cambia "Último mensaje recibido").
8. **Observar el tráfico** (al menos un día hábil): mensajes entrantes y salientes, el consumo del mes en Ajustes → Integraciones y ningún estado "Con error".
9. **Retirar la cuña y las variables:** publicar el código sin la ruta vieja y borrar de Vercel `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `WHATSAPP_CHAT_NUMBER` e `IG_POLLING`. Desde ahí la URL vieja responde 404.

**Reversa durante el cutover:** hasta el paso 9, volver a registrar en Meta la URL vieja y listo. Si hubo que volver al código anterior, las variables de Meta siguen vigentes hasta el paso 9. Después del paso 9 hay que volver a cargarlas antes de desplegar el código anterior.

Para otra ONG no hay script: entra el Presidente a Ajustes → Integraciones, carga las credenciales y copia la URL del webhook y el token de verificación a su app de Meta. El número de chat público (`wa.me`) se carga en el mismo formulario.

## Rotación de la KEK

Cuándo: sospecha de filtración de una clave, o rotación periódica.

1. Generar la clave nueva: `openssl rand -base64 32`. Guardarla en el gestor de secretos.
2. En Vercel, **sumar** `INTEGRATIONS_KEK_2` y poner `INTEGRATIONS_KEK_CURRENT=2`. **No borrar** `INTEGRATIONS_KEK_1`: las filas viejas siguen descifrando con ella. Desplegar. Los guardados nuevos ya salen con la versión 2.
3. Respaldo. Simulacro con las dos claves en el entorno del script:
   ```bash
   pnpm exec tsx --conditions=react-server scripts/rotate-integrations-kek.ts
   ```
   Informa cuántas filas están en una versión menor y descifra y re-cifra en memoria para detectar filas ilegibles. No escribe.
4. Aplicar: `... rotate-integrations-kek.ts --yes-hosted --i-have-a-backup`. Cada fila se escribe solo si sigue en su versión vieja (no pisa un guardado en paralelo). Repetir el simulacro: tiene que decir 0 filas pendientes.
5. Recién ahí, y habiendo verificado en Ajustes → Integraciones que todo sigue "Conectada", retirar `INTEGRATIONS_KEK_1` de Vercel (y archivarla cifrada por si hay que restaurar un respaldo anterior a la rotación).

Si el script informa filas con error, **no retires la clave vieja**: ver la sección siguiente.

## Qué hacer con una integración en `error`

Una integración queda en **Con error** cuando no se pueden descifrar sus credenciales (clave de cifrado ausente o cambiada, bytes dañados), o cuando se registran fallas al enviar. En la pantalla no se muestran pistas de los secretos.

1. **Mirar los logs de Vercel** (los errores traen solo el nombre: `integrations_decrypt_failed`, `integrations_kek_missing_<n>`; nunca secretos).
2. **`integrations_kek_missing_<n>`:** falta la variable `INTEGRATIONS_KEK_<n>` en el entorno (borrada antes de rotar, o distinta en Preview). Restaurarla desde el gestor de secretos y desplegar: la integración se recupera sola, sin tocar datos.
3. **`integrations_decrypt_failed` con las claves correctas:** la fila está dañada (por ejemplo, se copió el cifrado de otra ONG: el cifrado está atado a la ONG y al proveedor). Restaurar la fila desde el respaldo, o pedirle al Presidente de la ONG que **cargue de nuevo las tres credenciales** en Ajustes → Integraciones: guardar las tres juntas reemplaza las ilegibles. Con solo una o dos, la pantalla avisa que faltan.
4. **Token vencido o revocado en Meta** (el bot deja de enviar, `lastErrorAt` se actualiza): generar un token de acceso nuevo en Meta y cargarlo en Ajustes → Integraciones; los campos vacíos mantienen el resto.
5. **Sospecha de filtración de la URL del webhook:** "Generar URL nueva" en la pantalla y pegar la nueva en Meta; la anterior deja de valer al instante.
6. Si hay que cortar el servicio de una ONG ya mismo: **Desconectar** borra las credenciales cifradas y el bot deja de responder. Es reversible volviendo a cargarlas.

No se edita `tenant_integrations` a mano: los secretos van cifrados y atados a la ONG; usar la pantalla o los scripts.

## Caché de credenciales entre instancias

Las credenciales descifradas se cachean 15 s por proceso y el caché se invalida solo en la instancia que guarda, desconecta o rota. Las demás instancias del servidor siguen usando el valor viejo hasta 15 s después (también el shim legado, que lee por el mismo servicio, tras una desconexión). Es esperado: tras desconectar o rotar, esperá unos 15 s antes de dar el cambio por efectivo.
