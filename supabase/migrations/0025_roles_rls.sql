-- Roles de la ONG (parte 2: seguridad en la base). Spec: docs/superpowers/specs/2026-12-03-roles-de-la-ong-design.md
--
-- APLICAR SOLO DESPUÉS de 0024 y de comprobar que el sistema funciona con tu cuenta de Presidente.
-- ANTES: respaldo. Aplicar en el SQL Editor de Supabase (una sola transacción: si algo falla, no queda nada a medias).
--
-- Qué hace:
--   * Finanzas (cuentas, movimientos, cuotas, proveedores, insumos, compras y sus funciones): Presidente + Tesorería.
--   * Bandeja (leads, conversaciones, mensajes, consentimientos), Dispensario y Catálogo: Presidente + Administración.
--   * Turnos, horarios, expedientes: Presidente + Administración; el Médico solo lo suyo (su ficha).
--   * Contactos y socios: Presidente + Administración; Tesorería lee; el Médico solo sus pacientes.
--   * Un usuario Paciente o desactivado no lee nada de esto por la API.
--
-- Verificación posterior (entrar con cada rol):
--   Presidente: todo. Tesorería: solo Finanzas y Socios (lectura). Médico: solo su agenda, sus pacientes y sus expedientes.
--
-- REVERSIÓN: volver a crear las políticas originales de 0003-0008, 0010, 0017, 0021 y 0022
-- (las originales usan `using (true)` para staff e `is_admin()` para finanzas).

begin;

-- Funciones nuevas -----------------------------------------------------------------------
create or replace function public.can_front_office()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and active and role in ('presidente', 'administracion')
  )
$$;

-- ¿Este contacto es paciente del médico logueado? (tiene un turno o un expediente con él)
create or replace function public.is_my_patient(p_contact uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.my_doctor_id() is not null and (
    exists (select 1 from public.appointments a where a.contact_id = p_contact and a.doctor_id = public.my_doctor_id())
    or exists (select 1 from public.reprocann_cases c where c.contact_id = p_contact and c.doctor_id = public.my_doctor_id())
  )
$$;

revoke execute on function public.can_front_office(), public.is_my_patient(uuid) from public, anon;
grant execute on function public.can_front_office(), public.is_my_patient(uuid) to authenticated;

-- Políticas por rol ------------------------------------------------------------------------
drop policy if exists "staff_read_contacts" on public.contacts;
create policy "staff_read_contacts" on public.contacts for select to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'tesoreria' and exists (select 1 from public.members m where m.contact_id = contacts.id)) or (public.current_app_role() = 'medico' and public.is_my_patient(id)));
drop policy if exists "staff_insert_contacts" on public.contacts;
create policy "staff_insert_contacts" on public.contacts for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion'));
drop policy if exists "staff_update_contacts" on public.contacts;
create policy "staff_update_contacts" on public.contacts for update to authenticated using (public.current_app_role() in ('presidente', 'administracion')) with check (public.current_app_role() in ('presidente', 'administracion'));

drop policy if exists "staff_read_members" on public.members;
create policy "staff_read_members" on public.members for select to authenticated using (public.current_app_role() in ('presidente', 'administracion') or public.current_app_role() = 'tesoreria' or (public.current_app_role() = 'medico' and public.is_my_patient(contact_id)));
drop policy if exists "staff_insert_members" on public.members;
create policy "staff_insert_members" on public.members for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion'));
drop policy if exists "staff_update_members" on public.members;
create policy "staff_update_members" on public.members for update to authenticated using (public.current_app_role() in ('presidente', 'administracion')) with check (public.current_app_role() in ('presidente', 'administracion'));

drop policy if exists "staff_read_leads" on public.leads;
create policy "staff_read_leads" on public.leads for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_leads" on public.leads;
create policy "staff_insert_leads" on public.leads for insert to authenticated with check (public.can_front_office());
drop policy if exists "staff_update_leads" on public.leads;
create policy "staff_update_leads" on public.leads for update to authenticated using (public.can_front_office()) with check (public.can_front_office());

drop policy if exists "staff_read_consents" on public.consents;
create policy "staff_read_consents" on public.consents for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_consents" on public.consents;
create policy "staff_insert_consents" on public.consents for insert to authenticated with check (public.can_front_office());

