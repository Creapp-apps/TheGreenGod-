-- 0035: identidad por ONG (Fase 2, Task 3). Spec §5.1, §6.1–6.2, §7.1, §12.2; spike F2-S1.
--
-- 1) tenant_users: mapa (ONG, email real) -> usuario de Auth con alias sintético. Tabla de ONG (lleva tenant_id):
--    RLS forzada, tenant_isolation restrictiva, solo el Presidente de la ONG la lee por la API, tenant_service
--    solo lee la de su ONG (política tenant_service_all como en 0029, pero GRANT solo de select). Nadie de la ONG la escribe por la API: la escribe el servidor (service_role).
--    Sin FK a profiles: el perfil nace después por trigger. Sí unique (tenant_id, auth_user_id), que usa
--    password_resets para atar el token a la ONG del usuario.
-- 2) Tablas de plataforma (sin acceso para anon, authenticated ni tenant_service; RLS forzada sin políticas,
--    solo postgres y service_role): platform_admins, password_resets, login_throttle.
-- 3) Tenant técnico `_platform` (uuid fijo ...00ff, activo). El check del slug lo admite como única excepción y
--    sole_active_tenant() no lo cuenta (si no, el fallback de TGG dejaría de funcionar).
-- 4) Funciones de plataforma (security definer, search_path fijo, solo service_role):
--    - tenant_user_for_login(p_tenant, p_email): alias del usuario activo de esa ONG, o null.
--    - login_throttle_locked_until(p_tenant, p_email, p_ip): hasta cuándo está bloqueado el intento (null si no).
--      El servidor la consulta ANTES de llamar a GoTrue (Task 5).
--    - login_throttle_hit(p_tenant, p_email, p_ip): registra un fallo de forma atómica, DESPUÉS de un intento
--      fallido, y devuelve lo mismo que login_throttle_locked_until.
--      Reglas (ver el comentario de la tabla login_throttle).
--    - backfill_tenant_users(): de un solo uso; se crea, se ejecuta y se borra en esta migración (ver abajo).
--
-- Alias: u_<uuid aleatorio>@t-<12 hex>.id.miong.invalid. El uuid es aleatorio (gen_random_uuid()) e independiente
-- del id de Auth, igual que createTenantUser: el alias no se puede adivinar a partir del id. <12 hex> son los
-- primeros 12 hex del uuid de la ONG sin guiones (igual que src/lib/identity/alias.ts).
--
-- Sesiones abiertas: el JWT ya emitido sigue valiendo (el sub no cambia) pero trae el email viejo hasta que se
-- refresca. Después de esta migración, el login con el email real deja de andar hasta que la Task 6 (login por
-- ONG) lo traduzca al alias.

begin;

-- ---------- 3) Tenant _platform ----------
alter table public.tenants drop constraint tenants_slug_check;
alter table public.tenants add constraint tenants_slug_check
  check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' or slug = '_platform');

insert into public.tenants (id, slug, name, status)
values ('00000000-0000-4000-8000-0000000000ff', '_platform', 'Plataforma', 'active')
on conflict (id) do nothing;

-- igual que 0034, pero sin contar al tenant técnico de plataforma
create or replace function public.sole_active_tenant()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id from public.tenants t
  where t.status = 'active'
    and t.id <> '00000000-0000-4000-8000-0000000000ff'
    and (select count(*) from public.tenants a
         where a.status <> 'cancelled' and a.id <> '00000000-0000-4000-8000-0000000000ff') = 1
$$;

-- ---------- 1) tenant_users ----------
create table public.tenant_users (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id),
  login_email text not null check (login_email = lower(login_email)),
  alias_email text not null unique,
  created_at timestamptz not null default now(),
  disabled_at timestamptz,
  unique (tenant_id, login_email),
  unique (tenant_id, auth_user_id)
);

create index tenant_users_tenant_id_idx on public.tenant_users (tenant_id);
create trigger tenant_users_tenant_default before insert on public.tenant_users
  for each row execute function public.tenant_default_fallback();
create trigger tenant_users_tenant_immutable before update of tenant_id on public.tenant_users
  for each row execute function public.forbid_tenant_change();

alter table public.tenant_users enable row level security;
alter table public.tenant_users force row level security;

create policy tenant_isolation on public.tenant_users as restrictive for all to public
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

