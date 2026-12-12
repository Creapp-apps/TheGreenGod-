-- Comprobante de pago que el paciente adjunta al reservar desde la web: { file, name }.
-- `file` es solo el nombre dentro de payment-proofs/ del bucket org-documents (la ruta completa se arma en el servidor con la ONG).
-- Aditiva y segura: columna nueva nullable; no toca filas existentes.
alter table public.appointments add column if not exists payment_proof jsonb;