drop policy if exists "staff_read_conversations" on public.conversations;
create policy "staff_read_conversations" on public.conversations for select to authenticated using (public.can_front_office());
drop policy if exists "staff_update_conversations" on public.conversations;
create policy "staff_update_conversations" on public.conversations for update to authenticated using (public.can_front_office()) with check (public.can_front_office());

drop policy if exists "staff_read_messages" on public.messages;
create policy "staff_read_messages" on public.messages for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_messages" on public.messages;
create policy "staff_insert_messages" on public.messages for insert to authenticated with check (public.can_front_office());

drop policy if exists "staff_read_lead_events" on public.lead_events;
create policy "staff_read_lead_events" on public.lead_events for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_lead_events" on public.lead_events;
create policy "staff_insert_lead_events" on public.lead_events for insert to authenticated with check (public.can_front_office() and actor_id = auth.uid());

drop policy if exists "staff_read_dispensations" on public.dispensations;
create policy "staff_read_dispensations" on public.dispensations for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_dispensations" on public.dispensations;
create policy "staff_insert_dispensations" on public.dispensations for insert to authenticated with check (public.can_front_office());
drop policy if exists "staff_update_dispensations" on public.dispensations;
create policy "staff_update_dispensations" on public.dispensations for update to authenticated using (public.can_front_office()) with check (public.can_front_office());

drop policy if exists "staff_read_strains" on public.strains;
create policy "staff_read_strains" on public.strains for select to authenticated using (public.can_front_office());
drop policy if exists "staff_insert_strains" on public.strains;
create policy "staff_insert_strains" on public.strains for insert to authenticated with check (public.can_front_office());
drop policy if exists "staff_update_strains" on public.strains;
create policy "staff_update_strains" on public.strains for update to authenticated using (public.can_front_office()) with check (public.can_front_office());

drop policy if exists "staff_read_doctors" on public.doctors;
create policy "staff_read_doctors" on public.doctors for select to authenticated using (public.is_staff());
drop policy if exists "staff_insert_doctors" on public.doctors;
create policy "staff_insert_doctors" on public.doctors for insert to authenticated with check (public.is_admin());
drop policy if exists "staff_update_doctors" on public.doctors;
create policy "staff_update_doctors" on public.doctors for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "staff_read_doctor_availability" on public.doctor_availability;
create policy "staff_read_doctor_availability" on public.doctor_availability for select to authenticated using (public.is_staff());
drop policy if exists "staff_insert_doctor_availability" on public.doctor_availability;
create policy "staff_insert_doctor_availability" on public.doctor_availability for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));
drop policy if exists "staff_update_doctor_availability" on public.doctor_availability;
create policy "staff_update_doctor_availability" on public.doctor_availability for update to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id())) with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));

drop policy if exists "staff_read_doctor_time_off" on public.doctor_time_off;
create policy "staff_read_doctor_time_off" on public.doctor_time_off for select to authenticated using (public.is_staff());
drop policy if exists "staff_insert_doctor_time_off" on public.doctor_time_off;
create policy "staff_insert_doctor_time_off" on public.doctor_time_off for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));
drop policy if exists "staff_update_doctor_time_off" on public.doctor_time_off;
create policy "staff_update_doctor_time_off" on public.doctor_time_off for update to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id())) with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));

drop policy if exists "staff_read_appointments" on public.appointments;
create policy "staff_read_appointments" on public.appointments for select to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));
drop policy if exists "staff_insert_appointments" on public.appointments;
create policy "staff_insert_appointments" on public.appointments for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion'));
drop policy if exists "staff_update_appointments" on public.appointments;
create policy "staff_update_appointments" on public.appointments for update to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id())) with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));

drop policy if exists "staff_read_reprocann_cases" on public.reprocann_cases;
create policy "staff_read_reprocann_cases" on public.reprocann_cases for select to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));
drop policy if exists "staff_insert_reprocann_cases" on public.reprocann_cases;
create policy "staff_insert_reprocann_cases" on public.reprocann_cases for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion'));
drop policy if exists "staff_update_reprocann_cases" on public.reprocann_cases;
create policy "staff_update_reprocann_cases" on public.reprocann_cases for update to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id())) with check (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and doctor_id = public.my_doctor_id()));

