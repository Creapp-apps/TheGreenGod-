-- Web pública: origen de turnos + tabla de rate-limit anti-abuso.
alter table public.appointments
  add column origin text not null default 'staff' check (origin in ('staff','web'));

-- kind válidos: 'lead' (formulario de contacto), 'booking' (reserva pública).
-- Solo service_role accede (RLS activo SIN policies: anon/authenticated no ven nada).
create table public.public_submissions (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null,
  ip_hash       text,
  identity_hash text,
  created_at    timestamptz not null default now()
);

create index public_submissions_kind_created_idx
  on public.public_submissions (kind, created_at);

alter table public.public_submissions enable row level security;

-- Defensa en profundidad: además de RLS sin policies, sin grants para roles públicos.
revoke all on public.public_submissions from anon, authenticated;
