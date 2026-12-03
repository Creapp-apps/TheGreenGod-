-- 0029: aislamiento por ONG en la base (Fase 1, Task 5). Spec §6.2 y §6.3.
--
-- Qué hace:
--   1. current_tenant_id() lee los claims del JWT directo de la configuración de la sesión (igual que auth.jwt()),
--      para no depender del esquema `auth`: el rol tenant_service no tiene USAGE sobre `auth` y `postgres` no puede
--      otorgarlo (no tiene grant option). Misma lógica que 0026.
--   2. Rol tenant_service (nologin, noinherit, SIN bypassrls), otorgado a authenticator para que PostgREST lo adopte
--      desde el claim `role` del JWT. Lo usa el servidor con un JWT corto firmado por él: role=tenant_service y
--      claim de primer nivel tenant_id (ver current_tenant_id).
--   3. Para cada tabla de tenant (catálogo, no lista a mano; se excluyen las 3 de plataforma):
--        - RLS activada y FORZADA;
--        - política RESTRICTIVA tenant_isolation para TODOS los roles (to public): se combina con AND con las
--          permisivas por rol que ya existen, así ningún rol cruza de ONG. service_role y postgres tienen bypassrls
--          (las funciones security definer de postgres siguen funcionando);
--        - política permisiva tenant_service_all (acotada también a la ONG del token, nunca using(true));
--        - tenant_service: select/insert/update/delete (sin TRUNCATE: TRUNCATE no respeta la RLS);
--        - authenticated pierde TRUNCATE/REFERENCES/TRIGGER (no los usa; TRUNCATE saltearía la RLS).
--   4. anon y PUBLIC: sin ningún privilegio sobre tablas, secuencias ni funciones de public, y lo nuevo nace igual.
--      El sitio público no habla con la base como anon (usa el cliente de servidor).
--   5. btree_gist pasa al esquema `extensions` (sus funciones dejan de estar en public con EXECUTE para anon).
--      appointments_no_overlap sigue funcionando (la restricción referencia el opclass por OID; probado).

begin;

-- ---------- 1. current_tenant_id sin el esquema auth ----------
create or replace function public.current_tenant_id()
returns uuid
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  -- mismo origen que auth.jwt(): claims que PostgREST deja en la sesión
  claims jsonb := coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb;
  raw text;
  tid uuid;
begin
  if claims is null then
    return null;
  end if;
  -- tenant_service: claim de primer nivel (lo firma el servidor); cualquier otro rol: app_metadata. Nunca user_metadata.
  if claims ->> 'role' = 'tenant_service' then
    raw := claims ->> 'tenant_id';
  else
    raw := claims -> 'app_metadata' ->> 'tenant_id';
  end if;
  if raw is null or raw !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  tid := raw::uuid;
  if not public.tenant_is_active(tid) then
    return null;
  end if;
  return tid;
end
$$;

-- ---------- 2. Rol tenant_service ----------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'tenant_service') then
    create role tenant_service nologin noinherit;
  end if;
end
$$;
-- por si el rol ya existía (los roles son del clúster): sin login, sin herencia, sin bypassrls
alter role tenant_service nologin noinherit nobypassrls;
grant tenant_service to authenticator;
grant usage on schema public to tenant_service;
-- la política restrictiva y el default de tenant_id llaman a estas dos (tenant_is_active solo lee el estado de la ONG)
grant execute on function public.current_tenant_id(), public.tenant_is_active(uuid) to tenant_service;

-- ---------- 5 (antes del revoke). btree_gist fuera de public ----------
alter extension btree_gist set schema extensions;

-- ---------- 3. RLS forzada + políticas + privilegios por tabla de tenant ----------
do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename not in ('tenants', 'tenant_domains', 'tenant_counters')
    order by tablename
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = t and column_name = 'tenant_id'
    ) then
      raise exception 'tabla public.% sin tenant_id: no se puede aislar', t;
    end if;

    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);

    execute format('drop policy if exists tenant_isolation on public.%I', t);
    execute format(
      'create policy tenant_isolation on public.%I as restrictive for all to public
         using (tenant_id = (select public.current_tenant_id()))
         with check (tenant_id = (select public.current_tenant_id()))', t);

    execute format('drop policy if exists tenant_service_all on public.%I', t);
    execute format(
      'create policy tenant_service_all on public.%I as permissive for all to tenant_service
         using (tenant_id = (select public.current_tenant_id()))
         with check (tenant_id = (select public.current_tenant_id()))', t);

    execute format('revoke all on public.%I from anon, public', t);
    execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to tenant_service', t);
  end loop;
end
$$;

-- Vistas: solo las security_invoker (la RLS de las tablas aplica a quien consulta).
do $$
declare
  v text;
begin
  for v in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and coalesce(c.reloptions, '{}') && array['security_invoker=true', 'security_invoker=on']
  loop
    execute format('revoke truncate, references, trigger on public.%I from authenticated', v);
    execute format('grant select on public.%I to tenant_service', v);
  end loop;
end
$$;

-- ---------- 4. anon y PUBLIC sin privilegios ----------
revoke all on all tables in schema public from anon, public;
revoke all on all sequences in schema public from anon, public;
revoke all on all functions in schema public from anon, public;

-- Lo que cree `postgres` a futuro en public nace sin anon (y authenticated sin TRUNCATE/REFERENCES/TRIGGER).
alter default privileges for role postgres in schema public revoke all on tables from anon, public;
alter default privileges for role postgres in schema public revoke all on sequences from anon, public;
alter default privileges for role postgres in schema public revoke all on functions from anon, public;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
-- EXECUTE para PUBLIC es un default global de Postgres: un default por esquema no lo puede quitar.
alter default privileges for role postgres revoke execute on functions from public;

-- Los defaults de supabase_admin en public (anon incluido) solo los puede cambiar supabase_admin. Si la migración
-- no corre con ese rol, queda registrado y la guardia de aislamiento (anon_privilege) detecta cualquier objeto nuevo.
do $$
begin
  execute 'alter default privileges for role supabase_admin in schema public revoke all on tables from anon, public';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, public';
  execute 'alter default privileges for role supabase_admin in schema public revoke all on functions from anon, public';
exception when insufficient_privilege then
  raise notice 'defaults de supabase_admin sin cambiar (sin permiso); los cubre la guardia anon_privilege';
end
$$;

commit;
