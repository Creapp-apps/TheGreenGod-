-- Expedientes REPROCANN. Staff autenticado lee/escribe; sin DELETE para authenticated.
create table public.reprocann_cases (
  id                 uuid primary key default gen_random_uuid(),
  contact_id         uuid not null references public.contacts(id),
  member_id          uuid references public.members(id),
  doctor_id          uuid references public.doctors(id) on delete set null,
  appointment_id     uuid references public.appointments(id) on delete set null,
  status             text not null default 'nuevo'
                     check (status in ('nuevo','datos_mi_argentina','vinculacion','consulta','cargado','consentimiento','en_evaluacion','aprobado','vencido','rechazado')),
  codigo_vinculacion text,
  submitted_at       timestamptz,
  approved_at        date,
  expires_at         date,
  credential_url     text,
  rejection_reason   text,
  notes              text,
  created_by         uuid references public.profiles(id),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Un expediente activo por contacto.
create unique index reprocann_cases_one_active on public.reprocann_cases(contact_id)
  where status not in ('vencido','rechazado');
create index reprocann_cases_member_idx on public.reprocann_cases(member_id);
create index reprocann_cases_doctor_idx on public.reprocann_cases(doctor_id);
create index reprocann_cases_appointment_idx on public.reprocann_cases(appointment_id);
create index reprocann_cases_created_by_idx on public.reprocann_cases(created_by);
create index reprocann_cases_status_idx on public.reprocann_cases(status);
create index reprocann_cases_expires_at_idx on public.reprocann_cases(expires_at);

create table public.case_events (
  id            uuid primary key default gen_random_uuid(),
  case_id       uuid not null references public.reprocann_cases(id) on delete cascade,
  type          text not null check (type in ('cambio_estado','recordatorio_renovacion')),
  from_status   text,
  to_status     text,
  scheduled_for date,
  channel       text,
  message       text,
  status        text not null default 'pendiente' check (status in ('pendiente','enviado','omitido')),
  created_at    timestamptz not null default now()
);
create index case_events_case_idx on public.case_events(case_id);
create index case_events_status_scheduled_idx on public.case_events(status, scheduled_for);

create trigger reprocann_cases_touch_updated_at
  before update on public.reprocann_cases
  for each row execute function public.touch_updated_at();

alter table public.reprocann_cases enable row level security;
alter table public.case_events     enable row level security;

create policy "staff_read_reprocann_cases"   on public.reprocann_cases for select to authenticated using (true);
create policy "staff_insert_reprocann_cases" on public.reprocann_cases for insert to authenticated with check (true);
create policy "staff_update_reprocann_cases" on public.reprocann_cases for update to authenticated using (true) with check (true);

create policy "staff_read_case_events"   on public.case_events for select to authenticated using (true);
create policy "staff_insert_case_events" on public.case_events for insert to authenticated with check (true);
create policy "staff_update_case_events" on public.case_events for update to authenticated using (true) with check (true);

-- Avance de estado transaccional: update estado -> omitir pendientes -> insertar eventos.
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

revoke execute on function public.advance_case(uuid,text,date,date,jsonb,boolean,text) from public, anon;
grant execute on function public.advance_case(uuid, text, date, date, jsonb, boolean, text) to authenticated;

-- Alta transaccional: expediente + evento inicial. El 23505 del único parcial se propaga.
create or replace function public.create_case(p_case jsonb, p_event jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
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

revoke execute on function public.create_case(jsonb, jsonb) from public, anon;
grant execute on function public.create_case(jsonb, jsonb) to authenticated;

-- Re-encolado de recordatorios: omite pendientes + inserta nuevos, en una transacción.
create or replace function public.requeue_reminders(p_case_id uuid, p_events jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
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

revoke execute on function public.requeue_reminders(uuid, jsonb) from public, anon;
grant execute on function public.requeue_reminders(uuid, jsonb) to authenticated;
