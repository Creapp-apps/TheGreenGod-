# Fase 2 — Informe de salida (2026-12-04)

Rama `feat/miong-fase-0` (la misma de las Fases 0 y 1: un solo PR final). Commits de la fase: de `d760d3d` (spike F2-S1; antes está `e703133`, el commit del plan) a `bcd00b0` (tests de la Task 12), el commit de este informe y la ola final de correcciones de la revisión de rama. Todo corrió contra Supabase local. **No se tocó el proyecto hospedado ni se hizo push.**

## En una línea

Cada persona entra **por su ONG**: Auth guarda un alias por (persona, ONG) y el email real vive en `tenant_users`. Los usuarios de The Green God entran **con el mismo email y la misma contraseña**. Además: invitación y recuperación con enlaces propios de un solo uso, límite de intentos, `ajustes/roles` por ONG y superadmin con MFA obligatorio. **Todavía no puede existir una segunda ONG** (bloqueo 6): eso llega con la Fase 3.

Migraciones nuevas:

| Migración | Qué hace |
|---|---|
| 0035 | `tenant_users` (email real ↔ usuario de Auth con alias; RLS: solo el Presidente de la ONG la lee), tablas de plataforma `platform_admins`, `password_resets` (solo el hash del token) y `login_throttle`, tenant técnico `_platform` (`…00ff`), funciones de plataforma `tenant_user_for_login`, `login_throttle_locked_until` y `login_throttle_hit` (solo `service_role`). **Pasa a todos los usuarios existentes a alias por SQL, conservando el hash de la contraseña** (alias con uuid aleatorio; `auth.identities.provider_id` no se toca; un perfil desactivado nace con `tenant_users.disabled_at`) |
| 0036 | Se retira "profiles: staff lee directorio": el directorio de perfiles lo lee solo el front office (Presidente y Administración). `authenticated` pierde EXECUTE sobre `sole_active_tenant()` |
| 0037 | El tenant `_platform` no recibe perfiles: el superadmin no es un actor de ONG (su permiso sale de `platform_admins`) |

Módulos nuevos:

| Módulo | Qué hace |
|---|---|
| `src/lib/identity/alias.ts`, `email.ts`, `tokens.ts` | Alias `u_<uuid>@t-<12hex>.id.miong.invalid` (el uuid es aleatorio, no el id del usuario), normalización de email, tokens de 32 bytes (se guarda solo el SHA-256) |
| `src/lib/identity/login.ts` | `authenticate()`: traduce email real → alias en la ONG del pedido, límite de intentos, tiempo mínimo en los fallos, cierra la sesión de otra ONG |
| `src/lib/identity/throttle.ts`, `timing.ts` | Límite de intentos sobre las funciones SQL; relleno de tiempo ≥ 300 ms + jitter |
| `src/lib/identity/reset.ts` | Invitación (24 h) y recuperación (1 h): crear, anular y consumir enlaces de un solo uso |
| `src/lib/identity/users.ts` | Alta, cambio de email de ingreso, baja y directorio de usuarios **de una ONG** |
| `src/lib/mail/` | `Mailer` (Resend o consola en desarrollo), plantillas, nunca manda a un alias |
| `src/lib/tenant/resolve.ts` | `resolveRequestTenant()`: la ONG del pedido (hoy, la única activa; la Fase 3 la saca del Host) |
| `src/lib/platform/` + `scripts/create-platform-admin.ts` | Superadmin: alta por script, login en `/plataforma/login`, TOTP obligatorio (aal2) |
| `src/app/invitacion/[token]`, `src/app/recuperar`, `src/app/plataforma` | Pantallas de invitación, "Olvidé mi contraseña" y panel de plataforma (vacío) |

## Criterios de salida (spec §13, Fase 2)