drop policy if exists "staff_read_case_events" on public.case_events;
create policy "staff_read_case_events" on public.case_events for select to authenticated using (public.current_app_role() in ('presidente', 'administracion') or (public.current_app_role() = 'medico' and exists (select 1 from public.reprocann_cases c where c.id = case_id and c.doctor_id = public.my_doctor_id())));
drop policy if exists "staff_insert_case_events" on public.case_events;
create policy "staff_insert_case_events" on public.case_events for insert to authenticated with check (public.current_app_role() in ('presidente', 'administracion'));
drop policy if exists "staff_update_case_events" on public.case_events;
create policy "staff_update_case_events" on public.case_events for update to authenticated using (public.current_app_role() in ('presidente', 'administracion')) with check (public.current_app_role() in ('presidente', 'administracion'));

drop policy if exists "staff_read_business_settings" on public.business_settings;
create policy "staff_read_business_settings" on public.business_settings for select to authenticated using (public.is_staff());

drop policy if exists "profiles: staff lee directorio" on public.profiles;
create policy "profiles: staff lee directorio" on public.profiles for select to authenticated using (public.is_staff());
-- Finanzas: Presidente + Tesorería (antes solo is_admin) ---------------------------------------
alter policy "admin_read_finance_categories" on public.finance_categories using (public.can_finance());
alter policy "admin_insert_finance_categories" on public.finance_categories with check (public.can_finance());
alter policy "admin_update_finance_categories" on public.finance_categories using (public.can_finance()) with check (public.can_finance());
alter policy "admin_read_finance_movements" on public.finance_movements using (public.can_finance());
alter policy "admin_insert_finance_movements" on public.finance_movements with check (public.can_finance() and created_by = auth.uid());
alter policy "admin_read_member_payments" on public.member_payments using (public.can_finance());
alter policy "admin_insert_member_payments" on public.member_payments with check (public.can_finance() and created_by = auth.uid());
alter policy "admin_read_suppliers" on public.suppliers using (public.can_finance());
alter policy "admin_insert_suppliers" on public.suppliers with check (public.can_finance());
alter policy "admin_update_suppliers" on public.suppliers using (public.can_finance()) with check (public.can_finance());
alter policy "admin_read_supplies" on public.supplies using (public.can_finance());
alter policy "admin_insert_supplies" on public.supplies with check (public.can_finance());
alter policy "admin_update_supplies" on public.supplies using (public.can_finance()) with check (public.can_finance());
alter policy "admin_read_purchases" on public.purchases using (public.can_finance());
alter policy "admin_insert_purchases" on public.purchases with check (public.can_finance() and created_by = auth.uid());
alter policy "admin_read_purchase_items" on public.purchase_items using (public.can_finance());
alter policy "admin_insert_purchase_items" on public.purchase_items with check (public.can_finance());
alter policy "admin_read_stock_movements" on public.stock_movements using (public.can_finance());
alter policy "admin_insert_stock_movements" on public.stock_movements with check (public.can_finance() and created_by = auth.uid());
alter policy "admin_read_finance_accounts" on public.finance_accounts using (public.can_finance());
alter policy "admin_update_finance_accounts" on public.finance_accounts using (public.can_finance()) with check (public.can_finance());

