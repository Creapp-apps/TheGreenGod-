-- 0026: núcleo de tenancy (Fase 1, Task 2). Tablas de plataforma + funciones base.
-- No agrega tenant_id a tablas existentes (Task 3). tenant_default_fallback queda creada y sin adjuntar.

begin;

-- ---------- Tablas de plataforma (solo service_role / dueño) ----------
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  -- decisión: se permiten guiones dobles en el slug (ej. 'a--b'); solo se exige minúscula/dígito en los extremos
  slug text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$'),
  name text not null,
  legal_name text,
  cuit text,
  status text not null default 'provisioning' check (status in ('provisioning', 'active', 'suspended', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  suspended_at timestamptz,
  cancelled_at timestamptz
);

create table if not exists public.tenant_domains (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id),
  hostname text not null unique check (hostname = lower(hostname)),
  kind text not null check (kind in ('custom', 'platform')),
  verified_at timestamptz,
  is_primary boolean not null default false
);
create unique index if not exists tenant_domains_one_primary on public.tenant_domains (tenant_id) where is_primary;

create table if not exists public.tenant_counters (
  tenant_id uuid not null references public.tenants (id),
  key text not null,
  value bigint not null default 0,
  primary key (tenant_id, key)
);

alter table public.tenants enable row level security;
alter table public.tenants force row level security;
alter table public.tenant_domains enable row level security;
alter table public.tenant_domains force row level security;
alter table public.tenant_counters enable row level security;
alter table public.tenant_counters force row level security;

revoke all on public.tenants, public.tenant_domains, public.tenant_counters from anon, authenticated, public;
grant all on public.tenants, public.tenant_domains, public.tenant_counters to service_role;

insert into public.tenants (id, slug, name, status)
values ('00000000-0000-4000-8000-000000000001', 'the-green-god', 'The Green God', 'active')
on conflict (id) do nothing;

-- ---------- Funciones ----------
create or replace function public.tenant_is_active(p_tenant uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((select t.status = 'active' from public.tenants t where t.id = p_tenant), false)
$$;

-- tenant_service: claim de primer nivel `tenant_id`; cualquier otro rol: app_metadata.tenant_id. Nunca user_metadata.
create or replace function public.current_tenant_id()
returns uuid
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  claims jsonb := auth.jwt();
  raw text;
  tid uuid;
begin
  if claims is null then
    return null;
  end if;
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

create or replace function public.forbid_tenant_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id no se puede modificar';
  end if;
  return new;
end
$$;

-- Id de la única ONG activa (null si hay 0 o más de una). Definer: el invocante no lee `tenants`.
create or replace function public.sole_active_tenant()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select t.id from public.tenants t
  where t.status = 'active' and (select count(*) from public.tenants a where a.status = 'active') = 1
$$;

-- TEMPORAL (se retira en la Fase 3): con una segunda ONG activa deja de aplicar y obliga a resolver el tenant.
create or replace function public.tenant_default_fallback()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  -- definer: corre también para anon/authenticated sin permisos sobre `tenants` ni EXECUTE de las funciones
  if new.tenant_id is null then
    new.tenant_id := public.current_tenant_id();
  end if;
  if new.tenant_id is null then
    new.tenant_id := public.sole_active_tenant();
  end if;
  if new.tenant_id is null then
    raise exception 'tenant_id requerido';
  end if;
  return new;
end
$$;

create or replace function public.next_tenant_counter(p_key text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tid uuid := public.current_tenant_id();
  v bigint;
begin
  if tid is null then
    raise exception 'tenant requerido';
  end if;
  insert into public.tenant_counters as c (tenant_id, key, value)
  values (tid, p_key, 1)
  on conflict (tenant_id, key) do update set value = c.value + 1
  returning c.value into v;
  return v;
end
$$;

-- Ejecución: nunca anon/PUBLIC.
revoke all on function public.tenant_is_active(uuid), public.current_tenant_id(), public.forbid_tenant_change(),
  public.tenant_default_fallback(), public.next_tenant_counter(text), public.sole_active_tenant() from public, anon, authenticated;
grant execute on function public.tenant_is_active(uuid), public.current_tenant_id() to authenticated, service_role;
grant execute on function public.next_tenant_counter(text), public.sole_active_tenant() to authenticated, service_role;

commit;