| Criterio | Estado | Evidencia |
|---|---|---|
| `tenant_users` + alias sintético | ✔ | 0035; `identity.db.test.ts` (b)–(e): unicidad del email por ONG, alias único global, RLS forzada, solo el Presidente lee |
| Login por ONG (claim en `app_metadata`, sin hook) | ✔ | `login.test.ts`, `src/app/login/actions.test.ts`; `identity.db.test.ts` `tenant_user_for_login` |
| Invitación y recuperación propias (con proveedor de correo) | ✔ (envío real pendiente de P2) | `reset.test.ts`, `users.test.ts`, `identity.db.test.ts` "password_resets: consumo atómico" (dos consumos simultáneos: gana uno). Sin `RESEND_API_KEY` no sale el mail (bloqueo 3) |
| Límite de intentos | ✔ | `throttle.test.ts`; `identity.db.test.ts` `login_throttle_hit`: 5 fallos → 15 min, escalado a 30/60 min y 24 h, 20 fallos por IP → bloqueo de la IP |
| Migración de los usuarios de TGG (alias + `tenant_users`) | ✔ | 0035; `identity.db.test.ts` (a): "tras db:reset, todo usuario con perfil tiene fila en tenant_users y su email es el alias" y "usuario previo (GoTrue): queda con alias, **conserva la contraseña** y entra solo con el alias". Ensayo de reversa: mismo hash antes, durante y después |
| `ajustes/roles` actualizado | ✔ | `actions.test.ts`, **`idor.test.ts` (21)** y **`roles-idor.db.test.ts` (18)**, nuevos |
| Superadmin base con MFA | ✔ (sin prueba en navegador) | `src/lib/platform/*.test.ts`; `identity.db.test.ts` "superadmin en _platform": sin aal2 no entra; con aal1 no puede re-enrolar ni borrar factores |
| **Tests de §12.5 (auth)** | ✔ | Ver "IDOR de `ajustes/roles`" abajo |
| **Anti-enumeración** | ✔ | Ver "Anti-enumeración" abajo |
| **"Último presidente" por ONG** | ✔ | Base: `identity.db.test.ts` "último presidente por ONG" (desactivar, degradar, borrar el perfil o el usuario de Auth del único presidente de A falla con `ultimo_presidente` aunque B tenga dos). App: `roles-idor.db.test.ts` (las tres actions devuelven `ultimo_presidente` y el perfil queda igual) |
| **Usuarios de TGG entran igual que antes (mismo email y contraseña)** | ✔ | El login de la app traduce el email real al alias (`login.test.ts`) y la contraseña no cambia. Ensayo con un usuario creado por GoTrue: mismo hash antes y después de 0035, y entra con su alias (200) |
| Migración reversible | ✔ | `docs/runbooks/tenancy-rollback.md`: bloques 0037/0036/0035 ensayados (abajo) |
| Diferidos de la Fase 1 | ✔ | `refreshSession` sin tenant en el proxy (T9), "staff lee directorio" retirado (0036), signup público desactivado + TOTP (T10), `listUsers` paginado → `getUserById` por usuario de la ONG (T7), email único global → único por ONG (0035) |

### Cifras de la corrida final (2026-12-04, después de `pnpm db:reset`, con la ola final de correcciones)

| Comando | Resultado |
|---|---|
| `pnpm test:db` | **19 archivos, 374 tests**, todos verdes (Fase 1: 15 archivos, 290) |
| `pnpm test` | **130 archivos, 1495 tests**, todos verdes (Fase 1: 1191) |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores (15 warnings, ninguno en archivos de la Task 12) |
| `gaps.baseline.json` | `[]` |

### IDOR de `ajustes/roles` (§12.5)

Dos capas. En las dos, **el inventario de actions sale del módulo** (`Object.entries(actions)`): si aparece una action nueva sin caso de ataque, el test falla.

- **Contra la base real** (`supabase/tests/isolation/roles-idor.db.test.ts`, GoTrue + Postgres, las 3 ONG de `seedTenants`). La sesión es la del Presidente de A (solo se simulan `requirePermission`, `next/cache` y `next/headers`). Las 5 actions que reciben un `userId` (`updateUserDetails`, `setUserPassword`, `deleteUser`, `setUserRole`, `setUserActive`) se llaman con el id de **cada** usuario de B y de C: siempre `no_encontrado`. Una huella md5 de B y C (perfiles, `tenant_users`, médicos, enlaces y `auth.users`: email, hash, ban, metadatos) queda idéntica. Cada una tiene un control positivo con un id de A. `listOrgUsers` devuelve solo usuarios de A, con email real y sin alias. `createUser` con `tenant_id`/`tenantId`/`slug`/`x-tenant-id` de B en el cuerpo crea la cuenta en A (`tenant_users`, perfil y `app_metadata`). Un Médico nuevo con el nombre de una ficha inactiva de B no la reutiliza. Headers y cookies simulados apuntan a B: ninguna action los lee.
- **Unitaria** (`src/app/admin/ajustes/roles/idor.test.ts`). Solo se simula el cliente admin, con tablas en memoria; `users.ts` y `reset.ts` son los reales. Verifica que **toda** consulta y escritura sobre `profiles`, `tenant_users`, `doctors` y `password_resets` lleva `tenant_id = A` (filtro o columna del insert), y que con un id de B no hay ninguna escritura ni llamada a Auth.
- **Prueba de que los tests muerden:** quitando el `.eq("tenant_id", …)` de `loadProfiles`, fallan 5 tests de la capa real y 18 de la unitaria. `updateUserDetails` y `deleteUser` siguen dando `no_encontrado` igual, porque `users.ts` vuelve a filtrar por ONG (defensa en profundidad).
- No se encontró ningún hueco: no hubo que cambiar código de la app.