-- Funciones de finanzas: el chequeo interno pasa de is_admin() a can_finance() -----------------------
create or replace function public.finance_transfer(
  p_from        uuid,
  p_to          uuid,
  p_amount      numeric,
  p_occurred_on date,
  p_description text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_group uuid := gen_random_uuid();
begin
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_from = p_to then
    raise exception 'same_account' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_from, 'egreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  insert into public.finance_movements (account_id, kind, amount, occurred_on, description, transfer_group_id, created_by)
  values (p_to, 'ingreso', p_amount, coalesce(p_occurred_on, current_date), p_description, v_group, auth.uid());

  return v_group;
end;
$$;

create or replace function public.finance_register_member_payment(
  p_member_id uuid,
  p_period    text,
  p_account   uuid,
  p_amount    numeric,
  p_paid_on   date,
  p_note      text
) returns uuid
language plpgsql
-- security definer: Tesorería registra cuotas pero no puede editar socios en general; la función actualiza el
-- vencimiento del socio y su único control de acceso es el can_finance() de abajo.
security definer
set search_path = public, pg_temp
as $$
declare
  v_cat      uuid;
  v_mov      uuid;
  v_paid_on  date := coalesce(p_paid_on, current_date);
  v_due      date;
  v_new_due  date;
begin
  if not public.can_finance() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'invalid_amount' using errcode = 'P0001';
  end if;
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'invalid_period' using errcode = 'P0001';
  end if;

  select id into v_cat from public.finance_categories
   where kind = 'ingreso' and name = 'Cuotas de socios';

  select next_due_date into v_due from public.members where id = p_member_id for update;
  if not found then
    raise exception 'member_not_found' using errcode = 'P0002';
  end if;

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, member_id, created_by)
  values (p_account, 'ingreso', p_amount, v_cat, v_paid_on, coalesce(nullif(p_note, ''), 'Cuota ' || p_period), p_member_id, auth.uid())
  returning id into v_mov;

  insert into public.member_payments (member_id, period, amount, movement_id, paid_on, created_by)
  values (p_member_id, p_period, p_amount, v_mov, v_paid_on, auth.uid());

  -- Próximo vencimiento: primer día del mes siguiente al período, conservando el día
  -- del vencimiento actual (tope 28). Solo avanza; cargar un mes viejo no lo retrasa.
  v_new_due := (to_date(p_period || '-01', 'YYYY-MM-DD') + interval '1 month')::date
               + (least(coalesce(extract(day from v_due)::int, 1), 28) - 1);

  update public.members
     set last_payment_at = greatest(coalesce(last_payment_at, 'epoch'::timestamptz), v_paid_on::timestamptz),
         next_due_date   = case when v_due is null or v_new_due > v_due then v_new_due else v_due end
   where id = p_member_id;

  return v_mov;
end;
$$;

