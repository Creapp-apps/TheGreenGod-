-- Fecha de nacimiento completa de la solicitud de asociación (antes solo se guardaba la edad). Opcional: las solicitudes
-- anteriores no la tienen.
alter table public.leads add column if not exists fecha_nacimiento date;