### Tablas de identidad en la matriz

`full-matrix.db.test.ts` (h): `password_resets`, `login_throttle` y `platform_admins`, contra los 15 usuarios sembrados, `tenant_service` de A, B y C y `anon`: select, insert, update y delete → rechazo o 0 filas, y las tablas no cambian. Incluye el ataque de auto-promoverse a superadmin (`insert into platform_admins … role 'owner'`). La lista de tablas de plataforma (`PLATFORM_TABLES`) tiene que tener expectativa declarada. `tenant_users` ya estaba en la matriz desde la Task 3 (solo el Presidente la lee; nadie la escribe por la API).

### Anti-enumeración

| Flujo | Qué se verifica | Dónde |
|---|---|---|
| Login | Email inexistente y contraseña mala devuelven lo mismo ("Email o contraseña incorrectos."). El inexistente igual llama a GoTrue con un alias ficticio | `login.test.ts` "email desconocido y contraseña mala devuelven lo mismo…", `src/app/login/actions.test.ts` |
| Login | Tiempo mínimo en los fallos (300 ms + jitter de 0 a 100 ms), porque GoTrue responde un usuario inexistente en ~2 ms y uno real en ~100 ms (bcrypt) | `login.test.ts` "authenticate: tiempo mínimo en fallos" |
| Login | El bloqueo por intentos cuenta también los emails inexistentes: el mensaje de bloqueo no revela si la cuenta existe | `identity.db.test.ts` `login_throttle_hit` |
| Recuperación | Mismo mensaje exista o no el email (`RESET_SENT_MESSAGE`), sin mail ni token para el inexistente, mal formado o alias; mismo relleno de tiempo; un error interno tampoco cambia la respuesta | `reset.test.ts` "email inexistente: mismo valor…", "tiempo mínimo…", "un error interno no se propaga…" |
| Respuestas | El alias nunca llega a una respuesta: `alias-leak.test.ts` falla si `miong.invalid` aparece en `src/` fuera de `alias.ts`, los tests y `src/lib/mail/` (hoy, vacío). Las actions de roles se revisan además en las dos capas IDOR | `src/lib/identity/alias-leak.test.ts` |

### Reversa de 0035–0037 (ensayada en local)

1. **Cada bloque por separado, con un usuario real.** Base en 0034 y un usuario de TGG creado por GoTrue con su email real. `migration up` → alias (mismo hash; login con el alias 200 y con el email real 400). Bloques 0037, 0036 y 0035: el esquema queda **idéntico** a `db reset --version 0036`, `0035` y `0034`. El usuario vuelve a su email real (también en `raw_user_meta_data` y `auth.identities`) con el mismo hash: login con el email real 200. Reaplicar: vuelve al alias y entra.
2. **Ensayo completo** (`scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local`, ahora de 0037 a 0026). `verify` en `PASS (0 FAIL)` con 0035–0037 aplicadas. La reversa deja el esquema idéntico a 0025 y los datos de TGG iguales a los de antes de migrar, incluido `auth.users` (id, email, `app_metadata`). Los respaldos se restauran con conteos y md5 idénticos.
3. `scripts/verify-tenant-migration.sql` ahora conoce las tablas de plataforma de 0035 (antes daba FAIL con `platform_admins` y abortaba en la FK de `password_resets`) y acepta la unicidad global de `tenant_users.alias_email`.

## Rulings de la fase (decisiones tomadas sin consultar)