create policy "staff lee tenant_users" on public.tenant_users as permissive for select to authenticated
  using ((select public.current_app_role()) = 'presidente');

-- misma política que el resto de las tablas de ONG (0029); el GRANT (solo select) es lo que le impide escribir
create policy tenant_service_all on public.tenant_users as permissive for all to tenant_service
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));

revoke all on public.tenant_users from anon, authenticated, tenant_service, public;
grant select on public.tenant_users to authenticated, tenant_service;
grant all on public.tenant_users to service_role;

-- ---------- 2) Tablas de plataforma ----------
create table public.platform_admins (
  auth_user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'support', 'readonly')),
  created_at timestamptz not null default now()
);

create table public.password_resets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id),
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('invite', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  -- el token solo sirve para un usuario de esa ONG
  foreign key (tenant_id, auth_user_id) references public.tenant_users (tenant_id, auth_user_id) on delete cascade
);
create index password_resets_user_idx on public.password_resets (tenant_id, auth_user_id);

-- Anti-fuerza-bruta. Ventanas FIJAS de 15 min: una ventana empieza con el primer fallo (window_start) y cuenta
-- todos los fallos hasta que vence; el fallo siguiente a una ventana vencida empieza una nueva con failures = 1.
-- Dos tipos de fila:
--   a) por (ONG, email, IP): 5 fallos en la ventana bloquean 15 min desde el último fallo. Cada fallo extra
--      duplica el bloqueo (6.º → 30 min, 7.º → 1 h…) hasta 24 h. Mientras hay bloqueo, la cuenta no se reinicia;
--      se reinicia cuando el bloqueo venció hace más de 24 h. El login correcto borra esta fila (Task 5).
--   b) por (ONG, IP), con login_email = '*' (ningún email normalizado puede ser '*', porque exige '@'): 20 fallos
--      en la ventana, con cualquier email, bloquean 15 min desde el último fallo (last_failure_at). Así un ataque
--      que prueba un email distinto por intento (password spraying) también queda bloqueado. Un login correcto no
--      la borra.
create table public.login_throttle (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  login_email text not null check (login_email = lower(login_email)),
  ip inet not null,
  failures int not null default 0,
  window_start timestamptz not null default now(),
  last_failure_at timestamptz not null default now(),
  locked_until timestamptz,
  primary key (tenant_id, login_email, ip)
);

alter table public.platform_admins enable row level security;
alter table public.platform_admins force row level security;
alter table public.password_resets enable row level security;
alter table public.password_resets force row level security;
alter table public.login_throttle enable row level security;
alter table public.login_throttle force row level security;

revoke all on public.platform_admins, public.password_resets, public.login_throttle
  from anon, authenticated, tenant_service, public;
grant all on public.platform_admins, public.password_resets, public.login_throttle to service_role;

-- ---------- 4) Funciones de plataforma ----------
create or replace function public.tenant_user_for_login(p_tenant uuid, p_email text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.alias_email
  from public.tenant_users tu
  join public.tenants t on t.id = tu.tenant_id and t.status = 'active'
  where tu.tenant_id = p_tenant
    and tu.login_email = lower(btrim(p_email))
    and tu.disabled_at is null
$$;

create or replace function public.login_throttle_locked_until(p_tenant uuid, p_email text, p_ip inet)
returns timestamptz
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  -- el mayor entre el bloqueo propio (ONG, email, IP) y el bloqueo de la IP en la ONG ('*'); null si no hay
  select max(l.locked_until)
  from public.login_throttle l
  where l.tenant_id = p_tenant
    and l.ip = p_ip
    and l.login_email in (lower(btrim(p_email)), '*')
    and l.locked_until > now()
$$;

create or replace function public.login_throttle_hit(p_tenant uuid, p_email text, p_ip inet)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := lower(btrim(p_email));
  v_failures int;
  v_ip_failures int;
begin
  if v_email = '*' then
    raise exception 'login_throttle_hit: email inválido';
  end if;

  -- a) fila del email. Atómico: el upsert bloquea la fila y los SET leen sus valores anteriores.
  insert into public.login_throttle as t (tenant_id, login_email, ip, failures, window_start, last_failure_at)
  values (p_tenant, v_email, p_ip, 1, now(), now())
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
    -- 15 min × 2^(fallos − 5), hasta 24 h (el exponente se acota: 15 min × 2^7 ya pasa las 24 h)
    update public.login_throttle
    set locked_until = now() + least(interval '15 minutes' * power(2, least(v_failures - 5, 7)), interval '24 hours')
    where tenant_id = p_tenant and login_email = v_email and ip = p_ip;
  end if;

  -- b) fila de la IP en la ONG. La ventana se reinicia solo si venció y no hay un bloqueo vigente.
  insert into public.login_throttle as t (tenant_id, login_email, ip, failures, window_start, last_failure_at)
  values (p_tenant, '*', p_ip, 1, now(), now())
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
  returning t.failures into v_ip_failures;

  if v_ip_failures >= 20 then
    update public.login_throttle
    set locked_until = last_failure_at + interval '15 minutes'
    where tenant_id = p_tenant and login_email = '*' and ip = p_ip;
  end if;

  return public.login_throttle_locked_until(p_tenant, v_email, p_ip);
