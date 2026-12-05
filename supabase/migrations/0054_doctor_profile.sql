-- 0054: ficha profesional del médico (datos personales y de matrícula) y su documentación.
--
-- Solo suma columnas a doctors (nacen vacías: el médico las completa desde Configuración).
-- `documents` es una lista jsonb de archivos del bucket privado org-documents (`<ONG>/doctor-docs/<médico>/...`):
-- { id, type, name, path, size, mime, expires_on, uploaded_at }. tenant_service ya tiene select/update sobre doctors (0052).
--
-- Reversa: bloque `rollback-0054` en docs/runbooks/tenancy-rollback.md.
alter table public.doctors
  add column dni text check (dni is null or char_length(dni) <= 20),
  add column cuit text check (cuit is null or char_length(cuit) <= 20),
  add column email text check (email is null or char_length(email) <= 200),
  add column phone text check (phone is null or char_length(phone) <= 40),
  add column birth_date date,
  add column address text check (address is null or char_length(address) <= 300),
  add column city text check (city is null or char_length(city) <= 120),
  add column province text check (province is null or char_length(province) <= 120),
  add column matricula_jurisdiction text check (matricula_jurisdiction is null or char_length(matricula_jurisdiction) <= 120),
  add column university text check (university is null or char_length(university) <= 200),
  add column degree_title text check (degree_title is null or char_length(degree_title) <= 200),
  add column graduation_year smallint check (graduation_year is null or graduation_year between 1930 and 2100),
  add column reprocann_prescriber text check (reprocann_prescriber is null or char_length(reprocann_prescriber) <= 60),
  add column bio text check (bio is null or char_length(bio) <= 2000),
  add column documents jsonb not null default '[]'::jsonb check (jsonb_typeof(documents) = 'array');