| Tarea | Decisión | Costo si está mal |
|---|---|---|
| T1 | Alias con guion: `t-<12hex>` en vez de `t_` (spec §7.1). GoTrue rechaza `_` en la etiqueta de dominio, y así recuperación y `updateUserById` siguen andando | Cambiar el formato y volver a pasar a alias (la rama no se desplegó) |
| T1/T3 | **Formato del alias:** `u_<uuid aleatorio>@t-<12 hex de la ONG>.id.miong.invalid`. El uuid es aleatorio e independiente del id de Auth (`createTenantUser`, `create-admin` y el backfill de 0035 usan uno nuevo): conocer el id de alguien no permite deducir su alias. La reversa lee el alias de `tenant_users.alias_email` | Ninguno: el alias se guarda siempre en `tenant_users` |
| T1/T3 | Swap de email a alias **por SQL** (`auth.users` + `auth.identities` en una transacción) en 0035, conservando el hash. Es mejor que Q-C (que aceptaba recrear usuarios con restablecimiento forzado) | Depende del esquema interno de `auth`; lo cubren el test (a) y el ensayo de reversa |
| T3 | `login_throttle_hit` va en 0035 (no en una migración de T5) | Reabrir 0035 (sin costo: no estaba publicada) |
| T3 | `tenant_users` sin FK a `profiles` (el perfil nace después, por trigger); `unique (tenant_id, auth_user_id)` para atar los enlaces a la ONG | — |
| T3 | Bloqueo por IP consultable **antes** del intento (`login_throttle_locked_until`) | — |
| T3 | Login de TGG roto entre 0035 y el login por alias: **0035 se despliega junto con el login nuevo** | Bloqueo 1 |
| T5 | Límite de intentos **por (ONG, email, IP)** y además por IP dentro de la ONG (20 fallos → IP bloqueada 15 min). Un NAT compartido puede bloquear a toda una oficina 15 min | Documentado; revisar en F7 |
| T6 | IP de `x-vercel-forwarded-for` > `x-real-ip` > `x-forwarded-for` (primer valor, sin zone id). Sin IP: en desarrollo `0.0.0.0`; **en producción, falla cerrado** (error de bloqueo genérico) | Un proxy mal configurado deja a todos sin entrar (visible enseguida) |
| T6 | **Relleno de tiempo** en los fallos: ≥ 300 ms + jitter, porque GoTrue no corre bcrypt para un usuario inexistente | Login fallido un poco más lento |
| T6 | `signIn` con una sesión abierta de otra ONG: `signOut` local y sigue | — |
| T7 | §7.3 **sin reconfirmación** del email nuevo cuando el cambio lo hace el Presidente (está autorizado por la ONG); sí se anulan los enlaces previos y, si había invitación pendiente, se manda una nueva. El cambio de email por la propia persona (futuro) sí deberá reconfirmar | Un Presidente que se equivoca de email manda el acceso a otra casilla |
| T8 | Un token gastado **no se libera nunca** (no se revierte `used_at` si falla Auth): el usuario pide un enlace nuevo | Un fallo de Auth gasta el enlace |
| T8 | Se re-verifica al usuario (activo, no baneado, misma ONG) después del consumo atómico y antes de cambiar la contraseña | — |
| T9 | Proxy: sin 500 si no se resuelve la ONG (307 a `/acceso-denegado`); caché de 30 s de la ONG en el proxy (una suspensión llega al proxy hasta 30 s tarde; la RLS la aplica al instante) | — |
| T9 | Re-review de la ronda 1 hecha por el controlador leyendo el diff (46 líneas) | Lo cubre la revisión final de rama |
| T9/T11 | El chequeo "ONG del JWT = ONG del pedido" del proxy se omite bajo `/plataforma`; ahí se exige el tenant `_platform` | — |
| T11 | `authenticate` acepta `tenantId?` (el superadmin pasa `_platform`). Roles de plataforma `owner`, `support`, `readonly`; `requirePlatformRole` exige aal2 y fila en `platform_admins` | — |
| T11 | Re-review de la ronda 1 omitida (review original "Aprobado"; los fixes fueron un test de regresión y minors) | Hallazgo tardío en la revisión final |
| T12 | El test IDOR contra la base real vive en `supabase/tests/isolation/roles-idor.db.test.ts` (los `*.db.test.ts` de `src/` correrían en `pnpm test` sin base); la capa unitaria, en `src/app/admin/ajustes/roles/idor.test.ts` | — |
| Revisión final | 0035 se editó en lugar (no estaba publicada): el backfill ya no toca `auth.identities.provider_id` (GoTrue lo usa como id del usuario en el cambio de email y `updateUserById`), usa un uuid aleatorio para el alias y deshabilita en `tenant_users` a quien tenía el perfil desactivado | Ninguno mientras la rama no se publique |
| Revisión final | `setUserActive` devuelve `error` si el perfil cambió pero el bloqueo del login (ban de Auth o `disabled_at`) falló; la tabla muestra "No pudimos completar la acción. Probá de nuevo." y el mismo botón reintenta | — |
| T12 | Dos comentarios que nombraban el dominio del alias (`roles.ts`, `users.ts`) se reescribieron para que el guard `alias-leak` quede en vacío | — |

