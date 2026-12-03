-- 0030 — Funciones de rol, RPC y triggers por ONG (spec §6.2, Task 6).
--
-- Problema: las RPC security definer (advance_case, create_case, requeue_reminders,
-- finance_register_member_payment) corren como el dueño (postgres, con bypassrls) y aceptaban ids del
-- llamador sin mirar la ONG: un presidente de A podía cambiar expedientes/eventos de B. Las funciones de
-- rol leían profiles por auth.uid() sin exigir la ONG del token, y guard_last_presidente contaba
-- presidentes de TODAS las ONG.
--
-- Reglas que aplica esta migración (se parte de la última versión de cada función: 0016, 0021, 0022, 0024, 0025):
--   * La ONG sale SIEMPRE de public.current_tenant_id() (claim del JWT), nunca de un parámetro.
--   * Sin ONG (sin claim, inválida o suspendida) → error 'tenant_requerido' (42501).
--   * Cada id recibido se busca con `id = ... and tenant_id = v_tenant`. Si no aparece → el MISMO error para
--     "no existe" y "es de otra ONG" (no se revela que la fila existe en otra ONG).
--   * Todo insert fija tenant_id = v_tenant explícitamente.
--   * Todas las funciones de public fijan `search_path = public, pg_temp`.
--   * Firmas sin cambios (create or replace): los llamadores de src/ siguen iguales.
--
-- Definer vs invoker:
--   * advance_case / requeue_reminders: siguen definer (el médico no tiene UPDATE sobre case_events y el
--     cambio de estado pasa por el flag app.advance_case que valida guard_medico_case_update).
--   * create_case: sigue definer (mismo comportamiento que hoy para el alta con evento inicial).
--   * finance_register_member_payment: sigue definer (tesorería no tiene UPDATE sobre members).
--   * lead_drawer / finance_transfer / finance_register_purchase: siguen invoker (la RLS ya filtra);
--     igual se valida cada id y se filtra por ONG (defensa doble).
--   * Funciones de rol: siguen definer (las usan las políticas y leen profiles sin depender de su RLS).
--   * Triggers guard_medico_*: siguen definer para no exigir EXECUTE de current_app_role() al rol
--     tenant_service cuando el servidor escribe en appointments/reprocann_cases.
--
-- tenant_service: NO recibe EXECUTE sobre estas RPC ni sobre las funciones de rol. Hoy todas se llaman desde la
-- sesión del staff (createServerClient) y todas exigen un rol de staff vía auth.uid(), que un JWT de
-- tenant_service no tiene. Si algún flujo de servidor las necesitara, se otorga en una migración nueva.

-- ---------------------------------------------------------------- funciones de rol

create or replace function public.current_app_role()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select role from public.profiles
  where id = auth.uid() and active and tenant_id = (select public.current_tenant_id())
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role <> 'paciente'
      and tenant_id = (select public.current_tenant_id())
  )
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role = 'presidente'
      and tenant_id = (select public.current_tenant_id())
  )
$$;

create or replace function public.can_finance()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'tesoreria')
      and tenant_id = (select public.current_tenant_id())
  )
$$;

create or replace function public.can_clinical()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion', 'medico')
      and tenant_id = (select public.current_tenant_id())
  )
$$;

create or replace function public.can_front_office()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion')
      and tenant_id = (select public.current_tenant_id())
  )
$$;

create or replace function public.my_doctor_id()
returns uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select doctor_id from public.profiles
  where id = auth.uid() and active and role = 'medico'
    and tenant_id = (select public.current_tenant_id())
$$;

