-- 0067: reacciones (👍 ❤️) en la bandeja.
--   reaction_out: la reacción que pone el equipo a un mensaje recibido (la ve la persona en WhatsApp/Instagram).
--   reaction_in: la reacción que pone la persona a un mensaje nuestro (llega por el webhook de Meta).
-- Solo suma columnas; messages ya está concedida a tenant_service a nivel tabla. Reversa: drop de las dos columnas.

begin;

alter table public.messages
  add column if not exists reaction_out text check (reaction_out is null or char_length(reaction_out) <= 16),
  add column if not exists reaction_in text check (reaction_in is null or char_length(reaction_in) <= 16);

commit;