## Diferidos (menores, con destino)

| Menor | Destino |
|---|---|
| `isAlias` con flag `i`; borde de 254 caracteres; vector SHA de tokens (T2) | F7 |
| `_platform` y `valid_app_tenant`: resuelto en 0037; falta rechazar `…00ff` en otros caminos de alta de ONG | F6 |
| `PLATFORM_TABLES` saltea la guardia por completo; `tenancy-core.db.test.ts` mantiene su propia lista | F7 |
| `login_throttle` sin limpieza programada (hoy: purga oportunista, por instancia); IP inválida comparte el bucket `0.0.0.0` en desarrollo | F6/F7 (cron) |
| Throttle compartido entre login y recuperación (los pedidos de reset cuentan como fallos) | F7 |
| Ráfagas en paralelo pasan el límite de intentos: varias solicitudes simultáneas se evalúan antes de que se registre el bloqueo. Lo acota el límite por IP de GoTrue (bloqueo 4) | F7 |
| Access JWT vivos ~1 h después de cambiar la contraseña (sesiones y refresh tokens sí se borran) | F7 |
| El token viaja en el path de la URL y puede quedar en logs del borde (mitigado con `no-referrer` y `no-store`); opción: canjearlo por un id en un primer POST | F7 |
| Consumo de un enlace desde el host de otra ONG: inofensivo (el token está atado a ONG y usuario por FK) | F3 (host) |
| Test db (a) de `password_resets` compara con `now()` de la base; la app usa su propia hora | F7 |
| Carrera de dos `changeLoginEmail` simultáneos: pueden quedar 2 invitaciones vivas (solo el Presidente) | F7 |
| Doble falla en `changeLoginEmail` (anular viejos + restaurar) deja el email nuevo sin enlace válido; `dropFresh` ignora su error | F7 |
| El layout lee el email con el cliente admin filtrado por ONG + `sub` | F3 (`getTenantDb`) |
| Superadmin: el reset de contraseña no debe borrar sus factores; la invitación lleva a `/login` (no a `/plataforma/login`) y `/recuperar` resuelve TGG; sin throttle propio de TOTP; `max_enrolled_factors` global; alerta si un superadmin sigue sin factor después de X horas | F3 (host de plataforma) / F6 |
| Superadmin sin prueba en el navegador (solo API y tests) | Antes del primer despliegue |
| `tenant_is_active(uuid)` sigue visible para `authenticated` (solo devuelve un booleano) | F7 |
| Tesorería y Médico ya no ven nombres de otros usuarios por la API: una pantalla futura de "creado por" necesitará su propia regla | Cuando aparezca |

## Bloqueos de release (no desplegar sin esto)

