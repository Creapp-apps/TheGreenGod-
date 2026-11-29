-- Gestión de leads: historial lead_events.
-- Mismo predicado que 0003 (leads): "to authenticated using (true)"; solo staff tiene sesión.
-- La lectura de profiles para asignar ya la provee 0005_business_hours.sql.

create table public.lead_events (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  kind       text not null check (kind in ('asignacion','status','nota')),
  data       jsonb,
  created_at timestamptz not null default now()
);

create index lead_events_lead_created_idx on public.lead_events(lead_id, created_at);

alter table public.lead_events enable row level security;

-- Historial inmutable: sin policies de update/delete (borrado solo por cascade / service_role).
create policy "staff_read_lead_events"   on public.lead_events for select to authenticated using (true);
create policy "staff_insert_lead_events" on public.lead_events for insert to authenticated with check (actor_id = auth.uid());
