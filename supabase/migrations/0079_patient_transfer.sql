-- Traslado de pacientes entre médicos (renuncia o baja de un profesional). Aditiva y segura: dos columnas nuevas en members.
--  * delegated_doctor_ids: médicos que delegaron por completo al socio; ya no lo ven (ni Socios, ni Clínica, ni documentos).
--  * transfer_log: historial de traslados [{at, by, by_name, from, from_name, to, to_name}] que ve el médico que lo recibe.
-- La historia clínica ya escrita no cambia de autor: cada evolución sigue mostrando quién la escribió y cuándo.
alter table public.members add column if not exists delegated_doctor_ids uuid[] not null default '{}';
alter table public.members add column if not exists transfer_log jsonb not null default '[]'::jsonb;
create index if not exists members_delegated_doctors_idx on public.members using gin (delegated_doctor_ids);
