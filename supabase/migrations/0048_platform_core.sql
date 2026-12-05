-- MiONG Fase 6, Task 1: núcleo de la plataforma del superadmin.
--
-- Tablas de PLATAFORMA (como tenant_integrations, 0046): solo service_role. Ni authenticated, ni anon ni tenant_service
-- tienen acceso. RLS habilitada y forzada, sin políticas.
--   - plans: planes con topes mensuales (null = sin tope). tenants.plan_id los asigna; TGG queda en 'Piloto' (sin topes).
--   - platform_audit_log: registro de auditoría de SOLO AGREGADO. Un trigger rechaza UPDATE, DELETE y TRUNCATE incluso
--     para service_role y postgres. tenant_id es dato, sin FK: el registro sobrevive a la ONG. meta no lleva PII ni secretos.
--   - platform_alerts: alertas persistentes con deduplicación por dedupe_key mientras estén abiertas (sin FK a tenants).
--   - support_access_settings / support_access_grants: acceso de soporte a una ONG, apagado por defecto, con vencimiento
--     de hasta 60 minutos por concesión.
--
-- set_tenant_status(p_tenant, p_to, p_reason, p_retention_days): única vía para cambiar el estado de una ONG. Security
-- definer, search_path fijo, solo service_role. Transiciones válidas:
--   provisioning -> active | active -> suspended | suspended -> active | active|suspended -> cancelled (fija cancelled_at y
--   purge_after = now() + p_retention_days) | cancelled -> active|suspended mientras purge_after no venció y la ONG no fue
--   purgada (limpia cancelled_at y purge_after). Cualquier otra lanza `invalid_transition`; nunca opera sobre _platform.
--
-- purge_tenant_rows(p_tenant): borra las filas de TODAS las tablas con tenant_id (salvo platform_audit_log y
-- platform_alerts, que se conservan) en orden de dependencias, y devuelve los conteos por tabla. Exige status 'cancelled',
-- purge_after vencido y purged_at nulo. NO borra la fila de tenants (queda 'cancelled' con purged_at, para conservar el slug
-- reservado). Marca app.tenant_purge = 'on' (local a la transacción): guard_last_presidente y los triggers de inmutabilidad de
-- finanzas lo respetan solo en la purga. Un test (platform-core.db.test.ts) falla si aparece una tabla con tenant_id que la
-- purga no maneja.
--
-- Bucket privado platform-exports (exportaciones de plataforma): sin políticas para roles de la ONG; solo service_role.
--
-- Reversa: bloque `rollback-0048` en docs/runbooks/tenancy-rollback.md.

begin;

-- ---------------------------------------------------------------- planes
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) > 0),
  messages_month bigint check (messages_month is null or messages_month >= 0),
  nlu_month bigint check (nlu_month is null or nlu_month >= 0),
  hard_block boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger plans_touch_updated_at before update on public.plans
  for each row execute function public.touch_updated_at();

insert into public.plans (name) values ('Piloto');

alter table public.tenants
  add column plan_id uuid references public.plans (id),
  add column purge_after timestamptz,
  add column purged_at timestamptz,
  add column status_reason text;

update public.tenants set plan_id = (select id from public.plans where name = 'Piloto')
where id = '00000000-0000-4000-8000-000000000001';

-- ---------------------------------------------------------------- auditoría (solo agregado)
create table public.platform_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  tenant_id uuid,
  action text not null check (length(btrim(action)) > 0),
  reason text,
  ip text,
  meta jsonb not null default '{}'
);
create index platform_audit_log_tenant_idx on public.platform_audit_log (tenant_id, at desc);
create index platform_audit_log_at_idx on public.platform_audit_log (at desc);

create function public.platform_audit_log_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'platform_audit_log es de solo agregado: no admite %', tg_op using errcode = '42501';
end;
$$;
revoke execute on function public.platform_audit_log_append_only() from public, anon, authenticated, tenant_service;