create or replace function public.is_my_patient(p_contact uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select public.my_doctor_id() is not null and (
    exists (
      select 1 from public.appointments a
      where a.contact_id = p_contact and a.doctor_id = public.my_doctor_id()
        and a.tenant_id = (select public.current_tenant_id())
    )
    or exists (
      select 1 from public.reprocann_cases c
      where c.contact_id = p_contact and c.doctor_id = public.my_doctor_id()
        and c.tenant_id = (select public.current_tenant_id())
    )
  )
$$;

-- ---------------------------------------------------------------- RPC de expedientes (definer)

create or replace function public.advance_case(
  p_case_id uuid,
  p_new_status text,
  p_approved_at date,
  p_expires_at date,
  p_events jsonb,
  p_omit_pending boolean,
  p_from_status text
)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  -- mismo error si no existe o es de otra ONG
  if not exists (select 1 from public.reprocann_cases where id = p_case_id and tenant_id = v_tenant) then
    raise exception 'no_encontrado' using errcode = 'P0002';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases
    where id = p_case_id and tenant_id = v_tenant and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;

  perform set_config('app.advance_case', '1', true);
  update public.reprocann_cases
     set status      = p_new_status,
         approved_at = coalesce(p_approved_at, approved_at),
         expires_at  = coalesce(p_expires_at, expires_at)
   where id = p_case_id and tenant_id = v_tenant and status = p_from_status;

  if not found then
    raise exception 'el expediente cambió de estado';
  end if;

  if p_omit_pending then
    update public.case_events
       set status = 'omitido'
     where case_id = p_case_id and tenant_id = v_tenant and status = 'pendiente';
  end if;

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (tenant_id, case_id, type, from_status, to_status, scheduled_for, message)
    select v_tenant, p_case_id, e->>'type', e->>'from_status', e->>'to_status',
           (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

create or replace function public.create_case(p_case jsonb, p_event jsonb)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant      uuid := public.current_tenant_id();
  v_id          uuid;
  v_contact     uuid := (p_case->>'contact_id')::uuid;
  v_member      uuid := nullif(p_case->>'member_id', '')::uuid;
  v_doctor      uuid := nullif(p_case->>'doctor_id', '')::uuid;
  v_appointment uuid := nullif(p_case->>'appointment_id', '')::uuid;
  v_created_by  uuid := nullif(p_case->>'created_by', '')::uuid;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_front_office() then
    raise exception 'no_autorizado';
  end if;
  -- cada id recibido tiene que ser de la ONG actual; mismo error si no existe o es de otra ONG
  if v_contact is null
     or not exists (select 1 from public.contacts where id = v_contact and tenant_id = v_tenant)
     or (v_member is not null and not exists (select 1 from public.members where id = v_member and tenant_id = v_tenant))
     or (v_doctor is not null and not exists (select 1 from public.doctors where id = v_doctor and tenant_id = v_tenant))
     or (v_appointment is not null and not exists (select 1 from public.appointments where id = v_appointment and tenant_id = v_tenant))
     or (v_created_by is not null and not exists (select 1 from public.profiles where id = v_created_by and tenant_id = v_tenant))
  then
    raise exception 'no_encontrado' using errcode = 'P0002';
  end if;

  insert into public.reprocann_cases (tenant_id, contact_id, status, member_id, doctor_id, appointment_id, notes, created_by)
  values (v_tenant, v_contact, 'nuevo', v_member, v_doctor, v_appointment, p_case->>'notes', v_created_by)
  returning id into v_id;

  insert into public.case_events (tenant_id, case_id, type, from_status, to_status, message)
  values (v_tenant, v_id, 'cambio_estado', null, 'nuevo', p_event->>'message');

  return v_id;
end;
$$;

create or replace function public.requeue_reminders(p_case_id uuid, p_events jsonb)
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  if not exists (select 1 from public.reprocann_cases where id = p_case_id and tenant_id = v_tenant) then
    raise exception 'no_encontrado' using errcode = 'P0002';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases
    where id = p_case_id and tenant_id = v_tenant and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;

  update public.case_events
     set status = 'omitido'
   where case_id = p_case_id and tenant_id = v_tenant
     and type = 'recordatorio_renovacion' and status = 'pendiente';

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (tenant_id, case_id, type, scheduled_for, message)
    select v_tenant, p_case_id, 'recordatorio_renovacion', (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

-- ---------------------------------------------------------------- RPC de finanzas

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
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end
   where id = p_member_id and tenant_id = v_tenant;

  return v_mov;
end;
$$;

create or replace function public.finance_transfer(
  p_from uuid,
  p_to uuid,
  p_amount numeric,
  p_occurred_on date,
  p_description text
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_group  uuid := gen_random_uuid();
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'same_account' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_from and tenant_id = v_tenant)
     or not exists (select 1 from public.finance_accounts where id = p_to and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;

  insert into public.finance_movements (tenant_id, account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (v_tenant, p_from, 'egreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  insert into public.finance_movements (tenant_id, account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (v_tenant, p_to, 'ingreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  return v_group;
end;
$$;

create or replace function public.finance_register_purchase(
  p_supplier uuid,
  p_account uuid,
  p_purchased_on date,
  p_notes text,
  p_items jsonb,
  p_receipt_path text
)
returns uuid
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
  if v_tenant is null then
    raise exception 'tenant_requerido' using errcode = '42501';
  end if;
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'no_items' using errcode = 'P0001';
  end if;

  select round(sum((i->>'quantity')::numeric * (i->>'unit_price')::numeric), 2)
    into v_total
    from jsonb_array_elements(p_items) i;
  if v_total is null or v_total <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  -- cada id recibido tiene que ser de la ONG actual; mismo error si no existe o es de otra ONG
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and tenant_id = v_tenant) then
    raise exception 'supplier_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.finance_accounts where id = p_account and tenant_id = v_tenant) then
    raise exception 'account_not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where not exists (
      select 1 from public.supplies s
      where s.id = nullif(i->>'supply_id', '')::uuid and s.tenant_id = v_tenant
    )
  ) then
    raise exception 'supply_not_found' using errcode = 'P0002';
  end if;

  select id into v_cat from public.finance_categories
   where tenant_id = v_tenant and kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (tenant_id, account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (v_tenant, p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (tenant_id, id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_tenant, v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (tenant_id, purchase_id, supply_id, quantity, unit_price)
    values (v_tenant, v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (tenant_id, supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values (v_tenant, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

-- ---------------------------------------------------------------- lead_drawer (invoker)

create or replace function public.lead_drawer(p_lead_id uuid)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  select case
    when (select public.current_tenant_id()) is null or not public.can_front_office() then null
    else jsonb_build_object(
      'detail', (
        select jsonb_build_object(
          'id', l.id,
          'status', l.status,
          'classification', l.classification,
          'channel_source', l.channel_source,
          'created_at', l.created_at,
          'contact_id', l.contact_id,
          'notes', l.notes,
          'converted_member_id', l.converted_member_id,
          'codigo_vinculacion', l.codigo_vinculacion,
          'numero_tramite', l.numero_tramite,
          'dni', l.dni,
          'edad', l.edad,
          'domicilio', l.domicilio,
          'localidad', l.localidad,
          'provincia', l.provincia,
          'medico_tratante', l.medico_tratante,
          'medico_matricula', l.medico_matricula,
          'diagnostico', l.diagnostico,
          'dj_firma', l.dj_firma,
          'dj_firmada_at', l.dj_firmada_at,
          'dj_version', l.dj_version,
          'contact', case when c.id is not null then
            jsonb_build_object('display_name', c.display_name, 'phone', c.phone, 'email', c.email) end,
          'assignee', case when p.id is not null then
            jsonb_build_object('id', p.id, 'full_name', p.full_name) end,
          'consents', coalesce((
            select jsonb_agg(jsonb_build_object('kind', k.kind, 'accepted_at', k.accepted_at) order by k.accepted_at)
            from public.consents k
            where k.contact_id = l.contact_id and k.tenant_id = l.tenant_id
          ), '[]'::jsonb),
          'events', coalesce((
            select jsonb_agg(jsonb_build_object(
              'kind', e.kind, 'data', e.data, 'created_at', e.created_at,
              'actor', case when a.id is not null then jsonb_build_object('full_name', a.full_name) end
            ) order by e.created_at)
            from public.lead_events e
            left join public.profiles a on a.id = e.actor_id and a.tenant_id = e.tenant_id
            where e.lead_id = l.id and e.tenant_id = l.tenant_id
          ), '[]'::jsonb)
        )
        from public.leads l
        left join public.contacts c on c.id = l.contact_id and c.tenant_id = l.tenant_id
        left join public.profiles p on p.id = l.assigned_to and p.tenant_id = l.tenant_id
        where l.id = p_lead_id and l.tenant_id = (select public.current_tenant_id())
      ),
      'users', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.profiles u
        where u.active and u.role in ('presidente', 'administracion')
          and u.tenant_id = (select public.current_tenant_id())
      ), '[]'::jsonb)
    )
  end;
$$;

-- ---------------------------------------------------------------- triggers

-- El "último presidente" se evalúa por ONG: los presidentes de otra ONG no cuentan.
create or replace function public.guard_last_presidente()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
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

-- current_app_role() ya es por ONG; solo se fija el search_path.
create or replace function public.guard_medico_appointment_update()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if public.current_app_role() = 'medico'
     and (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'no_autorizado: el médico solo puede cambiar el estado del turno';
  end if;
  return new;
end;
$$;

create or replace function public.guard_medico_case_update()
returns trigger
language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if public.current_app_role() = 'medico' then
    if new.contact_id is distinct from old.contact_id
       or new.member_id is distinct from old.member_id
       or new.doctor_id is distinct from old.doctor_id
       or new.appointment_id is distinct from old.appointment_id
       or new.created_by is distinct from old.created_by then
      raise exception 'no_autorizado: el médico no puede reasignar el expediente';
    end if;
    -- El estado solo cambia a través de advance_case (que marca este flag).
    if new.status is distinct from old.status and coalesce(current_setting('app.advance_case', true), '') <> '1' then
      raise exception 'no_autorizado: el estado del expediente se cambia con las acciones del sistema';
    end if;
  end if;
  return new;
end;
$$;

-- No lee nada; solo se fija el search_path (contrato: toda función de public lo fija).
create or replace function public.finance_movements_immutable()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'Los movimientos de caja no se editan ni se borran: cargá un ajuste.'
    using errcode = '42501';
end;
$$;

alter function public.touch_updated_at() set search_path = public, pg_temp;

-- ---------------------------------------------------------------- privilegios
-- create or replace conserva los grants; se reafirma que anon/public no ejecutan nada y que
-- tenant_service no recibe estas funciones (ver encabezado).
revoke all on function
  public.current_app_role(), public.is_staff(), public.is_admin(), public.can_finance(),
  public.can_clinical(), public.can_front_office(), public.my_doctor_id(), public.is_my_patient(uuid),
  public.advance_case(uuid, text, date, date, jsonb, boolean, text), public.create_case(jsonb, jsonb),
  public.requeue_reminders(uuid, jsonb),
  public.finance_register_member_payment(uuid, text, uuid, numeric, date, text),
  public.finance_transfer(uuid, uuid, numeric, date, text),
  public.finance_register_purchase(uuid, uuid, date, text, jsonb, text),
  public.lead_drawer(uuid)
from anon, public, tenant_service;

grant execute on function
  public.current_app_role(), public.is_staff(), public.is_admin(), public.can_finance(),
  public.can_clinical(), public.can_front_office(), public.my_doctor_id(), public.is_my_patient(uuid),
  public.advance_case(uuid, text, date, date, jsonb, boolean, text), public.create_case(jsonb, jsonb),
  public.requeue_reminders(uuid, jsonb),
  public.finance_register_member_payment(uuid, text, uuid, numeric, date, text),
  public.finance_transfer(uuid, uuid, numeric, date, text),
  public.finance_register_purchase(uuid, uuid, date, text, jsonb, text),
  public.lead_drawer(uuid)
to authenticated;
