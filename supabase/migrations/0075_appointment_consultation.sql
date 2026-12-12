-- Consulta clínica que completa la médica durante el turno (asistente por pasos): { v, values, at, done }.
-- Datos de salud (Ley 25.326): se guardan solo con el turno y se vuelcan a la admisión clínica del socio.
-- Aditiva y segura: columna nueva nullable; no toca filas existentes.
alter table public.appointments add column if not exists consultation jsonb;
