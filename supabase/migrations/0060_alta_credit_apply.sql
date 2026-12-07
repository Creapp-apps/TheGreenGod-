-- 0060: crédito automático del alta (Incorporación de socios, entrega 2, pieza 1).
--
-- Cuando el alta es descontable, member_onboarding.alta_credit guarda cuánto se le descuenta al socio. Hasta ahora
-- se aplicaba a mano. Desde acá finance_register_member_payment descuenta solo, de la primera expensa y de las
-- siguientes hasta agotarlo:
--   - member_payments.credit_applied: parte de la expensa cubierta con crédito (no pasó por caja).
--   - member_onboarding.alta_credit_used: cuánto del crédito ya se consumió. alta_credit queda como registro de lo acordado.
--   - p_amount es lo que entra a caja. Puede ser 0 solo si el crédito cubre el hueco; entonces no hay movimiento de caja
--     y member_payments.movement_id queda nulo.
--   - crédito aplicado = least(disponible, greatest(expensa - p_amount, 0)), con la expensa de members.fee_amount.
--     Sin expensa cargada o sin crédito, el pago se comporta como en 0058.
--
--   - Los pagos solo se registran por el RPC (security definer): se quita el INSERT directo de `authenticated`. Con
--     movement_id nulo, un insert directo podía marcar una expensa como pagada sin plata y sin consumir crédito.
--
-- Solo suma: el código viejo sigue andando con esta migración aplicada. Reversa: bloque `rollback-0060`.

begin;

alter table public.member_payments
  add column credit_applied numeric(14, 2) not null default 0 check (credit_applied >= 0);

alter table public.member_payments alter column movement_id drop not null;
alter table public.member_payments drop constraint member_payments_amount_check;
alter table public.member_payments
  add constraint member_payments_amount_check check (amount >= 0 and (amount > 0 or credit_applied > 0));

alter table public.member_onboarding
  add column alta_credit_used numeric(14, 2) not null default 0,
  add constraint member_onboarding_credit_used_check check (alta_credit_used >= 0 and alta_credit_used <= alta_credit);

revoke insert on public.member_payments from authenticated;
drop policy "admin_insert_member_payments" on public.member_payments;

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
  v_pay      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_fee      numeric;
  v_new_due  date;
  v_onb      uuid;
  v_avail    numeric := 0;
  v_credit   numeric := 0;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  -- El bloqueo del socio serializa los cobros del mismo socio: el crédito se consume una sola vez.
  select next_due_date, fee_amount into v_due, v_fee from public.members
   where id = p_member_id and tenant_id = v_tenant
   for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  -- Crédito del alta que todavía no se consumió (la incorporación más reciente que lo tenga).
  select id, alta_credit - alta_credit_used into v_onb, v_avail from public.member_onboarding
   where tenant_id = v_tenant and member_id = p_member_id and alta_credit_used < alta_credit
   order by created_at desc limit 1
   for update;
  if found and coalesce(v_fee, 0) > 0 and v_avail > 0 then
    v_credit := round(least(v_avail, greatest(v_fee - p_amount, 0)), 2);
  end if;

  -- Sin plata en caja, el crédito tiene que cubrir algo.
  if p_amount = 0 and v_credit = 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  if p_amount > 0 then
    -- Las ONG nuevas no siembran categorías de Finanzas: se crea la de cuotas si falta (sin ella el insert falla).
    insert into public.finance_categories (tenant_id, name, kind, system)
    values (v_tenant, 'Cuotas de socios', 'ingreso', true)
    on conflict do nothing;
    select id into v_cat from public.finance_categories
     where tenant_id = v_tenant and kind = 'ingreso' and name = 'Cuotas de socios';

    insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
    values (v_tenant, p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
    returning id into v_mov;
  end if;

  insert into public.member_payments (tenant_id, member_id, period, amount, credit_applied, movement_id, paid_on, created_by)
  values (v_tenant, p_member_id, p_period, p_amount, v_credit, v_mov, v_paid_on, auth.uid())
  returning id into v_pay;

  if v_credit > 0 then
    update public.member_onboarding set alta_credit_used = alta_credit_used + v_credit where id = v_onb;
  end if;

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

  return coalesce(v_mov, v_pay);
end;
$$;

commit;
