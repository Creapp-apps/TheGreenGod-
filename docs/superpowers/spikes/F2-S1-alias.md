# F2-S1 — Swap de email a alias conservando la contraseña

Fecha: 2026-12-04. Stack local (`pnpm db:reset`). Alias: `u_<uuid>@t_<12hex>.id.miong.invalid` (spec §7.1).

## Decisión

**Swap por SQL** (UPDATE de `auth.users` + `auth.identities` en una sola transacción). La admin API no sirve para el alias de la spec.

## Evidencia

Usuario creado con `auth.admin.createUser({ email, password, email_confirm: true })`, contraseña conocida.

Vía SQL (transacción):

```sql
update auth.users set email = :alias,
  raw_user_meta_data = coalesce(raw_user_meta_data,'{}'::jsonb) || jsonb_build_object('email', :alias),
  updated_at = now() where id = :uid;
update auth.identities set provider_id = :alias,
  identity_data = identity_data || jsonb_build_object('email', :alias), updated_at = now()
where user_id = :uid and provider = 'email';
```

- `encrypted_password` idéntico antes/después (`hash igual: true`).
- `signInWithPassword({ email: alias, password })` -> `OK uid=74201056-...` (mismo uid).
- Con el email viejo -> `FAIL(Invalid login credentials)`. Con alias y contraseña mala -> `FAIL`.
- `auth.identities`: `provider_id` = alias e `identity_data.email` = alias, alineados; `identity_data.sub` (= uid) intacto; `email_change` y `email_change_token_new` quedan vacíos; `email_confirmed_at` se conserva.

Vía admin API (`updateUserById(id, { email: alias })`, con y sin `email_confirm`):

- `Unable to validate email address: invalid format`; no cambia nada (login con alias falla, con el viejo sigue OK).
- Causa aislada: el `_` en la etiqueta de dominio. `u_x@t-a1b2c3d4e5f6.id.miong.invalid` y `u_x@ta1b2c3d4e5f6...` pasan en `createUser`; `u_x@t_a1b2c3d4e5f6...` no. Tampoco funciona `createUser` con el alias de la spec.

## Límites

- El UPDATE por SQL evita la validación de GoTrue, así que `t_` solo existe vía SQL. Cualquier flujo de GoTrue que revalide el email (`updateUser`, recovery, `admin.updateUserById` con email) rechazará el alias. Si se necesita crear/editar usuarios alias por API, hay que cambiar el formato (`t-` o sin guion) en la spec; el sign-in no revalida y anda con `t_`.
- Hay que correr el swap con rol dueño de `auth` (migración / `postgres`), en transacción y de a un usuario por vez (o en lote) para no dejar `users` e `identities` desalineados.
- Los emails reales deben guardarse antes en otro lado (p. ej. `public.users`), porque el swap los pisa; las confirmaciones/recuperaciones por mail dejan de funcionar con el alias (`.invalid` no recibe correo).
- No se probaron sesiones ya emitidas: el JWT sigue válido (el `sub` no cambia) pero lleva el email viejo en el claim hasta que se refresque.

## Decisión (controlador)
El alias usa guion en la etiqueta de dominio: `u_<uuid>@t-<12hex>.id.miong.invalid`. Con `_` la admin API de GoTrue lo rechaza ("invalid format") y quedarían sin funcionar `updateUser`/recovery; con `-` pasa. Spec §7.1 y plan de Fase 2 actualizados. El swap de los usuarios existentes (backfill) se hace por SQL en la migración 0035 (UPDATE `auth.users` + `auth.identities`, conserva el hash); las altas nuevas usan `admin.createUser` con el alias.