end;
$$;

revoke execute on function public.tenant_user_for_login(uuid, text), public.login_throttle_hit(uuid, text, inet),
  public.login_throttle_locked_until(uuid, text, inet) from public, anon, authenticated, tenant_service;
grant execute on function public.tenant_user_for_login(uuid, text), public.login_throttle_hit(uuid, text, inet),
  public.login_throttle_locked_until(uuid, text, inet) to service_role;

-- ---------- 5) Backfill (de un solo uso) ----------
-- Todo usuario con perfil recibe su fila en tenant_users (login_email = su email en minúsculas) y su email de Auth
-- pasa al alias, por SQL: auth.users + auth.identities en la misma transacción. Así se conserva el hash de la
-- contraseña (spike F2-S1). También se vacía cualquier cambio de email pendiente, para que no pise el alias.
-- Usuarios sin perfil o sin email: no se tocan (NOTICE). Los que ya tienen fila tampoco (correrla de nuevo da 0).
-- La función se borra al final de la migración. identity.db.test.ts la recrea desde este archivo (entre los
-- marcadores) para probar exactamente este código.
-- <backfill_tenant_users>
create or replace function public.backfill_tenant_users()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
  v_alias text;
  n integer := 0;
  orphans integer;
begin
  for r in
    select u.id, u.email, p.tenant_id, p.active
    from auth.users u
    join public.profiles p on p.id = u.id
    where not exists (select 1 from public.tenant_users tu where tu.auth_user_id = u.id)
    order by u.id
  loop
    if r.email is null or btrim(r.email) = '' then
      raise notice 'backfill_tenant_users: el usuario % no tiene email (no se toca)', r.id;
      continue;
    end if;
    -- uuid aleatorio, no el id de Auth (mismo criterio que createTenantUser)
    v_alias := 'u_' || gen_random_uuid()::text || '@t-' || left(replace(r.tenant_id::text, '-', ''), 12) || '.id.miong.invalid';

    -- primero se guarda el email real: el swap lo pisa
    -- un perfil desactivado queda también deshabilitado para el login por ONG
    insert into public.tenant_users (auth_user_id, tenant_id, login_email, alias_email, disabled_at)
    values (r.id, r.tenant_id, lower(btrim(r.email)), v_alias, case when r.active is false then now() end);

    update auth.users
    set email = v_alias,
        raw_user_meta_data =
          (case when jsonb_typeof(raw_user_meta_data) = 'object' then raw_user_meta_data else '{}'::jsonb end)
          || jsonb_build_object('email', v_alias),
        -- cadena vacía, como las deja GoTrue: un cambio de email pendiente no puede revertir el alias
        email_change = '',
        email_change_token_new = '',
        email_change_token_current = '',
        updated_at = now()
    where id = r.id;

    -- provider_id no se toca: GoTrue guarda ahí el id del usuario y lo busca así (cambio de email, updateUserById)
    update auth.identities
    set identity_data = coalesce(identity_data, '{}'::jsonb) || jsonb_build_object('email', v_alias),
        updated_at = now()
    where user_id = r.id and provider = 'email';

    n := n + 1;
  end loop;

  select count(*) into orphans from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  raise notice 'backfill_tenant_users: % usuarios pasados a alias; usuarios sin perfil: % (no se tocan)', n, orphans;
  return n;
end;
$$;

revoke execute on function public.backfill_tenant_users() from public, anon, authenticated, tenant_service;
-- </backfill_tenant_users>

select public.backfill_tenant_users();
drop function public.backfill_tenant_users();

commit;
