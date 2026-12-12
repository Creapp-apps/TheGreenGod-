-- Ficha de historia clínica / solicitud REPROCANN que la persona completa en la web antes de reservar: { v, values, at }.
-- Datos de salud (Ley 25.326): viajan y se guardan solo con el turno; el médico los ve en el detalle del turno.
-- Aditiva y segura: columna nueva nullable; no toca filas existentes.
alter table public.appointments add column if not exists intake jsonb;
