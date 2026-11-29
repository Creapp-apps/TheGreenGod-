-- Socios: ficha del socio vinculada a contacts (identidad/canal viven en contacts).
-- Staff autenticado lee/escribe; sin DELETE para authenticated (va por service_role).

create table public.members (
  id                  uuid primary key default gen_random_uuid(),
  contact_id          uuid not null unique references public.contacts(id),
  first_name          text not null,
  last_name           text not null,
  dni                 text not null,
  birth_date          date,
  address             text,
  province            text,
  status              text not null default 'activo' check (status in ('activo','inactivo')),
  joined_at           date not null default current_date,
  origin              text not null check (origin in ('lead','directa')),
  source_lead_id      uuid references public.leads(id) on delete set null,
  fee_amount          numeric,
  fee_period          text check (fee_period in ('mensual','anual')),
  next_due_date       date,
  last_payment_at     timestamptz,
  cultivation_active  boolean not null default false,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- dni se guarda normalizado (solo dígitos, ver normalizeDni).
create unique index members_dni_uidx on public.members(dni) where dni is not null;
create index members_status_idx on public.members(status);
create index members_source_lead_idx on public.members(source_lead_id);

create trigger members_touch_updated_at
  before update on public.members
  for each row execute function public.touch_updated_at();

alter table public.members enable row level security;

create policy "staff_read_members"   on public.members for select to authenticated using (true);
create policy "staff_insert_members" on public.members for insert to authenticated with check (true);
create policy "staff_update_members" on public.members for update to authenticated using (true) with check (true);

alter table public.leads
  add column converted_member_id uuid references public.members(id) on delete set null;
create index leads_converted_member_idx on public.leads(converted_member_id);