1. **0035 sale junto con el login por alias**, en la misma ventana y con la app en mantenimiento. Con 0035 y el código viejo, nadie entra; con el código nuevo y sin 0035, tampoco (`docs/runbooks/despliegue-fase-1.md`, sección "Fase 2").
2. **No revertir solo el código.** Con 0035 aplicada, el Instant Rollback de Vercel (o publicar un commit viejo) deja a todos afuera: el código viejo busca el email real y Auth ya tiene el alias. O se revierte también la base (`tenancy-rollback.md`), o se arregla hacia adelante. Las sesiones abiertas, en cambio, **no se cortan**: el token conserva el usuario (`sub`) y la ONG (`app_metadata.tenant_id`); solo el email del token pasa a ser el alias al renovarse, y `requireUser` lo oculta.
3. **Correo (P2) pendiente:** Resend con el dominio verificado (SPF, DKIM, DMARC), y en Vercel `RESEND_API_KEY` y `MAIL_FROM` (el remitente, una dirección del dominio verificado). Sin las dos, en producción **no sale ningún mail**: la pantalla de Roles muestra el enlace de invitación para mandarlo por otro medio, y "Olvidé mi contraseña" no le llega a nadie. También hace falta `SITE_URL` (sin ella, en producción no se arman los enlaces).
4. **Config de Auth a mano en el hospedado:** signup desactivado, TOTP activado, Confirm email desactivado y **Rate Limits de inicio de sesión por IP** al menos tan estrictos como el local (30 cada 5 minutos), verificados en cada despliegue (`docs/runbooks/auth-config-hospedado.md`). El límite de intentos propio no frena a quien le pega directo a GoTrue con un alias: solo lo frena el de Auth. `config.jsonc` solo aplica en local.
5. **`.env.local` apunta al proyecto hospedado.** Un `pnpm dev` o un script sin overrides escribe en producción. Los tests y `create-platform-admin.ts` se niegan a correr contra una URL no local (salvo `--yes-hosted`).
6. **Ninguna segunda ONG hasta la Fase 3** (sigue el bloqueo 7 de la Fase 1). El tenant técnico `_platform` no cuenta (0035 lo excluye del fallback).
7. **Backups:** Supabase Free no tiene backups automáticos. Respaldo propio probado antes de migrar (`backup-restore.md`).
8. **Verificar en staging que el rol de migración del hospedado puede hacer `UPDATE` sobre `auth.users` y `auth.identities`.** La 0035 los modifica; en local corre como `postgres`, en el hospedado no se probó. Si no puede, la 0035 aborta entera (sin dejar nada a medias) y no se despliega.
9. **Puerta de la Fase 3:** `getProfile`/`getSessionProfile` tiene que comparar la ONG del JWT con la ONG resuelta del pedido (y si no coinciden: negar y `signOut` local). Hoy ese chequeo lo hace solo el proxy, y los route handlers y Server Actions fuera de su matcher no lo tienen. Mientras haya una sola ONG no hay forma de explotarlo; con la segunda ONG, sí.
10. Siguen vigentes los bloqueos de la Fase 1 (`FASE-1-INFORME.md`): 0029 con 0030 y 0032, storage antes de 0031, ensayo sobre una copia real, verificar en el hospedado (`tenant_service`, `bypassrls`, `btree_gist`).

## Pasos manuales antes de migrar TGG

- [ ] Respaldo completo de la base y lista de archivos de storage; conteos por tabla guardados.
- [ ] Ensayo de punta a punta en staging con una copia de la base real (Fase 1 + Fase 2), incluida la reversa.
- [ ] Resend: dominio verificado (SPF, DKIM, DMARC), y `RESEND_API_KEY` y `MAIL_FROM` (remitente del dominio verificado) en Vercel (producción). Si no están, decidir conscientemente salir sin mail (los enlaces se copian desde Roles).
- [ ] `SITE_URL` (https) en Vercel.
- [ ] En staging: el rol de migración puede hacer `UPDATE` sobre `auth.users` y `auth.identities` (si no, la 0035 aborta).
- [ ] Dashboard de Auth: signup desactivado, TOTP (enroll + verify) activado, Confirm email desactivado, Rate Limits de sign-in ≤ 30 cada 5 minutos por IP. Verificar con los `curl` de `auth-config-hospedado.md` (4xx `signup_disabled`; aparecen `429` al pasar el límite).
- [ ] Revisar que ningún usuario de TGG comparta email con otro (en `auth.users` no puede pasar, pero confirmar que todos tienen perfil: los que no tienen perfil no pasan a alias y quedan sin acceso).
- [ ] Mensaje a los usuarios: fecha, hora y "entrás con el mismo email y la misma contraseña de siempre". Las sesiones abiertas siguen andando.
- [ ] Nadie usa el Instant Rollback de Vercel después de aplicar 0035 (deja a todos afuera): la vuelta atrás es la de `tenancy-rollback.md`.
- [ ] Ventana de mantenimiento: 0026–0037 juntas (o 0035–0037 si la Fase 1 ya está), `verify-tenant-migration.sql` en PASS y el control de alias en 0 (runbook), publicar el código, prueba rápida con el Presidente.
- [ ] Crear el superadmin con `scripts/create-platform-admin.ts … --yes-hosted` y, **en la misma sesión**, abrir el enlace, elegir la contraseña, entrar por `/plataforma/login` y registrar el TOTP. El enlace es un secreto (no pegarlo en chats ni tickets); si se filtra o vence, borrar el usuario y crearlo de nuevo.
- [ ] No crear ninguna ONG nueva.
