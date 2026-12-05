# Operación de la plataforma MiONG (Fase 6)

Guía para el superadmin. Panel: `https://<PLATFORM_HOST>/plataforma` (host privado; exige contraseña y TOTP en aal2). Nada de esto se hace desde dentro de una ONG: no hay sesión de superadmin en una ONG, y un host o una sesión de ONG en la plataforma se deniegan.

## Roles

| Rol | Puede |
|---|---|
| `owner` | Todo: alta, estado, planes, límites, exportar, resincronizar bloqueos, resolver alertas, pedir y revocar soporte |
| `support` | Leer ONG, soporte, auditoría y alertas; pedir y usar accesos de soporte |
| `readonly` | Leer ONG, auditoría y alertas |

Un rol sin la capacidad recibe 404 (sin huella). Altas de superadmin: `pnpm exec tsx scripts/create-platform-admin.ts <email> <owner|support|readonly> [--yes-hosted]` y, en la misma sesión, abrir el enlace, elegir contraseña y registrar el TOTP.

## Variables de entorno necesarias

| Variable | Para qué |
|---|---|
| `PLATFORM_HOST`, `MIONG_ROOT_DOMAIN`, `TENANT_HEADER_SECRET` | Ruteo del panel y de las ONG (sin la tercera todo da 503) |
| `SUPABASE_SERVICE_ROLE_KEY` | Servicios de plataforma, Auth y Storage |
| `CRON_SECRET` | Autoriza `/api/cron/purga` y los demás crons |
| `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID` (y `VERCEL_TEAM_ID` si aplica) | Quitar dominios propios al purgar. Sin ellas, la purga de una ONG con dominios falla cerrada y reintenta |
| `RESEND_API_KEY`, `MAIL_FROM` | Invitación del Presidente y avisos de suspensión. Sin ellas el alta muestra el enlace una sola vez |
| `INTEGRATIONS_KEK_*` | Ver `integraciones-meta.md` |

## Alta de una ONG

1. Panel → **ONG → Nueva**: slug, nombre, email del primer Presidente y plan.
2. El alta es idempotente y reanudable: crea la ONG en `provisioning`, la fila de `tenant_branding` y los textos y la portada neutros (sin datos de The Green God), el usuario de Auth del Presidente con su invitación, y pasa a `active`.
3. Si hay correo configurado, el Presidente recibe la invitación; si no, el panel muestra el enlace **una sola vez**: copiarlo y mandarlo por un canal seguro.
4. Si el alta se corta (error, proceso caído), **repetir el alta con el mismo slug y email**: reanuda por donde quedó. No crear la ONG a mano en la base. Un usuario de Auth creado y nunca reclamado queda hasta el reintento.
5. Verificar: `https://<slug>.<MIONG_ROOT_DOMAIN>` responde y el Presidente entra a `/admin`.

## Suspender, reactivar y cancelar

Desde **ONG → detalle → Controles**; siempre con motivo (mínimo 20 caracteres, sin datos personales: se rechaza un motivo con email, teléfono, token o DNI, aunque no es una garantía; las fechas y los importes sí se aceptan).

- **Suspender:** corta todo al instante en la base (`tenant_is_active`); el sitio responde 503 con la marca de la ONG; las sesiones se bloquean (ban de Auth); se avisa a la ONG por mail sin el motivo. El 503 de la interfaz puede tardar hasta 30 s en otras instancias de Vercel (ver «Cachés entre instancias»).
- **Reactivar:** quita el bloqueo salvo a quienes tienen `disabled_at`. Una ONG cancelada **vencida** o ya purgada no se puede reactivar (`invalid_transition`).
- **Cancelar:** igual que suspender, y fija `purge_after` (retención de 90 días por defecto). Durante la retención la ONG puede reactivarse. **Exportar antes** (abajo).
- Si aparece la alerta crítica `auth.ban_sync` (algunos usuarios no se pudieron bloquear o desbloquear): **ONG → detalle → Resincronizar bloqueos** (idempotente), hasta que la alerta se resuelva.

## Exportar los datos de una ONG

