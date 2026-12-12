-- 0077: registro del enlace de firma de la declaración jurada, para que el equipo vea su estado y su historia.
--   link_issued_at: cuándo se generó el enlace vigente. link_revoked_at: cuándo se lo dio de baja (null = no).
--   link_log: historial acotado de eventos [{ e: 'generado'|'dado_de_baja'|'firmada'|'bloqueado', at, by?, exp? }].
-- Solo suma columnas: asociacion_borradores ya está concedida a tenant_service. Reversa: drop de las tres columnas.
begin;

alter table public.asociacion_borradores
  add column if not exists link_issued_at timestamptz,
  add column if not exists link_revoked_at timestamptz,
  add column if not exists link_log jsonb not null default '[]'::jsonb;

commit;