create trigger platform_audit_log_no_change before update or delete on public.platform_audit_log
  for each row execute function public.platform_audit_log_append_only();
create trigger platform_audit_log_no_truncate before truncate on public.platform_audit_log
  for each statement execute function public.platform_audit_log_append_only();

-- ---------------------------------------------------------------- alertas persistentes
create table public.platform_alerts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tenant_id uuid,
  kind text not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  dedupe_key text,
  count int not null default 1 check (count >= 1),
  last_at timestamptz not null default now(),
  resolved_at timestamptz,
  meta jsonb not null default '{}'
);
create unique index platform_alerts_open_dedupe_key on public.platform_alerts (dedupe_key) where resolved_at is null;
create index platform_alerts_open_idx on public.platform_alerts (at desc) where resolved_at is null;

-- ---------------------------------------------------------------- acceso de soporte
create table public.support_access_settings (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table public.support_access_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  admin_id uuid not null,
  reason text not null,
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint support_access_grants_expiry_ck check (expires_at > granted_at and expires_at <= granted_at + interval '60 minutes')
);
create index support_access_grants_tenant_idx on public.support_access_grants (tenant_id, expires_at desc);

-- ---------------------------------------------------------------- permisos y RLS de las tablas nuevas
alter table public.plans enable row level security;
alter table public.plans force row level security;
alter table public.platform_audit_log enable row level security;
alter table public.platform_audit_log force row level security;
alter table public.platform_alerts enable row level security;
alter table public.platform_alerts force row level security;
alter table public.support_access_settings enable row level security;
alter table public.support_access_settings force row level security;
alter table public.support_access_grants enable row level security;
alter table public.support_access_grants force row level security;
revoke all on public.plans, public.platform_audit_log, public.platform_alerts, public.support_access_settings, public.support_access_grants
  from anon, authenticated, tenant_service, public;
grant all on public.plans, public.platform_alerts, public.support_access_settings, public.support_access_grants to service_role;
-- el registro de auditoría es de solo agregado: service_role solo lee e inserta (sin UPDATE, DELETE, TRUNCATE ni TRIGGER)
-- (los privilegios por defecto de Supabase ya le dieron todo a service_role: se quitan antes de otorgar)
revoke all on public.platform_audit_log from service_role;
grant select, insert on public.platform_audit_log to service_role;

-- ---------------------------------------------------------------- transición de estado de la ONG
create function public.set_tenant_status(p_tenant uuid, p_to text, p_reason text, p_retention_days int default 90)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.tenants%rowtype;
  now_ts constant timestamptz := now();
begin
  if p_retention_days is null or p_retention_days < 0 then
    raise exception 'invalid_transition' using detail = 'retención inválida';
  end if;
  select * into t from public.tenants where id = p_tenant for update;
  if not found then
    raise exception 'tenant_not_found' using errcode = 'P0002';
  end if;
  if t.id = '00000000-0000-4000-8000-0000000000ff' or t.slug = '_platform' then
    raise exception 'invalid_transition' using detail = 'la ONG _platform no cambia de estado';
  end if;

  if t.status = 'provisioning' and p_to = 'active' then
    update public.tenants set status = 'active', status_reason = p_reason, updated_at = now_ts where id = t.id;
  elsif t.status = 'active' and p_to = 'suspended' then
    update public.tenants set status = 'suspended', suspended_at = now_ts, status_reason = p_reason, updated_at = now_ts where id = t.id;
  elsif t.status = 'suspended' and p_to = 'active' then
    update public.tenants set status = 'active', suspended_at = null, status_reason = p_reason, updated_at = now_ts where id = t.id;
  elsif t.status in ('active', 'suspended') and p_to = 'cancelled' then
    update public.tenants
    set status = 'cancelled', cancelled_at = now_ts, purge_after = now_ts + make_interval(days => p_retention_days),
        status_reason = p_reason, updated_at = now_ts
    where id = t.id;
  elsif t.status = 'cancelled' and p_to in ('active', 'suspended') then
    if t.purged_at is not null or t.purge_after is null or t.purge_after <= now_ts then
      raise exception 'invalid_transition' using detail = 'la ONG cancelada ya venció el plazo de retención o fue purgada';
    end if;
    update public.tenants
    set status = p_to, cancelled_at = null, purge_after = null,
        suspended_at = case when p_to = 'suspended' then now_ts else null end,
        status_reason = p_reason, updated_at = now_ts
    where id = t.id;
  else
    raise exception 'invalid_transition' using detail = format('%s -> %s', t.status, coalesce(p_to, 'null'));
  end if;
