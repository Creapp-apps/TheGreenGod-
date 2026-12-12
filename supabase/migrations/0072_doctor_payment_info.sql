-- Datos de cobro del profesional (alias, CBU, titular, CUIT…): se muestran al paciente como primer paso del trámite
-- para señar su turno. Objeto { holder, cuit, bank, account_type, account_number, cbu, alias, note } o null.
-- Aditiva y segura: columna nueva nullable; no toca filas existentes.
alter table public.doctors add column if not exists payment_info jsonb;