create or replace function public.finance_register_purchase(
  p_supplier     uuid,
  p_account      uuid,
  p_purchased_on date,
  p_notes        text,
  p_items        jsonb,
  p_receipt_path text
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_total    numeric(14,2);
  v_cat      uuid;
  v_mov      uuid;
  v_purchase uuid := gen_random_uuid();
  v_date     date := coalesce(p_purchased_on, current_date);
  v_item     jsonb;
begin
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

  select id into v_cat from public.finance_categories where kind = 'egreso' and name = 'Insumos';

  insert into public.finance_movements (account_id, kind, amount, category_id, occurred_on, description, created_by)
  values (p_account, 'egreso', v_total, v_cat, v_date, coalesce(nullif(p_notes, ''), 'Compra de insumos'), auth.uid())
  returning id into v_mov;

  insert into public.purchases (id, supplier_id, account_id, purchased_on, total, notes, receipt_path, movement_id, created_by)
  values (v_purchase, p_supplier, p_account, v_date, v_total, nullif(p_notes, ''), p_receipt_path, v_mov, auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.purchase_items (purchase_id, supply_id, quantity, unit_price)
    values (v_purchase, (v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric);

    insert into public.stock_movements (supply_id, quantity, reason, note, occurred_on, purchase_id, created_by)
    values ((v_item->>'supply_id')::uuid, (v_item->>'quantity')::numeric, 'compra', null, v_date, v_purchase, auth.uid());
  end loop;

  return v_purchase;
end;
$$;

-- RPC de expedientes (security definer): ahora validan el rol; el Médico solo opera sobre sus expedientes ----
create or replace function public.advance_case(
  p_case_id uuid,
  p_new_status text,
  p_approved_at date,
  p_expires_at date,
  p_events jsonb,
  p_omit_pending boolean,
  p_from_status text
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases where id = p_case_id and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;
  perform set_config('app.advance_case', '1', true);
  update public.reprocann_cases
     set status      = p_new_status,
         approved_at = coalesce(p_approved_at, approved_at),
         expires_at  = coalesce(p_expires_at, expires_at)
   where id = p_case_id and status = p_from_status;

  if not found then
    raise exception 'expediente % no existe o cambió de estado', p_case_id;
  end if;

  if p_omit_pending then
    update public.case_events
       set status = 'omitido'
     where case_id = p_case_id and status = 'pendiente';
  end if;

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (case_id, type, from_status, to_status, scheduled_for, message)
    select p_case_id, e->>'type', e->>'from_status', e->>'to_status',
           (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

create or replace function public.create_case(p_case jsonb, p_event jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if not public.can_front_office() then
    raise exception 'no_autorizado';
  end if;
  insert into public.reprocann_cases (contact_id, status, member_id, doctor_id, appointment_id, notes, created_by)
  values (
    (p_case->>'contact_id')::uuid,
    'nuevo',
    nullif(p_case->>'member_id', '')::uuid,
    nullif(p_case->>'doctor_id', '')::uuid,
    nullif(p_case->>'appointment_id', '')::uuid,
    p_case->>'notes',
    nullif(p_case->>'created_by', '')::uuid
  )
  returning id into v_id;

  insert into public.case_events (case_id, type, from_status, to_status, message)
  values (v_id, 'cambio_estado', null, 'nuevo', p_event->>'message');

  return v_id;
end;
$$;

create or replace function public.requeue_reminders(p_case_id uuid, p_events jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.can_clinical() then
    raise exception 'no_autorizado';
  end if;
  if public.current_app_role() = 'medico' and not exists (
    select 1 from public.reprocann_cases where id = p_case_id and doctor_id = public.my_doctor_id()
  ) then
    raise exception 'no_autorizado';
  end if;
  update public.case_events
     set status = 'omitido'
   where case_id = p_case_id and type = 'recordatorio_renovacion' and status = 'pendiente';

  if p_events is not null and jsonb_typeof(p_events) = 'array' then
    insert into public.case_events (case_id, type, scheduled_for, message)
    select p_case_id, 'recordatorio_renovacion', (e->>'scheduled_for')::date, e->>'message'
      from jsonb_array_elements(p_events) as e;
  end if;
end;
$$;

-- lead_drawer: solo Presidente/Administración, y la lista de asignables excluye a médicos, tesorería, pacientes e inactivos ----
create or replace function public.lead_drawer(p_lead_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select case
    when not public.can_front_office() then null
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
            from public.consents k where k.contact_id = l.contact_id
          ), '[]'::jsonb),
          'events', coalesce((
            select jsonb_agg(jsonb_build_object(
              'kind', e.kind, 'data', e.data, 'created_at', e.created_at,
              'actor', case when a.id is not null then jsonb_build_object('full_name', a.full_name) end
            ) order by e.created_at)
            from public.lead_events e left join public.profiles a on a.id = e.actor_id
            where e.lead_id = l.id
          ), '[]'::jsonb)
        )
        from public.leads l
        left join public.contacts c on c.id = l.contact_id
        left join public.profiles p on p.id = l.assigned_to
        where l.id = p_lead_id
      ),
      'users', coalesce((
        select jsonb_agg(jsonb_build_object('id', u.id, 'full_name', u.full_name) order by u.full_name)
        from public.profiles u
        where u.active and u.role in ('presidente', 'administracion')
      ), '[]'::jsonb)
    )
  end;
$$;

-- Candados de columnas para el Médico (la política limita FILAS; esto limita QUÉ puede cambiar) ----------------------
-- Sin esto, un Médico podría reapuntar el contact_id de su turno o expediente a cualquier contacto (y así "ser su médico")
-- o editar el estado de un expediente por fuera de la máquina de estados.
create or replace function public.guard_medico_appointment_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if public.current_app_role() = 'medico'
     and (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'no_autorizado: el médico solo puede cambiar el estado del turno';
  end if;
  return new;
end;
$$;

drop trigger if exists appointments_guard_medico on public.appointments;
create trigger appointments_guard_medico
  before update on public.appointments
  for each row execute function public.guard_medico_appointment_update();

create or replace function public.guard_medico_case_update()
returns trigger
language plpgsql security definer set search_path = public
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

drop trigger if exists reprocann_cases_guard_medico on public.reprocann_cases;
create trigger reprocann_cases_guard_medico
  before update on public.reprocann_cases
  for each row execute function public.guard_medico_case_update();

-- Carrera entre dos Presidentes que se degradan a la vez: se serializa con un lock de transacción ----------------------
create or replace function public.guard_last_presidente()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if old.role = 'presidente' and old.active
     and (tg_op = 'DELETE' or new.role <> 'presidente' or not new.active) then
    perform pg_advisory_xact_lock(hashtext('guard_last_presidente'));
    if not exists (
      select 1 from public.profiles
      where role = 'presidente' and active and id <> old.id
    ) then
      raise exception 'ultimo_presidente';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

commit;
