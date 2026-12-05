# Rotación de claves y secretos

Todas las variables de este documento viven en el entorno **Production** de Vercel (Settings → Environment Variables) y se copian al gestor de secretos del equipo, **fuera de Vercel**. Nunca van a un chat, ticket, log ni al repo. Después de cambiar una variable hay que **redesplegar** (una variable nueva no la ve un despliegue ya hecho). Ver `.env.example` para la lista y `despliegue-fase-1.md` para su descripción.

- **Quién lo corre:** el responsable técnico con acceso a Vercel (y a Supabase donde se indica).
- **Cuándo:** rotación periódica (propuesta: una vez al año o ante un cambio de personal con acceso), sospecha de filtración (rotar de inmediato y seguir `incidente-aislamiento.md` si hubo exposición) o vencimiento.
- **A quién avisar:** al responsable del producto; si hay ventana con cortes (ver cada clave), a las ONG con antelación.

Comandos de Vercel que se pueden usar en lugar del panel (existen en el CLI): `vercel env ls production`, `vercel env add <NOMBRE> production`, `vercel env rm <NOMBRE> production`, `vercel --prod` (o `vercel redeploy <url>`).

## 1. `INTEGRATIONS_KEK_<n>` (cifrado de credenciales de Meta)

Es la única con script propio. El procedimiento completo, con simulacro, está en **`integraciones-meta.md`, sección "Rotación de la KEK"**. Resumen:

1. `openssl rand -base64 32` → archivar como `INTEGRATIONS_KEK_<n+1>`.
2. Sumar `INTEGRATIONS_KEK_<n+1>` y poner `INTEGRATIONS_KEK_CURRENT=<n+1>`; **no borrar** la anterior; redesplegar.
3. Respaldo (`backup-restore.md`) y simulacro: `pnpm exec tsx --conditions=react-server scripts/rotate-integrations-kek.ts`.
4. Aplicar: `... rotate-integrations-kek.ts --yes-hosted --i-have-a-backup --target-host <host de Supabase>`. Repetir el simulacro: 0 filas pendientes.
5. Verificar en Ajustes → Integraciones (Presidente de cada ONG) que sigue "Conectada" y recién entonces retirar la clave vieja de Vercel; archivarla cifrada por si se restaura un respaldo anterior.

- **Ventana:** sin corte. Las instancias cachean las credenciales descifradas 15 s.
- **Perder una KEK es perder las credenciales cifradas con ella:** la ONG tendría que volver a cargarlas.
- **Verificación:** el script informa filas pendientes (0) y con error (0); no hay `integrations_kek_missing_<n>` en los logs.

## 2. `TENANT_HEADER_SECRET` (firma de los encabezados del ruteo)

Lo usa el proxy para firmar con HMAC-SHA256 los encabezados `x-tenant-*` que pasa al resto del request (`src/lib/tenant/signed-header.ts`). Mínimo 32 bytes; sin él (o más corto) **todo responde 503** y `getTenant()` deniega: falla cerrado.

1. Generar: `openssl rand -base64 48` y archivar.
2. Cambiar el valor en Vercel y redesplegar. No hay clave doble: el valor viejo deja de servir en cuanto el despliegue nuevo recibe tráfico.
3. **Ventana:** los pedidos en vuelo durante el cambio de despliegue pueden fallar una vez (la firma la crea y la verifica el mismo despliegue, así que no hay cruce entre versiones). Hacerlo en horario de poco tráfico. No afecta datos ni sesiones.
4. **Verificación:** `https://<slug>.<MIONG_ROOT_DOMAIN>` responde la portada de una ONG, el panel de plataforma carga y `scripts/verify-cache-headers.sh` (si se usa en el entorno) sigue pasando. Un 503 generalizado indica que el secreto quedó vacío o corto.

## 3. Claves de Supabase (`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`)

- `SUPABASE_SERVICE_ROLE_KEY`: la lee solo `src/lib/platform/db.ts` (lista blanca de `service_role`). Es la clave más poderosa del sistema: si se filtra, se rota ya.
- `SUPABASE_JWT_SECRET`: solo la exige el plan A (`TENANT_DB_MODE=jwt`, `src/lib/tenant/db.ts` y `storage.ts`), con la que el servidor firma el JWT de 30 s del rol `tenant_service`. Con `TENANT_DB_MODE=filter` no se usa.

