# Config de Auth en el proyecto Supabase hospedado

`supabase/config.jsonc` solo aplica al stack local. En staging y producción hay que replicar estos ajustes a mano en el dashboard (Authentication) y verificarlos después de cada despliegue.

| Ajuste | Valor | Dónde | Por qué |
| --- | --- | --- | --- |
| Allow new users to sign up | **Desactivado** | Authentication → Sign In / Providers → User Signups | Todas las cuentas las crea el servidor con `service_role` (`admin.createUser`), que no depende de este toggle. |
| MFA → TOTP (App Authenticator) | **Enroll y Verify activados** | Authentication → Multi-Factor | Habilita 2FA con app para admins. |
| Confirm email | **Desactivado** | Authentication → Sign In / Providers → Email | Las invitaciones y recuperaciones usan tokens propios (`password_resets`), no los mails de Supabase. |
| Anonymous sign-ins | Desactivado | Authentication → Sign In / Providers | Igual que local. |

## Verificación

Con la anon key del proyecto:

```bash
curl -s -X POST "$SUPABASE_URL/auth/v1/signup" -H "apikey: $ANON_KEY" -H "Content-Type: application/json" \
  -d '{"email":"prueba@example.com","password":"Una-Clave-Larga-2030!"}'
```

Debe responder 4xx (`signup_disabled`) y no crear el usuario en `auth.users`.

## Backups

Supabase Free no tiene backups automáticos: ver `backup-restore.md`.
