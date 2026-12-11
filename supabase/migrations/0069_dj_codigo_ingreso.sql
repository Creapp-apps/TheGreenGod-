-- 0069: código de ingreso para el link de firma de la declaración jurada.
--   code_hash: SHA-256 del código (6 dígitos) atado al token; null = el link no pide código (el que manda el bot).
--   code_attempts: intentos fallidos del código; a los 5 el link se anula.
-- Solo suma columnas: asociacion_borradores ya está concedida a tenant_service. Reversa: drop de las dos columnas.
begin;

alter table public.asociacion_borradores
  add column if not exists code_hash text,
  add column if not exists code_attempts int not null default 0;

commit;
