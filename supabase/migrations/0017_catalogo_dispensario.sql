-- Catálogo de genéticas (público) y Dispensario (control interno de la ONG).
-- RLS activo en ambas tablas. El borrado y la escritura de imágenes van por service_role.

-- ---------------------------------------------------------------------------
-- Genéticas
-- ---------------------------------------------------------------------------
create table public.strains (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  name        text not null,
  type        text not null check (type in ('indica','sativa','hibrida')),
  description text,
  lineage     text,
  thc_pct     numeric(4,1) check (thc_pct between 0 and 100),
  cbd_pct     numeric(4,1) check (cbd_pct between 0 and 100),
  terpenes    text[] not null default '{}',
  effects     text[] not null default '{}',
  uses        text[] not null default '{}',
  flavors     text[] not null default '{}',
  image_url   text,
  published   boolean not null default false,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index strains_published_sort_idx on public.strains(published, sort_order, name);

create trigger strains_touch_updated_at
  before update on public.strains
  for each row execute function public.touch_updated_at();

alter table public.strains enable row level security;

-- El público (anon) solo ve las genéticas publicadas.
create policy "public_read_published_strains" on public.strains for select to anon using (published);
create policy "staff_read_strains"   on public.strains for select to authenticated using (true);
create policy "staff_insert_strains" on public.strains for insert to authenticated with check (true);
create policy "staff_update_strains" on public.strains for update to authenticated using (true) with check (true);

-- Bucket público para las fotos de las genéticas (escritura solo vía service_role).
insert into storage.buckets (id, name, public)
values ('strain-images', 'strain-images', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Dispensario
-- ---------------------------------------------------------------------------
create sequence public.dispensation_ticket_seq;

create table public.dispensations (
  id            uuid primary key default gen_random_uuid(),
  ticket_number bigint not null unique default nextval('public.dispensation_ticket_seq'),
  member_id     uuid not null references public.members(id) on delete restrict,
  -- Copia del nombre y DNI al momento de la entrega: el comprobante no cambia si se edita el socio.
  member_name   text not null,
  member_dni    text not null,
  strain_id     uuid references public.strains(id) on delete set null,
  strain_name   text not null,
  product       text not null default 'Flor',
  quantity      numeric(8,2) not null check (quantity > 0),
  unit          text not null default 'g' check (unit in ('g','ml','u')),
  notes         text,
  dispensed_at  timestamptz not null default now(),
  dispensed_by  uuid references public.profiles(id),
  voided_at     timestamptz,
  void_reason   text,
  created_at    timestamptz not null default now()
);

create index dispensations_member_idx on public.dispensations(member_id, dispensed_at desc);
create index dispensations_dispensed_at_idx on public.dispensations(dispensed_at desc);
create index dispensations_strain_idx on public.dispensations(strain_id);

alter table public.dispensations enable row level security;

-- Staff lee, registra y anula (update). Sin DELETE: una dispensa no se borra, se anula.
create policy "staff_read_dispensations"   on public.dispensations for select to authenticated using (true);
create policy "staff_insert_dispensations" on public.dispensations for insert to authenticated with check (true);
create policy "staff_update_dispensations" on public.dispensations for update to authenticated using (true) with check (true);

grant usage, select on sequence public.dispensation_ticket_seq to authenticated, service_role;
