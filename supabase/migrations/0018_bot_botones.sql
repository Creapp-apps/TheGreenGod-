-- Bot de WhatsApp con botones: origen 'whatsapp' en turnos + borradores de asociación.
alter table public.appointments drop constraint appointments_origin_check;
alter table public.appointments
  add constraint appointments_origin_check check (origin in ('staff','web','whatsapp'));

-- Solo service_role accede (RLS activo SIN policies).
create table public.asociacion_borradores (
  id                 uuid primary key default gen_random_uuid(),
  conversation_id    uuid not null unique references public.conversations(id) on delete cascade,
  data               jsonb not null default '{}',
  token_hash         text,
  expires_at         timestamptz,
  used_at            timestamptz,
  links_issued       int not null default 0,
  links_window_start timestamptz,
  created_at         timestamptz not null default now()
);

create index asociacion_borradores_token_idx on public.asociacion_borradores(token_hash);

alter table public.asociacion_borradores enable row level security;