**ONG → detalle → Exportar** (solo `owner`). Genera uno o más ZIP de hasta 100 MB (un CSV por tabla de la ONG, nunca partido, y los archivos de sus cinco buckets repartidos) en `platform-exports/<id>/<fecha>-parte-NN.zip` y devuelve una URL firmada de 24 h por parte; queda auditado (una entrada por parte). Si falla a mitad de camino, se borran las partes ya subidas y se audita `tenant.export.failed`. Las columnas con `hash`, `secret`, `password`, `token`, `webhook_key`, `encrypted` o `api_key` en el nombre no se exportan. Límites: 1 GB de archivos en total (`export_too_large`: pedir una exportación a medida; la función corta a los 300 s), ningún archivo de más de ~99 MB (no se puede partir) y el CSV de una tabla se arma entero en memoria y no se exporta una ONG ya purgada o con la purga habilitada. Entregar el archivo a la ONG por un canal seguro **antes** de que venza la retención.

## Línea de tiempo de la purga

1. Día 0: cancelación, `purge_after = ahora + 90 días`.
2. Hasta `purge_after`: reactivable, exportable.
3. Cada día a las 05:00 UTC corre `/api/cron/purga` sobre las ONG `cancelled` con `purge_after` vencido y sin `purged_at`. Por ONG: quita los dominios propios en Vercel, borra integraciones, vacía los prefijos de Storage (6 buckets) y ejecuta `purge_tenant_rows` (filas de las 41 tablas, usuarios de Auth, `purged_at`) en una sola transacción.
4. Después: la ONG queda cancelada con `purged_at` fijado, el slug reservado, y la auditoría y la constancia (conteos) sobreviven. Repetir la purga devuelve `not_purgeable`.
5. Qué **no** se borra: `platform_audit_log`, `platform_alerts` y `auth.audit_log_entries` (GoTrue conserva los emails de ese registro).
6. Una purga **se aborta entera** si algún usuario de la ONG es administrador de plataforma (`purge_admin_user`): sacarlo de la ONG antes.

### Si la purga falla

1. Llega la alerta crítica `purge.failed` (una por ONG y por día), o `purge.audit_failed` si la purga se hizo y falló solo la constancia en la auditoría.
2. El estado seguro: una purga que falla no borra nada de las filas ni fija `purged_at` (`purge_incomplete` revierte); el cron **reintenta** al día siguiente. Storage puede haberse vaciado parcialmente (no es reversible, y no hace falta: la ONG ya está cancelada).
3. Causas habituales: `VERCEL_API_TOKEN` o `VERCEL_PROJECT_ID` faltantes o vencidos con dominios propios; `purge_admin_user`; un objeto de Storage con nombre fuera de lo permitido (la purga falla en vez de adivinar); una escritura tardía en la ONG (`purge_incomplete`); en el hospedado, que `postgres` no pueda borrar `auth.users` desde la función (**confirmar con una ONG de prueba antes de depender del cron**).
4. Ver los logs de `/api/cron/purga` en Vercel (solo conteos y el código del error, nunca datos). Corregir la causa y esperar al cron, o invocarlo a mano: `curl -H "Authorization: Bearer $CRON_SECRET" https://<PLATFORM_HOST>/api/cron/purga`.
5. `purge.audit_failed`: la purga **no se deshace**; dejar constancia a mano (nota en la alerta) y resolverla.

## Soporte de solo lectura

- Lo habilita la ONG: **Ajustes → Soporte** (solo Presidente). Sin habilitación no se puede pedir acceso. Deshabilitar revoca los accesos vigentes y la ONG ve cada acceso, con su motivo y vencimiento.
- El superadmin (`owner` o `support`) pide el acceso en **ONG → detalle → Soporte**: motivo de al menos 10 caracteres y hasta 60 minutos. Vencido o revocado, deja de servir.
- Es un **diagnóstico**, no una sesión dentro de la ONG: estado, integraciones conectadas o no, consumo y conteos. **No muestra registros de negocio** (socios, pacientes, finanzas). Cada render audita una lectura (refrescar es otra).

## Planes, límites y consumo

**Planes** (`owner`): crear y editar planes y asignarlos a una ONG; **ONG → detalle → Límites** permite un override por ONG. La barra de consumo del detalle lee `tenant_usage_daily` (mensajes y NLU). Los topes de mensajes y NLU ya se aplican (aviso al 80 %, bloqueo duro con `hard_block`); los de staff, socios y almacenamiento **no** se aplican todavía (F7).

