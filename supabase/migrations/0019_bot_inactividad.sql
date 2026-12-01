-- Inactividad del bot: desde cuándo espera respuesta del usuario y cuándo se le avisó.
alter table public.conversations
  add column if not exists bot_waiting_since timestamptz,
  add column if not exists bot_nudged_at timestamptz;

create index if not exists conversations_bot_waiting_idx
  on public.conversations(bot_waiting_since)
  where bot_waiting_since is not null;
