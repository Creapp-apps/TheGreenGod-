-- 0037: el tenant técnico `_platform` no recibe perfiles (Fase 2, Task 11). Spec §7.4.
--
-- Los superadmins viven en el tenant `_platform` (uuid fijo ...00ff, 0035) con app_metadata.tenant_id = _platform.
-- Hasta acá valid_app_tenant() aceptaba cualquier ONG 'active' o 'provisioning', así que los triggers de auth.users
-- (handle_new_user y handle_user_tenant_set) le creaban un perfil 'paciente' en `_platform`. El superadmin no
-- necesita perfil (su permiso sale de platform_admins) y un perfil ahí sería un actor "de ONG" que no debe existir.
-- Ahora valid_app_tenant() devuelve null para `_platform`: sin perfil. Igual que 0032 en todo lo demás.
-- Los permisos de la función no cambian (create or replace los conserva: solo postgres y service_role).

begin;

create or replace function public.valid_app_tenant(p_meta jsonb)
returns uuid
language plpgsql stable security invoker set search_path = public, pg_temp
as $$
declare
  raw text := p_meta ->> 'tenant_id';
  tid uuid;
begin
  if raw is not null and raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.id into tid from public.tenants t
    where t.id = raw::uuid
      and t.status in ('active', 'provisioning')
      and t.id <> '00000000-0000-4000-8000-0000000000ff';
  end if;
  return tid;
end;
$$;

-- Ningún perfil existente queda en `_platform` (si alguno se creó antes de esta migración, se borra).
delete from public.profiles where tenant_id = '00000000-0000-4000-8000-0000000000ff';

commit;