## Alertas

**Alertas** (cualquier rol lee; `owner` resuelve). Persistentes y deduplicadas por tipo, ONG y día. Tipos: `purge.failed`, `purge.audit_failed`, `auth.ban_sync`, `usage.limit` (soft/hard) y las del tráfico: webhook con firma inválida o de otra cuenta, integración ilegible, sesión cruzada. Las alertas se levantan con una sola operación atómica en la base (RPC `raise_platform_alert`): muchos eventos simultáneos suman al mismo contador. Resolver una alerta limpia la memoria corta de esa instancia (1 min): el siguiente evento abre una alerta nueva. Otros tipos: `auth_orphans` (conteo de usuarios de Auth sin ONG ni rol de plataforma) y `branding_table_missing` (falta la migración 0045). Una alerta crítica requiere acción el mismo día.

## Usuarios de Auth huérfanos

Un alta o la creación de un usuario que se corta a la mitad puede dejar un usuario en Auth sin fila en `tenant_users` ni en `platform_admins`. El alta de ONG reutiliza el del mismo Presidente al reintentar (su id sale de la ONG y el email), así que el reintento no deja otro. El cron diario de purga (`/api/cron/purga`) cuenta los huérfanos de más de 1 h y levanta la alerta `auth_orphans`. **Nunca se borran solos.** Chequeo manual: llamar a `findAuthOrphans()` (`src/lib/platform/orphans.ts`) desde un script de plataforma y revisar cada id en el panel de Auth de Supabase antes de eliminar; si el usuario es el de un alta pendiente, repetir el alta con el mismo email en lugar de borrarlo.

## Cachés entre instancias

Sin infraestructura compartida (sin Redis). Cada instancia de Vercel tiene su caché del Host → ONG: las entradas `tenant` duran 30 s y las `inactive` (suspendida o cancelada) y `not_found` duran 5 s; la invalidación explícita (suspender, reactivar, alta, dominio) vacía las del proceso que la hizo, también las `not_found`. La RLS (`tenant_is_active`) corta los datos al instante en todas las instancias: el máximo desfase es el del 503 de la interfaz (y de la reactivación vista desde otra instancia, hasta 5 s).

## Crons

`limpiar-borradores` (diario, 06:00) avanza 10 posiciones por día el punto de partida de la lista de ONG (`src/lib/cron/rotation.ts`): si entran al menos 10 ONG por corrida, todas se procesan dentro de ceil(N/10) días (60 ONG: hasta 6 días); la respuesta informa cuántas se saltearon. `inactividad` rota por su última corrida y no reintenta cada minuto un envío bloqueado por tope (`limit_reached`) o integración faltante.

## Auditoría

**Auditoría** (cualquier rol lee): solo agregar, con actor, rol, acción, ONG y metadatos sin IP. Nadie puede editarla ni borrarla, ni siquiera el `service_role`.

## Aplicar la migración 0048 y volver atrás

- Orden: 0046, 0047, 0048 con respaldo previo (`backup-restore.md`), luego `scripts/verify-tenant-migration.sql` (`RESULTADO: PASS`) y el código nuevo en la misma ventana. Estado y pasos en `estado-hospedado.md` y `despliegue-fase-1.md`.
- Reversa: primero el código, después `rollback-0048` (`tenancy-rollback.md`). **Borra `platform_audit_log` y las alertas**: exportarlos antes si importan. El ensayo local completo es `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`.

## Qué no cubre esta guía todavía

Cobro (P1), cupos de staff, socios y almacenamiento, lectura de registros de negocio por soporte y exportación de ONG de más de 1 GB: a medida.

## Runbooks de la Fase 7

- Incidente de aislamiento: `incidente-aislamiento.md`.
- Restaurar una sola ONG: `restore-por-ong.md`.
- Rotación de claves y secretos: `rotacion-claves.md`.
- Prueba de penetración (checklist para el pentester): `pentest-checklist.md`.
- Prueba de carga con N ONG: `prueba-de-carga.md`.
- Borradores legales (para el asesor, no vigentes): `docs/legal/DPA-encargado-BORRADOR.md` y `docs/legal/registro-bases-BORRADOR.md`.
