-- MiONG Fase 5, Task 4: uso y límites por ONG.
--
-- tenant_usage_daily: contadores por ONG, día y métrica. tenant_limits: topes mensuales por ONG (null = sin tope; sin fila
-- = sin tope). Las dos son tablas de PLATAFORMA (solo service_role; ni authenticated, anon ni tenant_service). RLS
-- habilitada y forzada, sin políticas.
--
-- usage_bump(p_tenant, p_metric, p_n): suma p_n al contador del día (huso America/Argentina/Buenos_Aires) en una sola
-- sentencia atómica (insert … on conflict do update) y devuelve el total del mes calendario de esa métrica, el tope que
-- le corresponde (messages_month ↔ messages_out, nlu_month ↔ nlu_calls; messages_in no tiene) y hard_block.
-- Security definer, search_path fijo, ejecutable solo por service_role: el servidor le pasa la ONG que resolvió del pedido.
--
-- p_n tiene que ser ≥ 0 (null o negativo se rechazan); p_n = 0 solo lee los totales sin tocar el contador (el servidor
-- mira el tope antes de actuar y suma después de que la acción ocurrió).
--
-- Reversa: bloque `rollback-0047` en docs/runbooks/tenancy-rollback.md.

begin;

create table public.tenant_usage_daily (
  tenant_id uuid not null references public.tenants (id),
  day date not null,
  metric text not null check (metric in ('messages_in', 'messages_out', 'nlu_calls')),
  value bigint not null default 0,
  primary key (tenant_id, day, metric)
);

create table public.tenant_limits (
  tenant_id uuid primary key references public.tenants (id),
  messages_month bigint check (messages_month is null or messages_month >= 0),
  nlu_month bigint check (nlu_month is null or nlu_month >= 0),
  hard_block boolean not null default false,
  updated_at timestamptz not null default now()
);

create trigger tenant_limits_touch_updated_at before update on public.tenant_limits
  for each row execute function public.touch_updated_at();

create or replace function public.usage_bump(p_tenant uuid, p_metric text, p_n bigint default 1)
returns table (month_total bigint, month_limit bigint, hard_block boolean)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  today constant date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  total bigint;
  lim bigint;
  hb boolean := false;
begin
  if p_n is null or p_n < 0 then
    raise exception 'usage_bump: cantidad inválida' using errcode = 'check_violation';
  end if;
  if p_metric not in ('messages_in', 'messages_out', 'nlu_calls') then
    raise exception 'usage_bump: métrica inválida' using errcode = 'check_violation';
  end if;

  if p_n > 0 then
    insert into public.tenant_usage_daily as u (tenant_id, day, metric, value)
    values (p_tenant, today, p_metric, p_n)
    on conflict (tenant_id, day, metric) do update set value = u.value + excluded.value;
  end if;

  select coalesce(sum(u.value), 0)::bigint into total
  from public.tenant_usage_daily u
  where u.tenant_id = p_tenant and u.metric = p_metric
    and u.day >= date_trunc('month', today)::date and u.day <= today;

  select case p_metric when 'messages_out' then l.messages_month when 'nlu_calls' then l.nlu_month else null end, l.hard_block
  into lim, hb
  from public.tenant_limits l where l.tenant_id = p_tenant;

  return query select total, lim, coalesce(hb, false);
end;
$$;

alter table public.tenant_usage_daily enable row level security;
alter table public.tenant_usage_daily force row level security;
alter table public.tenant_limits enable row level security;
alter table public.tenant_limits force row level security;
revoke all on public.tenant_usage_daily, public.tenant_limits from anon, authenticated, tenant_service, public;
grant all on public.tenant_usage_daily, public.tenant_limits to service_role;
revoke execute on function public.usage_bump(uuid, text, bigint) from public, anon, authenticated, tenant_service;
grant execute on function public.usage_bump(uuid, text, bigint) to service_role;

commit;
