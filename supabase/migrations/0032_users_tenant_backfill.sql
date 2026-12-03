-- 0032: usuarios con app_metadata.tenant_id (Fase 1, Task 8).
--
-- 1) Alta de perfil estricta. Un perfil nuevo se crea solo si app_metadata.tenant_id es una ONG en estado
--    'active' o 'provisioning'. 'provisioning' se permite porque el primer usuario (Presidente) se crea durante el
--    alta de la ONG, antes de activarla. 'suspended' y 'cancelled' NO reciben perfiles nuevos.
--    El tenant sale SOLO de app_metadata (lo escribe solo service_role), nunca de user_metadata.
--    GoTrue (admin createUser) inserta el usuario SIN app_metadata y lo escribe con un UPDATE posterior: por eso el
--    INSERT no puede fallar si falta el tenant (rompería todo createUser). Sin tenant válido no hay perfil, y sin
--    perfil ni tenant en el JWT la RLS (0029) no deja ver nada: fail closed.
-- 2) Perfil existente y app_metadata.tenant_id pasa a OTRO valor (otra ONG, aunque esté suspendida o no exista, o
--    un texto que no es uuid): falla. Así el perfil y el JWT nunca quedan desalineados.
-- 3) Backfill: todo usuario con perfil recibe app_metadata.tenant_id = profiles.tenant_id (nunca una constante).
--    Si ya tiene otro tenant_id distinto, falla nombrando al usuario. Usuarios sin perfil: no se tocan (NOTICE).
--
-- Sesiones abiertas: el JWT de una sesión iniciada antes de esta migración NO trae tenant_id hasta que se refresca
-- (Supabase emite un JWT nuevo con el app_metadata actualizado al refrescar). Hasta entonces esa sesión no ve datos:
-- hay que volver a iniciar sesión o forzar el refresh.

begin;

-- ---------- 1) valid_app_tenant: además exige estado 'active' o 'provisioning' ----------
create or replace function public.valid_app_tenant(p_meta jsonb)
returns uuid
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare
  raw text := p_meta ->> 'tenant_id';
  tid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.id into tid from public.tenants t where t.id = raw::uuid and t.status in ('active', 'provisioning');
  end if;
  return tid;
end;
$$;

-- handle_new_user (AFTER INSERT) queda como en 0027: usa valid_app_tenant, que ahora es estricta.

-- ---------- 2) handle_user_tenant_set: con perfil existente, cualquier cambio de tenant falla ----------
create or replace function public.handle_user_tenant_set()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  raw text := new.raw_app_meta_data ->> 'tenant_id';
  existing uuid;
  tid uuid;
begin
  select p.tenant_id into existing from public.profiles p where p.id = new.id;
  if existing is not null then
    -- quitar el tenant solo deja al usuario sin acceso; cambiarlo por otro valor desalinearía perfil y JWT
    if raw is not null
       and (raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or raw::uuid <> existing) then
      raise exception 'el perfil del usuario ya pertenece a otro tenant (app_metadata.tenant_id no coincide)';
    end if;
    return new;
  end if;
  tid := public.valid_app_tenant(new.raw_app_meta_data);
  if tid is not null then
    insert into public.profiles (id, full_name, role, tenant_id)
    values (new.id, new.raw_user_meta_data ->> 'full_name', 'paciente', tid)
    on conflict (id) do nothing;
  end if;
  return new;
end;
$$;

revoke execute on function public.valid_app_tenant(jsonb), public.handle_new_user(), public.handle_user_tenant_set()
  from public, anon, authenticated, tenant_service;

-- ---------- 3) Backfill idempotente de app_metadata.tenant_id ----------
-- Definer (escribe auth.users); sin parámetros; ejecutable solo por postgres (dueño) y service_role.
-- Devuelve cuántos usuarios completó. Correrlo de nuevo no cambia nada (devuelve 0).
create or replace function public.backfill_users_tenant()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  bad uuid;
  n integer;
  orphans integer;
begin
  -- fail closed: un tenant_id que no coincide con el del perfil no se pisa en silencio
  select u.id into bad
  from auth.users u
  join public.profiles p on p.id = u.id
  where u.raw_app_meta_data ->> 'tenant_id' is not null
    and (u.raw_app_meta_data ->> 'tenant_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or (u.raw_app_meta_data ->> 'tenant_id')::uuid <> p.tenant_id)
  order by u.id
  limit 1;
  if bad is not null then
    raise exception 'backfill_users_tenant: el usuario % tiene app_metadata.tenant_id distinto al de su perfil', bad;
  end if;

  -- el trigger on_auth_user_tenant_set se dispara, pero el perfil ya está en ese tenant: no hace nada
  update auth.users u
  set raw_app_meta_data =
    (case when jsonb_typeof(u.raw_app_meta_data) = 'object' then u.raw_app_meta_data else '{}'::jsonb end)
    || jsonb_build_object('tenant_id', p.tenant_id)
  from public.profiles p
  where p.id = u.id
    and u.raw_app_meta_data ->> 'tenant_id' is null;
  get diagnostics n = row_count;

  select count(*) into orphans from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id);
  raise notice 'backfill_users_tenant: % usuarios completados; usuarios sin perfil: % (no se tocan)', n, orphans;
  return n;
end;
$$;

revoke execute on function public.backfill_users_tenant() from public, anon, authenticated, tenant_service;
grant execute on function public.backfill_users_tenant() to service_role;

select public.backfill_users_tenant();

commit;