end;
$$;

-- ---------------------------------------------------------------- guardas que respetan la purga
-- guard_last_presidente: igual a 0030, más la salida por app.tenant_purge (solo purge_tenant_rows lo prende).
create or replace function public.guard_last_presidente()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  -- la salida vale solo para DELETE, con el flag de la purga y con la ONG cancelada y vencida (no alcanza con el flag)
  if tg_op = 'DELETE' and current_setting('app.tenant_purge', true) = 'on'
     and exists (
       select 1 from public.tenants
       where id = old.tenant_id and status = 'cancelled' and purge_after <= now()
     ) then
    return old;
  end if;
  if old.role = 'presidente' and old.active
     and (tg_op = 'DELETE' or new.role <> 'presidente' or not new.active) then
    -- un candado por ONG: dos bajas simultáneas en la misma ONG no pueden dejarla sin presidente
    perform pg_advisory_xact_lock(hashtext('guard_last_presidente:' || old.tenant_id::text));
    if not exists (
      select 1 from public.profiles
      where tenant_id = old.tenant_id and role = 'presidente' and active and id <> old.id
    ) then
      raise exception 'ultimo_presidente';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Inmutabilidad de finanzas, stock y compras: el DELETE de la purga pasa solo si lo ejecuta `postgres` (el dueño de
-- purge_tenant_rows, security definer: ni service_role ni un rol de la ONG), con el flag prendido y con la ONG de la fila
-- cancelada y con el plazo vencido.
create or replace function public.finance_movements_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.tenant_purge', true) = 'on'
     and current_user = 'postgres'
     and exists (
       select 1 from public.tenants
       where id = old.tenant_id and status = 'cancelled' and purge_after <= now()
     ) then
    return old;
  end if;
  raise exception 'Los movimientos de caja no se editan ni se borran: cargá un ajuste.'
    using errcode = '42501';
end;
$$;

-- ---------------------------------------------------------------- purga
create function public.purge_tenant_rows(p_tenant uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t public.tenants%rowtype;
  -- hijos antes que padres (FK); platform_audit_log y platform_alerts no están: se conservan a propósito
  ordered constant text[] := array[
    'messages', 'asociacion_borradores', 'case_events', 'consents', 'lead_events', 'doctor_availability', 'doctor_time_off',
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

revoke execute on function public.set_tenant_status(uuid, text, text, int) from public, anon, authenticated, tenant_service;
grant execute on function public.set_tenant_status(uuid, text, text, int) to service_role;
revoke execute on function public.purge_tenant_rows(uuid) from public, anon, authenticated, tenant_service;
grant execute on function public.purge_tenant_rows(uuid) to service_role;

-- ---------------------------------------------------------------- rotación del cron de inactividad
-- Última corrida del cron de inactividad por integración: con más ONG que presupuesto de tiempo, cada corrida arranca por
-- las que hace más que no se procesan (nulos primero) y no hay ONG postergada para siempre. Aparte de last_polled_at,
-- que usa instagram-sync: los dos crons rotan de forma independiente.
alter table public.tenant_integrations add column if not exists last_inactivity_run_at timestamptz;

-- ---------------------------------------------------------------- bucket privado de exportaciones
-- Sin políticas en storage.objects para ningún rol de la ONG: solo service_role (que no pasa por RLS) lo usa.
insert into storage.buckets (id, name, public) values ('platform-exports', 'platform-exports', false)
on conflict (id) do nothing;

commit;
