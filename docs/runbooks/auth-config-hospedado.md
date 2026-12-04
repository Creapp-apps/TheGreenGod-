# Config de Auth en el proyecto Supabase hospedado

`supabase/config.jsonc` solo aplica al stack local. En staging y producción hay que replicar estos ajustes a mano en el dashboard (Authentication) y verificarlos después de cada despliegue.

| Ajuste | Valor | Dónde | Por qué |
| --- | --- | --- | --- |
| Allow new users to sign up | **Desactivado** | Authentication → Sign In / Providers → User Signups | Todas las cuentas las crea el servidor con `service_role` (`admin.createUser`), que no depende de este toggle. |
| MFA → TOTP (App Authenticator) | **Enroll y Verify activados** | Authentication → Multi-Factor | Habilita 2FA con app para admins. |
| Confirm email | **Desactivado** | Authentication → Sign In / Providers → Email | Las invitaciones y recuperaciones usan tokens propios (`password_resets`), no los mails de Supabase. |
| Anonymous sign-ins | Desactivado | Authentication → Sign In / Providers | Igual que local. |
| Rate Limits → sign-ins / sign-ups por IP | **Como máximo 30 cada 5 minutos por IP** (igual o más estricto que el local, `sign_in_sign_ups: 30`) | Authentication → Rate Limits | Ver abajo. |

### Por qué hace falta el límite de Auth

El límite de intentos propio de la app (`login_throttle`) solo cuenta los intentos que pasan por **nuestro** login. Quien conozca un alias puede pegarle **directo** a GoTrue (`/auth/v1/token`) con la anon key, y esos intentos la app no los ve. Lo único que los frena es el límite de Auth por IP. También acota las ráfagas en paralelo contra nuestro login: varias solicitudes simultáneas pueden pasar antes de que se registre el bloqueo.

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

## Backups

Supabase Free no tiene backups automáticos: ver `backup-restore.md`.
