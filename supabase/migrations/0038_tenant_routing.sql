-- 0038: ruteo por ONG (Fase 3, Task 2). Slugs válidos, redirecciones de slug y estado de dominios.
--
-- 1) public.is_reserved_slug(text): la misma lista que RESERVED_SLUGS (src/lib/tenant/slugs.ts). Un test
--    (src/lib/tenant/slugs-sql-parity.test.ts) compara las dos listas: si se cambia una, hay que cambiar la otra.
-- 2) tenants_slug_ck reemplaza a tenants_slug_check: formato de §8.4, sin "--" y fuera de la lista reservada.
--    La fila `_platform` (uuid fijo …00ff) sigue siendo la única excepción.
-- 3) Tabla de plataforma tenant_slug_redirects (solo service_role). El trigger tenants_slug_change guarda el
--    slug viejo al cambiarlo, y no deja que otra ONG tome un slug liberado hace menos de 12 meses (slug_reservado).
-- 4) tenant_domains: status, verify_token_hash, dns_records, last_checked_at y updated_at.
--    Regla: verified_at no nulo ⇔ status 'verified' o 'misconfigured'.
-- 5) public.set_primary_domain(uuid): cambia el dominio primario de una ONG en un solo paso (solo service_role).

begin;

-- ---------- 1) Slugs reservados ----------
create or replace function public.is_reserved_slug(p text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p = any (
-- reserved:begin
    array['admin', 'api', 'app', 'www', 'login', 'plataforma', '_next', 'static', 'public', 'assets',
          'auth', 'webhooks', 'cron', 'status', 'soporte', 'miong',
          'recuperar', 'invitacion', 'acceso-denegado', 'ui-mobile', 'portal', 'paciente',
          'consola',
          'asociarme', 'catalogo', 'contacto', 'eliminar-datos', 'guias', 'privacidad', 'terminos', 'turnos', 'landing',
          'mail', 'smtp', 'ftp', 'ns1', 'ns2', 'cdn', 'docs', 'blog', 'help', 'support', 'dev', 'staging', 'test', 'billing']
-- reserved:end
  )
$$;

-- ---------- 2) Check del slug ----------
-- Antes de cambiar el check: toda ONG existente (TGG incluida) tiene que cumplirlo.
do $$
declare
  bad text;
begin
  select string_agg(t.slug, ', ' order by t.slug) into bad
  from public.tenants t
  where t.id <> '00000000-0000-4000-8000-0000000000ff'
    and not (t.slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' and t.slug not like '%--%' and not public.is_reserved_slug(t.slug));
  if bad is not null then
    raise exception '0038: slugs que no cumplen la regla nueva: %', bad;
  end if;
end
$$;

alter table public.tenants drop constraint tenants_slug_check;
alter table public.tenants add constraint tenants_slug_ck check (
  (id = '00000000-0000-4000-8000-0000000000ff' and slug = '_platform')
  or (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$' and slug not like '%--%' and not public.is_reserved_slug(slug))
);

-- ---------- 3) Redirecciones de slug ----------
create table public.tenant_slug_redirects (
  old_slug text primary key,
  tenant_id uuid not null references public.tenants (id),
  created_at timestamptz not null default now()
);
create index tenant_slug_redirects_tenant_id_idx on public.tenant_slug_redirects (tenant_id);

alter table public.tenant_slug_redirects enable row level security;
alter table public.tenant_slug_redirects force row level security;
revoke all on public.tenant_slug_redirects from anon, authenticated, tenant_service, public;
grant all on public.tenant_slug_redirects to service_role;

-- Corre al crear una ONG y al cambiarle el slug. Definer: escribe en tenant_slug_redirects sin que quien
-- cambia el slug tenga permisos sobre esa tabla.
create or replace function public.tenants_slug_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE' and new.slug = old.slug then
    return new;
  end if;
  -- dos cambios a la vez que tocan el mismo slug se ordenan acá. Se bloquea siempre primero el slug menor,
  -- para que dos transacciones no se esperen una a la otra (deadlock).
  if tg_op = 'UPDATE' then
    perform pg_advisory_xact_lock(hashtext('slug:' || least(old.slug, new.slug)));
    perform pg_advisory_xact_lock(hashtext('slug:' || greatest(old.slug, new.slug)));
  else
    perform pg_advisory_xact_lock(hashtext('slug:' || new.slug));
  end if;
  -- un slug que otra ONG dejó hace menos de 12 meses no se reasigna
  if exists (
    select 1 from public.tenant_slug_redirects r
    where r.old_slug = new.slug and r.tenant_id <> new.id and r.created_at > now() - interval '12 months'
  ) then
    raise exception 'slug_reservado' using errcode = 'check_violation';
  end if;
  -- el slug nuevo pasa a estar vivo: deja de ser una redirección (la propia o una vencida de otra ONG)
  delete from public.tenant_slug_redirects where old_slug = new.slug;
  if tg_op = 'UPDATE' then
    insert into public.tenant_slug_redirects (old_slug, tenant_id)
    values (old.slug, new.id)
    on conflict (old_slug) do update set tenant_id = excluded.tenant_id, created_at = now();
  end if;
  return new;
end
$$;

create trigger tenants_slug_change
  before insert or update of slug on public.tenants
  for each row execute function public.tenants_slug_change();

-- ---------- 4) Estado de dominios ----------
alter table public.tenant_domains
  add column status text not null default 'pending' check (status in ('pending', 'verified', 'misconfigured', 'error')),
  add column verify_token_hash text,
  add column dns_records jsonb not null default '[]',
  add column last_checked_at timestamptz,
  add column updated_at timestamptz not null default now();

