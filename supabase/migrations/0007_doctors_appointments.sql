-- Médicos + turnos. Staff autenticado lee/escribe; sin DELETE para authenticated.
create extension if not exists btree_gist;

create table public.doctors (
  id          uuid primary key default gen_random_uuid(),
  full_name   text not null,
  matricula   text,
  refeps      text,
  especialidad text,
  fee_amount  numeric,
  active      boolean not null default true,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.doctor_availability (
  id            uuid primary key default gen_random_uuid(),
  doctor_id     uuid not null references public.doctors(id) on delete cascade,
  weekday       int not null check (weekday between 0 and 6),
  start_time    time not null,
  end_time      time not null,
  slot_minutes  int not null default 20,
  active        boolean not null default true
);
create index doctor_availability_doctor_weekday_idx on public.doctor_availability(doctor_id, weekday);

create table public.doctor_time_off (
  id          uuid primary key default gen_random_uuid(),
  doctor_id   uuid not null references public.doctors(id) on delete cascade,
  date        date not null,
  start_time  time,
  end_time    time,
  reason      text
);
create index doctor_time_off_doctor_date_idx on public.doctor_time_off(doctor_id, date);

create table public.appointments (
  id          uuid primary key default gen_random_uuid(),
  doctor_id   uuid not null references public.doctors(id) on delete restrict,
  contact_id  uuid not null references public.contacts(id),
  lead_id     uuid references public.leads(id) on delete set null,
  member_id   uuid references public.members(id) on delete set null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  status      text not null default 'pendiente_pago'
              check (status in ('pendiente_pago','confirmado','atendido','cancelado','ausente')),
  meeting_url text,
  notes       text,
  fee_amount  numeric,
  created_by  uuid references public.profiles(id),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (ends_at > starts_at),
  -- Anti doble-reserva: sin solapamiento de turnos activos por médico.
  constraint appointments_no_overlap exclude using gist (
    doctor_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status not in ('cancelado','ausente'))
);
create index appointments_doctor_starts_idx on public.appointments(doctor_id, starts_at);
create index appointments_contact_idx on public.appointments(contact_id);
create index appointments_lead_idx on public.appointments(lead_id);
create index appointments_member_idx on public.appointments(member_id);
create index appointments_created_by_idx on public.appointments(created_by);

create trigger doctors_touch_updated_at
  before update on public.doctors
  for each row execute function public.touch_updated_at();
create trigger appointments_touch_updated_at
  before update on public.appointments
  for each row execute function public.touch_updated_at();

alter table public.doctors             enable row level security;
alter table public.doctor_availability enable row level security;
alter table public.doctor_time_off     enable row level security;
alter table public.appointments        enable row level security;

create policy "staff_read_doctors"   on public.doctors for select to authenticated using (true);
create policy "staff_insert_doctors" on public.doctors for insert to authenticated with check (true);
create policy "staff_update_doctors" on public.doctors for update to authenticated using (true) with check (true);

create policy "staff_read_doctor_availability"   on public.doctor_availability for select to authenticated using (true);
create policy "staff_insert_doctor_availability" on public.doctor_availability for insert to authenticated with check (true);
create policy "staff_update_doctor_availability" on public.doctor_availability for update to authenticated using (true) with check (true);

create policy "staff_read_doctor_time_off"   on public.doctor_time_off for select to authenticated using (true);
create policy "staff_insert_doctor_time_off" on public.doctor_time_off for insert to authenticated with check (true);
create policy "staff_update_doctor_time_off" on public.doctor_time_off for update to authenticated using (true) with check (true);

create policy "staff_read_appointments"   on public.appointments for select to authenticated using (true);
create policy "staff_insert_appointments" on public.appointments for insert to authenticated with check (true);
create policy "staff_update_appointments" on public.appointments for update to authenticated using (true) with check (true);
