-- 0068: «No disponible temporalmente» por genética. La decide el admin; la genética sigue publicada en el catálogo
-- (con la marca) y el bot la informa así. Solo suma una columna: strains ya está concedida a tenant_service.
-- Reversa: drop de la columna.
begin;

alter table public.strains
  add column if not exists unavailable boolean not null default false;

commit;