-- los dominios ya verificados quedan como 'verified' antes de agregar la regla
update public.tenant_domains set status = 'verified' where verified_at is not null;

-- Antes de las reglas nuevas: ningún dominio existente puede romperlas.
do $$
declare
  bad text;
begin
  select string_agg(td.hostname, ', ' order by td.hostname) into bad
  from public.tenant_domains td where td.is_primary and td.verified_at is null;
  if bad is not null then
    raise exception '0038: dominios primarios sin verificar: %', bad;
  end if;
  select string_agg(td.hostname, ', ' order by td.hostname) into bad
  from public.tenant_domains td where td.hostname ~ '[:/\s]' or td.hostname ~ '\.$';
  if bad is not null then
    raise exception '0038: hostnames con puerto, barra, espacio o punto final: %', bad;
  end if;
end
$$;

alter table public.tenant_domains add constraint tenant_domains_verified_status_ck
  check ((verified_at is not null) = (status in ('verified', 'misconfigured')));
-- un dominio sin verificar nunca es el primario (spec §8.6: no activar un dominio sin verificar)
alter table public.tenant_domains add constraint tenant_domains_primary_verified_ck
  check (not is_primary or verified_at is not null);
-- hostname normalizado: sin puerto, sin ruta, sin espacios y sin punto final
alter table public.tenant_domains add constraint tenant_domains_hostname_ck
  check (hostname !~ '[:/\s]' and hostname !~ '\.$');

create trigger tenant_domains_touch_updated_at
  before update on public.tenant_domains
  for each row execute function public.touch_updated_at();

-- ---------- 5) Dominio primario ----------
create or replace function public.set_primary_domain(p_domain_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  tid uuid;
  d record;
begin
  -- Orden de bloqueo fijo: primero la ONG, después el dominio. Así dos llamadas a la vez para la misma ONG
  -- se ordenan en la fila de la ONG y no se bloquean una a la otra (deadlock).
  select td.tenant_id into tid from public.tenant_domains td where td.id = p_domain_id;
  if not found then
    raise exception 'dominio_no_encontrado' using errcode = 'no_data_found';
  end if;
  perform 1 from public.tenants t where t.id = tid for update;
  -- se vuelve a leer el dominio, ya bloqueado: nadie le puede quitar la verificación hasta el final
  select td.tenant_id, td.verified_at into d from public.tenant_domains td where td.id = p_domain_id for update;
  if not found or d.tenant_id is distinct from tid then
    raise exception 'dominio_no_encontrado' using errcode = 'no_data_found';
  end if;
  if d.verified_at is null then
    raise exception 'dominio_no_verificado' using errcode = 'check_violation';
  end if;
  update public.tenant_domains set is_primary = false
  where tenant_id = d.tenant_id and is_primary and id <> p_domain_id;
  update public.tenant_domains set is_primary = true where id = p_domain_id and not is_primary;
end
$$;

-- ---------- Permisos de las funciones ----------
-- is_reserved_slug: la evalúa el check de tenants, que solo escribe service_role (y postgres).
revoke all on function public.is_reserved_slug(text), public.tenants_slug_change(), public.set_primary_domain(uuid)
  from public, anon, authenticated, tenant_service;
grant execute on function public.is_reserved_slug(text), public.set_primary_domain(uuid) to service_role;
revoke all on function public.tenants_slug_change() from service_role;

commit;
