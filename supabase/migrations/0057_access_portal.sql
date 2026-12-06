-- Portal de ingreso con cupo limitado (spec docs/superpowers/specs/2026-12-06-portal-ingreso-design.md, fases 2 y 3).
--
-- access_portal_config: una fila por ONG. `mode` decide qué pasa con el sitio público:
--   off     → sitio abierto, sin portal (default: nada cambia para ninguna ONG existente).
--   open    → portal activo: hay que gastar un ingreso para ver el sitio; quedan cupos hasta `capacity`.
--   paused  → portal activo pero sin ingresos nuevos; quien ya ingresó sigue entrando.
--   locked  → bloqueo temporal: nadie entra al sitio público (ni quien ya ingresó) hasta reabrir.
-- access_entries: un ingreso gastado (seq 1..capacity). Solo se guarda el hash del token del dispositivo y el de la IP.
--
-- Las dos son tablas de PLATAFORMA (solo service_role; ni authenticated, anon ni tenant_service), como tenant_limits:
-- el servidor pasa la ONG ya resuelta del request. RLS habilitada y forzada, sin políticas.
--
-- claim_access(...): atómica. Bloquea la fila de config, devuelve el ingreso ya existente si el dispositivo ya había
-- ingresado, y si no valida modo, tope por IP (3 por día) y cupo, y asigna el menor seq libre. Security definer,
-- search_path fijo, ejecutable solo por service_role. Nunca asigna más de `capacity` ingresos, ni con clics simultáneos.
--
-- Reversa: bloque `rollback-0057` en docs/runbooks/tenancy-rollback.md.

begin;

-- `portal` pasa a ser slug reservado (es la ruta /portal). Misma lista que 0038 (RESERVED_SLUGS) más 'portal'. Una ONG
-- que ya usara ese slug sigue funcionando: el chequeo solo se aplica al crear o cambiar el slug.
create or replace function public.is_reserved_slug(p text)
returns boolean
language sql
immutable
set search_path = public, pg_temp
as $$
  select p = any (
    array['admin', 'api', 'app', 'www', 'login', 'plataforma', '_next', 'static', 'public', 'assets',
          'auth', 'webhooks', 'cron', 'status', 'soporte', 'miong',
          'recuperar', 'invitacion', 'acceso-denegado', 'ui-mobile', 'portal',
          'consola',
          'asociarme', 'catalogo', 'contacto', 'eliminar-datos', 'guias', 'privacidad', 'terminos', 'turnos', 'landing',
          'mail', 'smtp', 'ftp', 'ns1', 'ns2', 'cdn', 'docs', 'blog', 'help', 'support', 'dev', 'staging', 'test', 'billing']
  )
$$;

create table public.access_portal_config (
  tenant_id uuid primary key references public.tenants (id) on delete cascade,
  mode text not null default 'off' check (mode in ('off', 'open', 'paused', 'locked')),
  capacity integer not null default 30 check (capacity between 1 and 500),
  updated_at timestamptz not null default now()
);

create table public.access_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  seq integer not null check (seq >= 1),
  first_name text not null check (char_length(first_name) between 1 and 60),
  last_name text not null check (char_length(last_name) between 1 and 60),
  token_hash text not null check (char_length(token_hash) = 64),
  ip_hash text check (ip_hash is null or char_length(ip_hash) = 64),
  claimed_at timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (tenant_id, token_hash)
);

create index access_entries_ip_idx on public.access_entries (tenant_id, ip_hash, claimed_at);

create trigger access_portal_config_touch_updated_at before update on public.access_portal_config
  for each row execute function public.touch_updated_at();

create or replace function public.claim_access(
  p_tenant uuid, p_first text, p_last text, p_token_hash text, p_ip_hash text
)
returns table (result text, seq integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cfg public.access_portal_config%rowtype;
  existing integer;
  next_seq integer;
  recent integer;
begin
  -- Serializa a todos los que reclaman en esta ONG: sin esto, dos clics simultáneos podrían pasarse del tope.
  select * into cfg from public.access_portal_config c where c.tenant_id = p_tenant for update;
  if not found or cfg.mode = 'off' then
    return query select 'off'::text, null::integer;
    return;
  end if;
  if cfg.mode = 'locked' then
    return query select 'locked'::text, null::integer;
    return;
  end if;

  -- El mismo dispositivo no gasta dos ingresos.
  select e.seq into existing from public.access_entries e where e.tenant_id = p_tenant and e.token_hash = p_token_hash;
  if existing is not null then
    return query select 'ok'::text, existing;
    return;
  end if;

  if cfg.mode = 'paused' then
    return query select 'paused'::text, null::integer;
    return;
  end if;

  if p_ip_hash is not null then
    select count(*) into recent from public.access_entries e
    where e.tenant_id = p_tenant and e.ip_hash = p_ip_hash and e.claimed_at > now() - interval '1 day';
    if recent >= 3 then
      return query select 'ip_limit'::text, null::integer;
      return;
    end if;
  end if;

  select s into next_seq from generate_series(1, cfg.capacity) s
  where not exists (select 1 from public.access_entries e where e.tenant_id = p_tenant and e.seq = s)
  order by s limit 1;
  if next_seq is null then
    return query select 'full'::text, null::integer;
    return;
  end if;

  insert into public.access_entries (tenant_id, seq, first_name, last_name, token_hash, ip_hash)
  values (p_tenant, next_seq, p_first, p_last, p_token_hash, p_ip_hash);
  return query select 'ok'::text, next_seq;
end;
$$;

alter table public.access_portal_config enable row level security;
alter table public.access_portal_config force row level security;
alter table public.access_entries enable row level security;
alter table public.access_entries force row level security;
revoke all on public.access_portal_config, public.access_entries from anon, authenticated, tenant_service, public;
grant all on public.access_portal_config, public.access_entries to service_role;
revoke execute on function public.claim_access(uuid, text, text, text, text) from public, anon, authenticated, tenant_service;
grant execute on function public.claim_access(uuid, text, text, text, text) to service_role;

commit;
