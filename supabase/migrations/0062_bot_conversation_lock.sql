-- Lock por conversación para el bot: serializa los webhooks concurrentes de un mismo chat
-- (ráfagas de mensajes) para que cada uno lea el estado que dejó el anterior.
alter table public.conversations
  add column if not exists bot_lock_until timestamptz;
