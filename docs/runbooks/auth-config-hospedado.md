# Config de Auth en el proyecto Supabase hospedado

`supabase/config.jsonc` solo aplica al stack local. En staging y producción hay que replicar estos ajustes a mano en el dashboard (Authentication) y verificarlos después de cada despliegue.

| Ajuste | Valor | Dónde | Por qué |
| --- | --- | --- | --- |
| Allow new users to sign up | **Desactivado** | Authentication → Sign In / Providers → User Signups | Todas las cuentas las crea el servidor con `service_role` (`admin.createUser`), que no depende de este toggle. |
| MFA → TOTP (App Authenticator) | **Enroll y Verify activados** | Authentication → Multi-Factor | Habilita 2FA con app para admins. |
| Confirm email | **Desactivado** | Authentication → Sign In / Providers → Email | Las invitaciones y recuperaciones usan tokens propios (`password_resets`), no los mails de Supabase. |
| Anonymous sign-ins | Desactivado | Authentication → Sign In / Providers | Igual que local. |
| Rate Limits → verificación MFA (challenge y verify) | **Activo y estricto** (el valor por defecto de Supabase es bajo, del orden de 15 cada 5 minutos por IP; no lo subas) | Authentication → Rate Limits | Es la **única barrera real** contra adivinar el TOTP pegando directo a GoTrue (ver abajo). |
| Hook `mfa_verification_attempt` (si el plan lo ofrece) | **Configurado** para rechazar y/o registrar la verificación tras N fallos seguidos por usuario | Authentication → Hooks | Complementa el rate limit por IP con un límite por usuario que sí vale para llamadas directas a GoTrue. Disponible según el plan de Supabase: confirmarlo en el dashboard. |
| Rate Limits → sign-ins / sign-ups por IP | **Como máximo 30 cada 5 minutos por IP** (igual o más estricto que el local, `sign_in_sign_ups: 30`) | Authentication → Rate Limits | Ver abajo. |

### Por qué hace falta el límite de Auth

El límite de intentos propio de la app (`login_throttle`) solo cuenta los intentos que pasan por **nuestro** login. Quien conozca un alias puede pegarle **directo** a GoTrue (`/auth/v1/token`) con la anon key, y esos intentos la app no los ve. Lo único que los frena es el límite de Auth por IP. También acota las ráfagas en paralelo contra nuestro login: varias solicitudes simultáneas pueden pasar antes de que se registre el bloqueo.

### Por qué hace falta el límite de verificación MFA (y por qué la migración 0042 no alcanza)

La migración 0042 (`mfa_throttle_hit`) y el código de `/plataforma/mfa` cuentan los códigos TOTP fallidos **que pasan por nuestra acción** (por usuario e IP: 5 fallos cada 15 minutos bloquean 15 minutos, con backoff hasta 24 h; por usuario desde cualquier IP: 20 cada 15 minutos). Pero quien tenga una sesión aal1 del superadmin (contraseña conocida) puede llamar **directo a GoTrue** (`/auth/v1/factors/<id>/challenge` y `/verify`) con la anon key y su token, y esos intentos **no pasan por la app**. Es el mismo tipo de brecha que se aceptó en la Fase 2 para la contraseña. La barrera real contra eso es el rate limit de verificación MFA de GoTrue y, si el plan lo ofrece, el hook `mfa_verification_attempt`. El contador propio es una segunda capa para el camino normal, no la barrera.

Con un TOTP de 6 dígitos, un límite flojo en GoTrue hace práctico el ataque de fuerza bruta contra el segundo factor: verificalo después de cada despliegue.

### Superadmin sin factor TOTP verificado

El enlace de invitación del superadmin es un secreto de un solo uso: quien lo abre primero elige la contraseña y registra **su** TOTP. Un superadmin que **todavía no registró ningún factor** puede ser tomado por quien tenga acceso a ese enlace (por ejemplo, una casilla de correo comprometida). Para acotarlo:

1. Después de crear o invitar a un superadmin, registrá el TOTP **en la misma sesión** (como pide `despliegue-fase-1.md`).
2. Revisá cada tanto los superadmins sin factor verificado (`select u.email, u.created_at from public.platform_admins p join auth.users u on u.id = p.auth_user_id where not exists (select 1 from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified');`).
3. Si pasaron **N días (sugerido: 7)** sin que registre el factor, deshabilitá ese usuario (Authentication → Users → Ban) o borralo y volvé a invitarlo con `scripts/create-platform-admin.ts`. No lo dejes colgado con el enlace vivo.

## Verificación

Con la anon key del proyecto:

```bash
curl -s -X POST "$SUPABASE_URL/auth/v1/signup" -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"prueba@example.com","password":"Una-Clave-Larga-2030!"}'
```

Debe responder 4xx (`signup_disabled`) y no crear el usuario en `auth.users`.

Límite de intentos (después de cada despliegue). Con un email que no exista, más intentos que el límite configurado (por ejemplo, 35 si el límite es 30):

```bash
for i in $(seq 1 35); do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
    -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
    -d '{"email":"nadie@example.com","password":"x"}'
done | sort | uniq -c
```

Las primeras respuestas son `400` (credenciales inválidas); a partir del límite tienen que aparecer `429`. Si nunca aparece `429`, el límite no está activo. Correlo desde una red que no uses para trabajar: tu IP queda bloqueada para iniciar sesión hasta que pase la ventana (5 minutos).

Verificación del rate limit MFA: con una sesión aal1 de prueba, repetí `POST $SUPABASE_URL/auth/v1/factors/<id>/verify` con un código incorrecto más veces que el límite configurado; tienen que aparecer `429`. Hacelo con un usuario de prueba, no con el superadmin real (podés dejarlo bloqueado).

## Backups

Supabase Free no tiene backups automáticos: ver `backup-restore.md`.
