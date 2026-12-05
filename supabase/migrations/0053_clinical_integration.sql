-- 0053: módulo clínico, cierre de la integración con el resto de la plataforma.
--   - índice (tenant_id) por tabla (convención 0041: <tabla>_tenant_id_idx)
--   - privilegios de authenticated como en las demás tablas "solo servidor": la RLS (forzada, sin política permisiva) las deja vacías
--   - la purga de una ONG cancelada borra también la historia clínica (hijos antes que padres)
create index clinical_admissions_tenant_id_idx on public.clinical_admissions (tenant_id);
create index clinical_templates_tenant_id_idx on public.clinical_templates (tenant_id);
create index clinical_evolutions_tenant_id_idx on public.clinical_evolutions (tenant_id);
create index clinical_documents_tenant_id_idx on public.clinical_documents (tenant_id);

grant select, insert, update, delete on public.clinical_admissions, public.clinical_templates, public.clinical_evolutions, public.clinical_documents to authenticated;

create or replace function public.purge_tenant_rows(p_tenant uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.tenants%rowtype;
  -- hijos antes que padres (FK); platform_audit_log y platform_alerts no están: se conservan a propósito
  ordered constant text[] := array[
    'clinical_documents', 'clinical_evolutions', 'clinical_admissions', 'clinical_templates', 'messages', 'asociacion_borradores', 'case_events', 'consents', 'lead_events', 'doctor_availability', 'doctor_time_off',
    'purchase_items', 'stock_movements', 'member_payments', 'dispensations', 'reprocann_cases', 'appointments',
    'conversations', 'purchases', 'finance_movements', 'finance_accounts', 'finance_categories', 'supplies', 'suppliers',
    'strains', 'leads', 'members', 'contacts', 'doctors', 'org_documents', 'public_submissions', 'business_settings',
    'profiles', 'password_resets', 'tenant_users', 'login_throttle', 'tenant_branding', 'tenant_counters', 'tenant_domains',
    'tenant_integrations', 'tenant_limits', 'tenant_slug_redirects', 'tenant_usage_daily', 'support_access_grants',
    'support_access_settings'
  ];
  tbl text;
  n bigint;
  uids uuid[];
  result jsonb := '{}'::jsonb;
begin
  select * into t from public.tenants where id = p_tenant for update;
  if not found then
    raise exception 'tenant_not_found' using errcode = 'P0002';
  end if;
  if t.id = '00000000-0000-4000-8000-0000000000ff' or t.slug = '_platform'
     or t.status <> 'cancelled' or t.purged_at is not null or t.purge_after is null or t.purge_after > now() then
    raise exception 'not_purgeable' using detail = 'la ONG tiene que estar cancelada, con el plazo vencido y sin purgar';
  end if;

  -- usuarios de Auth de la ONG (se anotan antes de borrar tenant_users y profiles)
  select coalesce(array_agg(distinct u), '{}') into uids from (
    select auth_user_id as u from public.tenant_users where tenant_id = p_tenant
    union
    select id from public.profiles where tenant_id = p_tenant
  ) x;

  -- un administrador de plataforma que también figura en la ONG no se borra nunca: se aborta (no se saltea en silencio)
  if exists (select 1 from public.platform_admins pa where pa.auth_user_id = any(uids)) then
    raise exception 'purge_admin_user' using detail = 'un administrador de plataforma figura como usuario de la ONG';
  end if;

  perform set_config('app.tenant_purge', 'on', true);
  foreach tbl in array ordered loop
    execute format('delete from public.%I where tenant_id = $1', tbl) using p_tenant;
    get diagnostics n = row_count;
    result := result || jsonb_build_object(tbl, n);
  end loop;
  perform set_config('app.tenant_purge', 'off', true);

  -- filas escritas por otra sesión mientras corría la purga (por ejemplo un mensaje entrante): se vuelven a contar y,
  -- si queda alguna, se aborta SIN marcar purged_at (revierte lo borrado) para poder reintentar
  foreach tbl in array ordered loop
    execute format('select count(*) from public.%I where tenant_id = $1', tbl) into n using p_tenant;
    if n > 0 then
      raise exception 'purge_incomplete' using detail = format('quedaron %s filas en %s: se reintenta', n, tbl);
    end if;
  end loop;

  -- Auth: borrar el usuario no pasa por la guarda del último Presidente porque su perfil ya no existe; así la baja de Auth
  -- queda en la misma transacción (si falla, no se marca purged_at y se reintenta). Los datos propios de Auth
  -- (sesiones, identidades, factores) caen por sus claves foráneas.
  delete from auth.users where id = any(uids);
  get diagnostics n = row_count;
  result := result || jsonb_build_object('auth_users', n);

  update public.tenants set purged_at = now(), updated_at = now() where id = p_tenant;
  return result;
end;
$$;

revoke execute on function public.purge_tenant_rows(uuid) from public, anon, authenticated, tenant_service;
grant execute on function public.purge_tenant_rows(uuid) to service_role;