Cómo y cuándo se rota depende del tipo de claves del proyecto en el panel de Supabase (Project Settings → API / JWT Keys): **confirmar el mecanismo vigente en la documentación de Supabase antes de empezar**, porque cambia entre claves heredadas (JWT secret compartido, que al rotarlo invalida también la `anon` y la `service_role` firmadas con él) y claves nuevas (publishable/secret, que se rotan por separado). Pasos comunes:

1. Respaldo (`backup-restore.md`) y horario de poco tráfico.
2. Generar la clave nueva en Supabase **sin** borrar la vieja si el panel lo permite.
3. Cargar en Vercel todos los valores que cambian (`SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, y `SUPABASE_JWT_SECRET` si `TENANT_DB_MODE=jwt`) y redesplegar. `NEXT_PUBLIC_*` se incrusta en el build: hace falta un build nuevo.
4. Actualizar también los scripts que se corren a mano desde otra máquina (`SUPABASE_SERVICE_ROLE_KEY` en el entorno del script).
5. Revocar la clave vieja en Supabase.

- **Ventana:** con claves heredadas, el cambio del JWT secret corta a todos los clientes hasta que el despliegue nuevo esté arriba; avisar.
- **Verificación:** login de una ONG, portada pública, el panel de plataforma y una ejecución de `/api/cron/purga` con `CRON_SECRET` (responde sin error). Con `TENANT_DB_MODE=jwt`, la verificación de `despliegue-fase-1.md` ("Plan A o plan B"): tabla de ONG 200 solo con filas propias, tabla de plataforma denegada.

## 4. `CRON_SECRET`

Autoriza los crons (`/api/cron/limpiar-borradores`, `inactividad`, `instagram-sync`, `purga`; `src/lib/cron-auth.ts`, comparación en tiempo constante). Vercel lo manda como `Authorization: Bearer <CRON_SECRET>`; sin él el endpoint responde 401 y no hace nada.

1. `openssl rand -hex 24` → cambiar en Vercel → redesplegar.
2. **Ventana:** hasta el redespliegue, un cron puede dar 401 una vez; se reintenta solo en la corrida siguiente (la purga es diaria y reintenta).
3. **Verificación:** `curl -H "Authorization: Bearer $CRON_SECRET" https://<PLATFORM_HOST>/api/cron/purga` responde sin 401 (es la invocación manual documentada en `plataforma.md`; no lo corras si no hay nada que purgar y no querés un efecto: solo actúa sobre ONG ya vencidas) y los logs del cron siguiente no muestran 401.

## 5. `VERCEL_API_TOKEN` (+ `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`)

Da de alta y quita dominios propios (`dominios.md`), también al purgar una ONG: sin él, la purga de una ONG con dominios falla cerrado y reintenta.

1. En Vercel → Account Settings → Tokens, crear el token nuevo (alcance al equipo del proyecto; se muestra una sola vez).
2. Cambiar `VERCEL_API_TOKEN` en Production y redesplegar.
3. Revocar el token viejo en Vercel.
4. **Ventana:** sin corte salvo que se revoque antes de redesplegar (Ajustes → Dominios lanza error hasta que el nuevo esté cargado).
5. **Verificación:** abrir Ajustes → Dominios de una ONG (carga sin error) y que no haya alertas `purge.failed` en la corrida del cron siguiente.

## 6. Token de Resend (`RESEND_API_KEY`, y `MAIL_FROM`)

Envía invitaciones, restablecimiento de contraseña y avisos de suspensión.

1. En Resend, crear la API key nueva (permiso de envío, el dominio verificado) y cambiar `RESEND_API_KEY` en Production; redesplegar.
2. Revocar la clave vieja en Resend.
3. **Ventana:** sin corte; los mails entre la revocación y el despliegue fallan y el flujo muestra el enlace en pantalla (alta de ONG, Roles).
4. **Verificación:** "Olvidé mi contraseña" con un usuario de prueba y comprobar que llega el mail; `MAIL_FROM` sigue siendo una dirección del dominio verificado.

## Otras claves de la lista del entorno

`RATE_LIMIT_PEPPER` (hash de IP e identidad en `public_submissions`): rotarla vuelve incomparables los hashes anteriores (se pierde el rate limit histórico, no hay corte). `AI_GATEWAY_API_KEY`: cambiar en Vercel y redesplegar; sin ella el bot corre en modo simulado. Las credenciales de Meta de cada ONG no son variables: viven cifradas en `tenant_integrations` (ver sección 1 y `integraciones-meta.md`).

## Registro

Anotar cada rotación (fecha, clave, quién, motivo) fuera del repo. La rotación periódica también es evidencia para el asesor legal (medidas de seguridad, `docs/legal/DPA-encargado-BORRADOR.md`).
