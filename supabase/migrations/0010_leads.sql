-- Gestión de leads: staff lee perfiles (para listar asignables) + historial lead_events.
-- Mismo predicado que 0003 (leads): "to authenticated using (true)"; solo staff tiene sesión.

-- Se suma a las policies de 0002 ("lee el propio", "admin lee todos"); no las reemplaza.
create policy "profiles: staff lee todos" on public.profiles
  for select to authenticated
  using (true);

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
create policy "staff_insert_lead_events" on public.lead_events for insert to authenticated with check (true);
