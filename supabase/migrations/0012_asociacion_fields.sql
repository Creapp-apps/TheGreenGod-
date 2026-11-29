-- Campos de la solicitud de asociación (Camino A: socio con REPROCANN activo).
-- El lead se crea con channel_source='asociacion' y estos datos quedan visibles
-- en el detalle de lead del admin. Las policies RLS de leads (0003) ya cubren
-- columnas nuevas; los grants de 0011 aplican a la tabla.

alter table public.leads
  add column codigo_vinculacion text,
  add column numero_tramite     text,
  add column dni                text,
  add column edad               int;
