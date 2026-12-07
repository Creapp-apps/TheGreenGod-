-- 0058: incorporación de socios (spec docs/superpowers/specs/2026-12-07-incorporacion-socios-design.md, entrega 1).
--
-- Lleva a cada persona desde el formulario web hasta socio activo en cinco pasos:
--   por_contactar → contactada → condiciones_aceptadas → alta_pagada → activa   (o descartada antes de convertir).
--   - member_onboarding: una fila por lead. Se crea sola al insertarse un lead web o de asociación (trigger) si el
--     contacto todavía no es socio. member_id se completa al convertir (paso 3).
--   - members.status suma 'en_alta': socio convertido que todavía no pagó su primera expensa.
--   - Categoría de sistema «Alta de socio» (ingreso) y RPC finance_register_member_alta: movimiento de caja + paso 4.
--   - finance_register_member_payment (de 0030): al registrar la primera expensa de un socio en_alta lo pasa a activo
--     y cierra su onboarding en 'activa'; además crea la categoría «Cuotas de socios» si la ONG no la tiene. El resto
--     del cuerpo queda igual.
--   - quota_usage (de 0049) cuenta también los socios en_alta para el cupo.
--   - Los vencimientos por paso salen del plan de la ONG (business_settings, key incorporacion_plan); sin plan, 2 días.
--
-- RLS habilitada y forzada; tenant_isolation restrictiva (como 0051); tenant_id inmutable.
-- tenant_service: select, insert, update (lo que usa el código), en 0059.
--
-- Solo suma (más el create or replace del RPC de pagos). Reversa: bloque `rollback-0058` en docs/runbooks/tenancy-rollback.md.

begin;

-- ---------- estado en_alta ----------
alter table public.members drop constraint members_status_check;
alter table public.members add constraint members_status_check check (status in ('activo', 'inactivo', 'en_alta'));

-- ---------- tabla ----------
create table public.member_onboarding (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null default public.current_tenant_id() references public.tenants (id) on delete cascade,
  lead_id uuid not null,
  member_id uuid,
  step text not null default 'por_contactar'
    check (step in ('por_contactar', 'contactada', 'condiciones_aceptadas', 'alta_pagada', 'activa', 'descartada')),
  step_changed_at timestamptz not null default now(),
  due_at timestamptz,
  assigned_to uuid,
  terms_accepted_at timestamptz,
  terms_snapshot jsonb,
  alta_amount numeric(14, 2) check (alta_amount is null or alta_amount > 0),
  alta_credit numeric(14, 2) not null default 0 check (alta_credit >= 0),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_onboarding_lead_fk foreign key (tenant_id, lead_id) references public.leads (tenant_id, id) on delete cascade,
  constraint member_onboarding_member_fk foreign key (tenant_id, member_id) references public.members (tenant_id, id) on delete set null (member_id),
  constraint member_onboarding_one_per_lead unique (tenant_id, lead_id)
);
create index member_onboarding_step_idx on public.member_onboarding (tenant_id, step, due_at);
create index member_onboarding_member_idx on public.member_onboarding (tenant_id, member_id) where member_id is not null;

alter table public.member_onboarding enable row level security;
alter table public.member_onboarding force row level security;
create policy tenant_isolation on public.member_onboarding as restrictive for all to public
  using (tenant_id = (select public.current_tenant_id()))
  with check (tenant_id = (select public.current_tenant_id()));
create trigger member_onboarding_tenant_immutable before update of tenant_id on public.member_onboarding
  for each row execute function public.forbid_tenant_change();
create trigger member_onboarding_touch_updated_at before update on public.member_onboarding
  for each row execute function public.touch_updated_at();
revoke all on public.member_onboarding from anon, authenticated, tenant_service, public;
grant all on public.member_onboarding to service_role;

-- Los permisos de tenant_service sobre esta tabla los genera 0059 (scripts/gen-tenant-service-trim.ts).

-- ---------- días de vencimiento por paso (plan de la ONG; sin plan o inválido: 2) ----------
create or replace function public.onboarding_days(p_tenant uuid, p_step text)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select greatest(1, least(30, coalesce(
    nullif(regexp_replace(coalesce((
      select value -> 'vencimientos_dias' ->> p_step
        from public.business_settings
       where tenant_id = p_tenant and key = 'incorporacion_plan'
    ), ''), '[^0-9]', '', 'g'), '')::integer,
    2)))
$$;
revoke all on function public.onboarding_days(uuid, text) from anon, authenticated, tenant_service, public;

