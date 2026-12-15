-- 0092: revisión automática (solo una marca para administración) del comprobante de pago de un pedido.
-- Aditiva y nula por defecto: los pedidos existentes quedan sin marca.
alter table public.patient_orders add column if not exists proof_check jsonb;
