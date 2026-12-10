-- Chats destacados en la bandeja: el equipo marca los que no pueden perderse de vista
-- (p. ej. a quien se le avisó «estamos aguardando información del personal»). `starred_at` es la fecha de
-- la marca; null = sin destacar. Sin RLS nueva: la tabla ya está aislada por ONG.
alter table public.conversations
  add column if not exists starred_at timestamptz;

create index if not exists conversations_starred_idx
  on public.conversations (tenant_id, starred_at)
  where starred_at is not null;
