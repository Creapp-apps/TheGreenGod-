-- Títulos, diplomas y certificaciones del profesional (lista abierta, como en un perfil profesional).
-- Cada ítem: { id, title, institution, year, file: { path, name, size, mime } | null, created_at }.
-- Aditiva y segura: columna nueva con valor por defecto; no toca filas existentes.
alter table public.doctors add column if not exists credentials jsonb not null default '[]'::jsonb;
