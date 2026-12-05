-- MiONG Fase 3, Task 23: límite de intentos fallidos del código TOTP del superadmin.
--
-- Reutiliza la tabla login_throttle (0035) sin mezclarse con el login por contraseña:
--   - las filas van en el tenant técnico `_platform` con login_email = 'mfa:<uuid del usuario>' (fila por usuario+IP)
--     o 'mfa:<uuid>:*' con ip '0.0.0.0' (fila por usuario, cualquier IP). Un email real siempre tiene '@', así que
--     nunca choca con una fila de contraseña; y estas funciones no tocan la fila '*' por IP del login.
--   - mfa_throttle_hit(p_user, p_ip): registra un código fallido. Por (usuario, IP): 5 fallos en 15 min bloquean
--     15 min, y cada fallo extra duplica el bloqueo hasta 24 h (igual que el login). Por usuario, desde cualquier IP:
--     20 fallos en 15 min bloquean 15 min (contra quien reparte los intentos entre muchas IP).
--   - mfa_throttle_locked_until(p_user, p_ip): hasta cuándo está bloqueado (null si no).
-- Solo service_role ejecuta estas funciones (el servidor les pasa el usuario de la sesión, nunca uno del formulario).

create or replace function public.mfa_throttle_locked_until(p_user uuid, p_ip inet)
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select max(l.locked_until)
  from public.login_throttle l
  where l.tenant_id = '00000000-0000-4000-8000-0000000000ff'::uuid
    and (
      (l.login_email = 'mfa:' || p_user::text and l.ip = p_ip)
      or (l.login_email = 'mfa:' || p_user::text || ':*' and l.ip = '0.0.0.0'::inet)
    )
    and l.locked_until > now()
$$;

create or replace function public.mfa_throttle_hit(p_user uuid, p_ip inet)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant constant uuid := '00000000-0000-4000-8000-0000000000ff';
  v_key text := 'mfa:' || p_user::text;
  v_all text := 'mfa:' || p_user::text || ':*';
  v_failures int;
  v_all_failures int;
begin
  if p_user is null or p_ip is null then
    raise exception 'mfa_throttle_hit: usuario o IP faltante';
  end if;

  -- a) fila (usuario, IP): mismas reglas que la fila de email de login_throttle_hit.
  insert into public.login_throttle as t (tenant_id, login_email, ip, failures, window_start, last_failure_at)
  values (v_tenant, v_key, p_ip, 1, now(), now())
  on conflict (tenant_id, login_email, ip) do update set
    failures = case
      when (t.locked_until is null and t.window_start < now() - interval '15 minutes')
        or t.locked_until < now() - interval '24 hours' then 1
      else t.failures + 1 end,
    window_start = case
      when (t.locked_until is null and t.window_start < now() - interval '15 minutes')
        or t.locked_until < now() - interval '24 hours' then now()
      else t.window_start end,
    locked_until = case
      when (t.locked_until is null and t.window_start < now() - interval '15 minutes')
        or t.locked_until < now() - interval '24 hours' then null
      else t.locked_until end,
    last_failure_at = now()
  returning t.failures into v_failures;

  if v_failures >= 5 then
    update public.login_throttle
    set locked_until = now() + least(interval '15 minutes' * power(2, least(v_failures - 5, 7)), interval '24 hours')
    where tenant_id = v_tenant and login_email = v_key and ip = p_ip;
  end if;

  -- b) fila del usuario desde cualquier IP: 20 fallos en la ventana bloquean 15 min.
  insert into public.login_throttle as t (tenant_id, login_email, ip, failures, window_start, last_failure_at)
  values (v_tenant, v_all, '0.0.0.0'::inet, 1, now(), now())
  on conflict (tenant_id, login_email, ip) do update set
    failures = case
      when t.window_start < now() - interval '15 minutes' and (t.locked_until is null or t.locked_until <= now()) then 1
      else t.failures + 1 end,
    window_start = case
      when t.window_start < now() - interval '15 minutes' and (t.locked_until is null or t.locked_until <= now()) then now()
      else t.window_start end,
    locked_until = case
      when t.window_start < now() - interval '15 minutes' and (t.locked_until is null or t.locked_until <= now()) then null
      else t.locked_until end,
    last_failure_at = now()
  returning t.failures into v_all_failures;

  if v_all_failures >= 20 then
    update public.login_throttle
    set locked_until = last_failure_at + interval '15 minutes'
    where tenant_id = v_tenant and login_email = v_all and ip = '0.0.0.0'::inet;
  end if;

  return public.mfa_throttle_locked_until(p_user, p_ip);
end;
$$;

revoke execute on function public.mfa_throttle_hit(uuid, inet), public.mfa_throttle_locked_until(uuid, inet)
  from public, anon, authenticated, tenant_service;
grant execute on function public.mfa_throttle_hit(uuid, inet), public.mfa_throttle_locked_until(uuid, inet) to service_role;
