-- 0096: planes / membresías de la dispensa. El pedido guarda el plan contratado (la cuota va en total) y cada genética puede
-- pedir un plan mínimo (rank 1..4; vacío = disponible en todos los planes).
alter table public.patient_orders
  add column if not exists plan_slug text,
  add column if not exists plan_name text,
  add column if not exists plan_gramos numeric;

alter table public.strains
  add column if not exists desde_plan integer;
