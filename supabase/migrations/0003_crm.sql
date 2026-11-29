-- CRM: contactos (persona unificable cross-canal), leads y consentimientos.
-- Staff autenticado (admin y agente) lee/escribe; webhook/bot entran por service_role.

create table public.contacts (
  id           uuid primary key default gen_random_uuid(),
  display_name text,
  phone        text,
  email        text,
  created_at   timestamptz not null default now()
);

create table public.leads (
  id             uuid primary key default gen_random_uuid(),
  contact_id     uuid references public.contacts(id) on delete set null,
  status         text not null default 'nuevo'
    check (status in ('nuevo','calificando','calificado','handoff','en_seguimiento','fuera','socio')),
  classification text
    check (classification in ('calificado','falta_requisito','fuera','consulta')),
  channel_source text,
  assigned_to    uuid references public.profiles(id) on delete set null,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.consents (
  id           uuid primary key default gen_random_uuid(),
  contact_id   uuid references public.contacts(id) on delete cascade,
  kind         text not null,
  text_version text,
  accepted_at  timestamptz not null default now()
);

create index contacts_phone_idx on public.contacts(phone);
create index contacts_email_idx on public.contacts(email);
create index leads_contact_idx on public.leads(contact_id);
create index leads_status_idx on public.leads(status);
create index leads_assigned_idx on public.leads(assigned_to);
create index consents_contact_idx on public.consents(contact_id);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger leads_touch_updated_at
  before update on public.leads
  for each row execute function public.touch_updated_at();

alter table public.contacts enable row level security;
alter table public.leads    enable row level security;
alter table public.consents enable row level security;

-- Sin policy de DELETE para authenticated: los borrados van por service_role.
create policy "staff_read_contacts"   on public.contacts for select to authenticated using (true);
create policy "staff_insert_contacts" on public.contacts for insert to authenticated with check (true);
create policy "staff_update_contacts" on public.contacts for update to authenticated using (true) with check (true);

create policy "staff_read_leads"   on public.leads for select to authenticated using (true);
create policy "staff_insert_leads" on public.leads for insert to authenticated with check (true);
create policy "staff_update_leads" on public.leads for update to authenticated using (true) with check (true);

create policy "staff_read_consents"   on public.consents for select to authenticated using (true);
create policy "staff_insert_consents" on public.consents for insert to authenticated with check (true);