-- ---------- trigger: un lead web o de asociación abre su onboarding ----------
create or replace function public.leads_open_onboarding()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.channel_source in ('web', 'asociacion')
     and new.contact_id is not null
     -- quien ya es socio no abre incorporación
     and not exists (select 1 from public.members m where m.tenant_id = new.tenant_id and m.contact_id = new.contact_id)
     -- un segundo formulario de la misma persona no duplica la tarjeta abierta
     and not exists (
       select 1
         from public.member_onboarding o
         join public.leads l on l.tenant_id = o.tenant_id and l.id = o.lead_id
        where o.tenant_id = new.tenant_id and l.contact_id = new.contact_id
          and o.step in ('por_contactar', 'contactada', 'condiciones_aceptadas', 'alta_pagada'))
     -- la reserva de un turno desde la web también crea un lead 'web' (bookAppointmentCore, después del turno):
     -- esa persona pidió una consulta, no asociarse
     and not (
       new.channel_source = 'web'
       and exists (
         select 1 from public.appointments a
          where a.tenant_id = new.tenant_id and a.contact_id = new.contact_id
            and a.created_at >= now() - interval '5 minutes'))
  then
    insert into public.member_onboarding (tenant_id, lead_id, step, due_at)
    values (new.tenant_id, new.id, 'por_contactar',
            now() + make_interval(days => public.onboarding_days(new.tenant_id, 'por_contactar')))
    on conflict (tenant_id, lead_id) do nothing;
  end if;
  return new;
exception when others then
  -- el lead es lo importante: nunca se pierde por un problema del onboarding
  raise warning 'leads_open_onboarding falló para el lead %: %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function public.leads_open_onboarding() from anon, authenticated, tenant_service, public;

create trigger leads_open_onboarding_trg after insert on public.leads
  for each row execute function public.leads_open_onboarding();

-- ---------- cupo de socios: quien está en alta ya ocupa un lugar ----------
-- (0049 contaba solo 'activo': el cupo se podía superar convirtiendo muchos leads y activándolos después con la expensa)
create or replace function public.quota_usage(p_tenant uuid)
returns table (staff bigint, members bigint, storage_bytes bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    (select count(*) from public.profiles p where p.tenant_id = p_tenant and p.active and p.role <> 'paciente'),
    (select count(*) from public.members m where m.tenant_id = p_tenant and m.status in ('activo', 'en_alta')),
    (select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint
       from storage.objects o where o.bucket_id <> 'platform-exports' and starts_with(o.name, p_tenant::text || '/'));
$$;

-- ---------- RPC: pago del alta ----------
create or replace function public.finance_register_member_alta(
  p_member_id uuid,
  p_account uuid,
  p_amount numeric,
  p_paid_on date,
  p_note text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_onb      uuid;
  v_snapshot jsonb;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.members where id = p_member_id and tenant_id = v_tenant) then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  select id, terms_snapshot into v_onb, v_snapshot from public.member_onboarding
   where tenant_id = v_tenant and member_id = p_member_id and step = 'condiciones_aceptadas'
   for update;
  if not found then
    raise exception 'onboarding_not_found' using errcode = 'P0002';
  end if;

  insert into public.finance_categories (tenant_id, name, kind, system)
  values (v_tenant, 'Alta de socio', 'ingreso', true)
  on conflict do nothing;
  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'ingreso' and name = 'Alta de socio';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (v_tenant, p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Alta de socio'), p_member_id, auth.uid())
  returning id into v_mov;

  update public.member_onboarding
     set step = 'alta_pagada',
         step_changed_at = now(),
         due_at = now() + make_interval(days => public.onboarding_days(v_tenant, 'alta_pagada')),
         alta_amount = p_amount,
         alta_credit = case when coalesce(v_snapshot ->> 'alta_descontable', 'false') = 'true' then p_amount else 0 end
   where id = v_onb;

  return v_mov;
end;
$$;

revoke all on function public.finance_register_member_alta(uuid, uuid, numeric, date, text) from anon, public, tenant_service;
grant execute on function public.finance_register_member_alta(uuid, uuid, numeric, date, text) to authenticated;

-- ---------- RPC de pagos de cuota (0030) + activación del socio en_alta ----------
create or replace function public.finance_register_member_payment(
  p_member_id uuid,
  p_period text,
  p_account uuid,
  p_amount numeric,
  p_paid_on date,
  p_note text
)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  select next_due_date into v_due from public.members
   where id = p_member_id and tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  -- Las ONG nuevas no siembran categorías de Finanzas: se crea la de cuotas si falta (sin ella el insert falla).
  insert into public.finance_categories (tenant_id, name, kind, system)
  values (v_tenant, 'Cuotas de socios', 'ingreso', true)
  on conflict do nothing;
  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'ingreso' and name = 'Cuotas de socios';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (v_tenant, p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;

  insert into public.member_payments (tenant_id, member_id, period, amount, movement_id, paid_on, created_by)
  values (v_tenant, p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());

  -- Próximo vencimiento: primer día del mes siguiente al período, conservando el día
  -- del vencimiento actual (tope 28). Solo avanza; cargar un mes viejo no lo retrasa.
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);

  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end,
         status          = case when status = 'en_alta' then 'activo' else status end
   where id = p_member_id and tenant_id = v_tenant;

  -- Primera expensa de un socio en incorporación: se cierra el onboarding.
  update public.member_onboarding
     set step = 'activa', step_changed_at = now(), due_at = null
   where tenant_id = v_tenant and member_id = p_member_id and step in ('condiciones_aceptadas', 'alta_pagada');

  return v_mov;
end;
$$;

commit;
