-- Declaración Jurada firmada a mano (en pantalla) por el paciente al solicitar la asociación.
-- Se guarda lo firmado como evidencia: el texto exacto que vio, la firma (PNG data URL),
-- la versión del texto, la fecha y un hash SHA-256 de texto + firma.
-- Son datos sensibles: solo se leen en el detalle del lead (nunca en listado ni inbox).

alter table public.leads
  add column if not exists dj_firma      text,
  add column if not exists dj_firmada_at timestamptz,
  add column if not exists dj_version    text,
  add column if not exists dj_texto      text,
  add column if not exists dj_hash       text;
